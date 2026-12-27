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

test("coach text: a full workout with sets, RIR, PRs, notes and the plan", () => {
  const t = coachText(program, sample(), { ...OPTS, assisted: { "Pull-Up (Wide Grip)": true } });
  const fb = t.split("\n\n")[1];
  assert.equal(fb, [
    "=== Tue, Oct 6, 2026 · Week 6 of 12 (Block 1) · Full Body ===",
    "Finished · started 5:00 PM · 60 min · 4 of 5 sets done · volume 6,430 lb · 1 new best",
    "1. Squat (Your Choice) · plan 2 x 6-8 @ RIR 1/0, rest 2-3 min",
    "   Set 1: 315 lb x 6 @ RIR 1",
    "   Set 2: 335 lb x 4 (new best)",
    "   Note: belt on set 2",
    "2. Pull-Up (Wide Grip) · plan 2 x 6-8 @ RIR 1/0, rest 2-3 min",
    "   (assisted: the load is help from the machine, so lower is harder)",
    "   Set 1: 150 lb assistance x 8",
    "   Set 2: not done",
    "3. Standing Calf Raise · plan 1 x 6-8 @ RIR 0, rest 2-3 min",
    "   Set 1: 400 lb x 8",
    "Workout notes: slept 6h",
  ].join("\n"));
  assert.match(t, /^Workout log from my Min-Max Program app/);
  assert.match(t, /Units: lb\./);
});

test("coach text: oldest first, skips, swaps, deload and in-progress workouts", () => {
  const t = coachText(program, sample(), OPTS);
  const heads = t.split("\n").filter((l) => l.startsWith("==="));
  assert.deepEqual(heads, [
    "=== Tue, Oct 6, 2026 · Week 6 of 12 (Block 1) · Full Body ===",
    "=== Thu, Oct 8, 2026 · Week 6 of 12 (Block 1) · Upper ===",
    "=== Mon, Oct 19, 2026 · Week 7 of 12 (Deload Week) · Arms/Delts ===",
  ]);
  assert.match(t, /2\. Assisted Pull-Up: skipped/);
  assert.match(t, /3\. Cable Y-Raise \(swapped in for Incline DB Y-Raise\)/);
  assert.match(t, /In progress \(not finished yet\)/);
  assert.match(t, /Deload week: loads were reduced on purpose\./);
  assert.match(t, /Set 2: 35 lb x 7 \(entered, not marked done\)/);
  assert.match(t, /2\. Dead Hang \(optional\) · plan 2 x max hold, rest 2-3 min\n   Set 1: 45 s\n   Set 2: not done/);
  assert.match(t, /Pull-Up \(Wide Grip\)[^\n]*\n   Set 1: 150 lb x 8/, "not assisted unless ticked");
});

test("coach text: set wording for each kind of exercise", () => {
  const def = { timed: false }, timed = { timed: true };
  assert.equal(coachSetText({ w: "100", r: "8", rir: "2" }, def, "Assisted Dip", "lb"), "100 lb assistance x 8 @ RIR 2");
  assert.equal(coachSetText({ w: "", r: "12" }, def, "Push-Up", "lb"), "bodyweight x 12");
  assert.equal(coachSetText({ w: "22.5", r: "10" }, def, "DB Curl", "kg"), "22.5 kg x 10");
  assert.equal(coachSetText({ w: "10", r: "30" }, timed, "Dead Hang", "lb"), "30 s with 10 lb added");
});

test("coach text: no workouts, deleted ones are left out", () => {
  const gone = { ...session(1, 0, [[[100, 8]]]), deleted: true };
  assert.match(coachText(program, [gone], OPTS), /No workouts in this range\./);
});

test("coach text is read-only", () => {
  const list = deepFreeze(sample());
  const before = JSON.stringify(list);
  coachText(deepFreeze(JSON.parse(JSON.stringify(program))), list, OPTS);
  assert.equal(JSON.stringify(list), before);
});
