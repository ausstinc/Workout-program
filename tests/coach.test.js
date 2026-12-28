// Unit tests for the "Copy for my coach" text (src/coach.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { program, session } = require("./helpers.js");
const { coachText, coachSetText } = require("../src/coach.js");

const OPTS = { unit: "lb", locale: "en-US", timeZone: "UTC" };
const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === "object" && deepFreeze(v)); return Object.freeze(o); };

function sample() {
  const a = session(6, 0, [[[315, 6], [335, 4]], [[150, 8]], [[400, 8]]]);
  a.ex[0].sets[0].rir = "1"; a.ex[0].sets[1].pr = true; a.ex[0].note = "belt on set 2"; a.notes = "slept 6h";
  const b = session(7, 3, [[[35, 8]], [["", 45]]], { status: "active" });
  b.ex[0].sets[1].w = "35"; b.ex[0].sets[1].r = "7";
  const c = session(6, 1, [[[160, 10]], [], []], { names: [null, null, "Cable Y-Raise"] });
  c.ex[1].skipped = true;
  return [b, a, c];
}

test("coach text: the coach's layout for a full workout", () => {
  const t = coachText(program, sample(), { ...OPTS, assisted: { "Pull-Up (Wide Grip)": true } });
  assert.equal(t.split("\n\n")[0], [
    "Full Body Week 6 10-6",
    "•\tDate: 2026-10-06",
    "•\tStart Time: 05:00 PM",
    "•\tDuration: 60 minutes",
    "Exercises:",
    "1.\tSquat",
    "•\tSet 1: 315 lb x 6 reps (RIR 1)",
    "•\tSet 2: 335 lb x 4 reps (new best)",
    "•\tNote: belt on set 2",
    "2.\tPull-Up (Wide Grip)",
    "•\tSet 1: 150 lb x 8 reps",
    "•\tSet 2: not done",
    "•\tNote: assisted; the weight is machine assistance, so lower is harder",
    "3.\tStanding Calf Raise",
    "•\tSet 1: 400 lb x 8 reps",
    "Notes: slept 6h",
  ].join("\n"));
});

test("coach text: oldest first, skips, swaps, deload and in-progress workouts", () => {
  const t = coachText(program, sample(), OPTS);
  const blocks = t.split("\n\n");
  assert.deepEqual(blocks.map((b) => b.split("\n")[0]), ["Full Body Week 6 10-6", "Upper Week 6 10-8", "Arms/Delts Week 7 10-19 (Deload Week)"]);
  assert.match(blocks[1], /2\.\tAssisted Pull-Up\n•\tSkipped\n3\./, "skipped, with no assistance note");
  assert.match(blocks[1], /3\.\tCable Y-Raise\n•\tSet 1: not done\n•\tNote: swapped in for Incline DB Y-Raise/);
  assert.match(blocks[2], /•\tDuration: in progress \(not finished yet\)/);
  assert.match(blocks[2], /•\tSet 2: 35 lb x 7 reps \(not marked done\)/);
  assert.match(blocks[2], /2\.\tDead Hang\n•\tSet 1: 45 seconds\n•\tSet 2: not done$/);
  assert.match(blocks[0], /2\.\tPull-Up \(Wide Grip\)\n•\tSet 1: 150 lb x 8 reps\n•\tSet 2: not done\n3\./, "not assisted unless ticked");
});

test("coach text: drop sets and other last-set techniques are noted under the exercise", () => {
  const p = JSON.parse(JSON.stringify(program));
  p.days[0].exercises[0].tech[7] = "Two Drop Sets (~25% per)";
  const s = session(8, 0, [[[315, 7], [315, 6]]]);
  assert.match(coachText(p, [s], OPTS), /•\tSet 2: 315 lb x 6 reps\n•\tNote: planned last-set Two Drop Sets \(~25% per\), not done/);
  s.ex[0].tech = true;
  assert.match(coachText(p, [s], OPTS), /•\tNote: last set: Two Drop Sets \(~25% per\)/);
});

