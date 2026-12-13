const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../src/deload.js");
const { program, session, deloadHistory } = require("./helpers.js");

const sessions = Object.values(deloadHistory());
const suggest = (day, slot, extra = {}) =>
  D.deloadSuggestion({ program, sessions, week: 7, day, slot, unit: "lb", ...extra });

test("deload week comes from the program's week label", () => {
  assert.equal(D.deloadIsWeek(program, 7), true);
  for (const w of [1, 2, 6, 8, 12]) assert.equal(D.deloadIsWeek(program, w), false);
});

test("squat 315 x 6 -> 275 lb", () => {
  const s = suggest(0, 0);
  assert.equal(s.kind, "load");
  assert.equal(s.load, 275);
  assert.equal(s.text, "Deload: 275 lb x 6-7 @ RIR 2-3 (last: 315 x 6)");
});

test("barbell RDL 255 x 8 -> 225 lb", () => {
  assert.equal(suggest(2, 0).load, 225);
});

test("close-grip pulldown 160 x 10 -> 140 lb", () => {
  const s = suggest(1, 0);
  assert.equal(s.load, 140);
  assert.equal(s.text, "Deload: 140 lb x 8-9 @ RIR 2-3 (last: 160 x 10)");
});

test("standing calf raise 400 x 12 -> 350 lb", () => {
  assert.equal(suggest(2, 1).load, 350);
});

test("assisted pull-up 100 lb assist -> 115 lb assist", () => {
  const s = suggest(1, 1);
  assert.equal(s.kind, "assist");
  assert.equal(s.load, 115);
  assert.match(s.text, /^Deload: 115 lb assist x 6-7 @ RIR 2-3 \(last: 100 assist x 7\)$/);
});

test("the assistance switch turns any exercise into an assisted one", () => {
  const sess = [session(6, 0, [[], [[150, 6], [130, 8]], []])];
  const s = D.deloadSuggestion({ program, sessions: sess, week: 7, day: 0, slot: 1, unit: "lb", assisted: true });
  assert.equal(s.kind, "assist");
  assert.equal(s.load, 175); // 150 x 1.15 = 172.5 -> nearest 5 lb (halves round up) = 175
});

test("dead hang: no load suggestion, last result only", () => {
  const s = suggest(3, 1);
  assert.equal(s.kind, "timed");
  assert.equal(s.load, null);
  assert.equal(s.text, "Deload: no load change (last: 45s, 40s)");
});

test("no history -> 'No history yet' and no number", () => {
  const s = suggest(2, 2); // Leg Press was never logged
  assert.equal(s.kind, "none");
  assert.equal(s.load, null);
  assert.equal(s.text, "Deload: No history yet");
  assert.doesNotMatch(s.text, /\d/);
});

test("bodyweight sets: no load suggestion", () => {
  const sess = [session(6, 0, [[], [["", 9], ["", 8]], []])];
  const s = D.deloadSuggestion({ program, sessions: sess, week: 7, day: 0, slot: 1, unit: "lb" });
  assert.equal(s.kind, "bodyweight");
  assert.equal(s.load, null);
});

test("source set: heaviest set that reached the bottom of the range", () => {
  // Week 6 squat was 315 x 6 and 335 x 4; 335 x 4 misses the 6-8 range.
  assert.deepEqual([suggest(0, 0).source.load, suggest(0, 0).source.reps], [315, 6]);
});

test("source set: heaviest set when none reached the range", () => {
  const sess = [session(6, 0, [[[305, 5], [315, 4]], [], []])];
  const s = D.deloadSuggestion({ program, sessions: sess, week: 7, day: 0, slot: 0, unit: "lb" });
  assert.equal(s.source.load, 315);
});

test("source session: most recent finished non-deload session in the same slot", () => {
  const sess = [
    session(6, 0, [[[315, 6]], [], []]),
    session(7, 0, [[[200, 8]], [], []]),                                  // a deload week: skipped
    session(8, 0, [[[400, 8]], [], []], { status: "active", id: "live" }), // not finished: skipped
    session(8, 1, [[[999, 8]], [], []]),                                  // another day: skipped
  ];
  const s = D.deloadSuggestion({ program, sessions: sess, week: 7, day: 0, slot: 0, unit: "lb" });
  assert.equal(s.source.load, 315);
});

test("a substitution logged in the slot counts as the same slot", () => {
  const sess = [session(6, 0, [[[300, 7]], [], []], { names: ["Hack Squat"] })];
  const s = D.deloadSuggestion({ program, sessions: sess, week: 7, day: 0, slot: 0, unit: "lb", name: "Squat (Your Choice)" });
  assert.equal(s.load, 265); // 300 x 0.875 = 262.5 -> nearest 5 lb (halves round up) = 265
  assert.match(s.text, /\(last: 300 x 7, Hack Squat\)$/);
});

test("rounding increments come from one config object", () => {
  const inc = D.DELOAD_CONFIG.increments.lb;
  assert.deepEqual([inc.barbell, inc.machine, inc.dumbbell, inc.dumbbellLight, inc.dumbbellLightMax, inc.cable], [5, 5, 5, 2.5, 20, 2.5]);
  assert.equal(D.deloadEquipment("Incline DB Y-Raise"), "dumbbell");
  assert.equal(D.deloadRound(20 * 0.875, "dumbbell", "lb"), 17.5); // <= 20 lb: 2.5 lb steps
  assert.equal(D.deloadRound(40 * 0.875, "dumbbell", "lb"), 35);   // > 20 lb: 5 lb steps
  assert.equal(D.deloadEquipment("Bayesian Cable Curl"), "cable");
  assert.equal(D.deloadRound(45 * 0.875, "cable", "lb"), 40);      // 39.375 -> 40 on 2.5 lb steps
});

test("reps: bottom to middle of the range; RIR below 2 shows 2-3", () => {
  assert.equal(D.deloadRepsText("6-8"), "6-7");
  assert.equal(D.deloadRepsText("8-10"), "8-9");
  assert.equal(D.deloadRepsText("8-12"), "8-10");
  assert.equal(D.deloadRirText(["1", "0"]), "2-3");
  assert.equal(D.deloadRirText(["3", "2"]), "2-3");
  assert.equal(D.deloadRirText(["2", "2"]), "2");
  assert.equal(D.deloadRirText(["3"]), "3");
});

test("history is read-only: suggestions never change sessions or the program", () => {
  const before = JSON.stringify([program, sessions]);
  const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === "object" && deepFreeze(v)); return Object.freeze(o); };
  const frozen = deepFreeze(structuredClone({ program, sessions }));
  for (let d = 0; d < program.days.length; d++) program.days[d].exercises.forEach((_, i) =>
    D.deloadSuggestion({ program: frozen.program, sessions: frozen.sessions, week: 7, day: d, slot: i, unit: "lb" }));
  for (let d = 0; d < program.days.length; d++) program.days[d].exercises.forEach((_, i) => suggest(d, i));
  assert.equal(JSON.stringify([program, sessions]), before);
});