test("coach text: set wording for each kind of exercise", () => {
  const def = { timed: false }, timed = { timed: true };
  assert.equal(coachSetText({ w: "100", r: "8", rir: "2" }, def, "lb"), "100 lb x 8 reps (RIR 2)");
  assert.equal(coachSetText({ w: "", r: "12" }, def, "lb"), "Bodyweight x 12 reps");
  assert.equal(coachSetText({ w: "22.5", r: "10", pr: true }, def, "kg"), "22.5 kg x 10 reps (new best)");
  assert.equal(coachSetText({ w: "10", r: "30" }, timed, "lb"), "30 seconds with 10 lb added");
});

test("coach text: no workouts, deleted ones are left out", () => {
  const gone = { ...session(1, 0, [[[100, 8]]]), deleted: true };
  assert.equal(coachText(program, [gone], OPTS), "No workouts in this range.");
});

test("coach text is read-only", () => {
  const list = deepFreeze(sample());
  const before = JSON.stringify(list);
  coachText(deepFreeze(JSON.parse(JSON.stringify(program))), list, OPTS);
  assert.equal(JSON.stringify(list), before);
});

const { workoutDuration, LONG_WORKOUT } = require("../src/coach.js");
const lasting = (mins, extra = {}) => { const s = session(6, 0, [[[315, 6]]], extra); s.finishedAt = s.startedAt + mins * 60000; return s; };

test("long workouts: over 1.5x the suggested 45 min counts as 45 min", () => {
  assert.deepEqual(LONG_WORKOUT, { suggestedMins: 45, factor: 1.5, baselineMins: 45 });
  assert.deepEqual(workoutDuration(lasting(60)), { mins: 60, rawMins: 60, adjusted: false });
  assert.deepEqual(workoutDuration(lasting(67)), { mins: 67, rawMins: 67, adjusted: false });
  assert.deepEqual(workoutDuration(lasting(68)), { mins: 45, rawMins: 68, adjusted: true });
  assert.deepEqual(workoutDuration(lasting(192)), { mins: 45, rawMins: 192, adjusted: true });
  assert.equal(workoutDuration(session(6, 0, [], { status: "active" })), null, "unfinished workouts aren't changed");
});

test("long workouts: the fix can be turned off or set to another length", () => {
  assert.deepEqual(workoutDuration(lasting(192), { on: false }), { mins: 192, rawMins: 192, adjusted: false });
  assert.deepEqual(workoutDuration(lasting(80), { suggestedMins: 60, baselineMins: 60 }), { mins: 80, rawMins: 80, adjusted: false });
  assert.deepEqual(workoutDuration(lasting(95), { suggestedMins: 60, baselineMins: 60 }), { mins: 60, rawMins: 95, adjusted: true });
});

test("long workouts: the coach text shows 45 min and says what was logged, stored times untouched", () => {
  const s = deepFreeze(lasting(192));
  const t = coachText(program, [s], OPTS);
  assert.match(t, /•\tDuration: 45 minutes \(adjusted; the app logged 192 minutes because Finish was probably tapped late\)\n/);
  assert.match(coachText(program, [lasting(50)], OPTS), /•\tDuration: 50 minutes\n/);
  assert.match(coachText(program, [s], { ...OPTS, longFix: { on: false } }), /•\tDuration: 192 minutes\n/);
  assert.equal(s.finishedAt - s.startedAt, 192 * 60000);
});

test("coach text: the workout name is the day, week and month-day", () => {
  const { coachWorkoutName } = require("../src/coach.js");
  const s = session(8, 3, [], { at: Date.UTC(2026, 11, 10, 18, 0) });
  assert.equal(coachWorkoutName(program, s, OPTS), "Arms/Delts Week 8 12-10");
  assert.equal(coachWorkoutName(program, session(1, 0, [], { at: Date.UTC(2026, 0, 5, 18, 0) }), OPTS), "Full Body Week 1 1-5");
  assert.equal(coachWorkoutName(program, session(7, 1, [], { at: Date.UTC(2026, 10, 3, 18, 0) }), OPTS), "Upper Week 7 11-3 (Deload Week)");
});
