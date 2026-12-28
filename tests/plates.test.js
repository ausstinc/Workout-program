// Unit tests for the plate loading guide (src/plates.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { PLATE_CONFIG, plateKind, platePlan, plateText } = require("../src/plates.js");

const LB = PLATE_CONFIG.plates.lb;
const text = (total, base, sides, plates = LB, unit = "lb") => plateText(platePlan(total, base, sides, plates), sides, unit);

test("which exercises are plate loaded", () => {
  const kind = (n) => (plateKind(n) || { key: "-" }).key;
  assert.equal(kind("Squat (Your Choice)"), "barbell");
  assert.equal(kind("Barbell RDL"), "barbell");
  assert.equal(kind("Barbell Incline Press"), "barbell");
  assert.equal(kind("Barbell Hip Thrust"), "barbell");
  assert.equal(kind("Leg Press"), "sled");
  assert.equal(kind("Hack Squat"), "sled");
  assert.equal(kind("Pendulum Squat"), "sled");
  assert.equal(kind("Belt Squat"), "sled");
  assert.equal(kind("Hammer Strength Chest Press"), "sled");
  assert.equal(kind("T-Bar Row"), "onearm");
  assert.equal(kind("Smith Machine Squat"), "smith");
  for (const n of ["Incline DB Press", "Machine Chest Press", "Seated Leg Curl", "Close-Grip Lat Pulldown", "Bulgarian Split Squat", "Bayesian Cable Curl"])
    assert.equal(kind(n), "-", n + " isn't plate loaded");
});

test("barbell: plates per side after the 45 lb bar", () => {
  assert.equal(text(315, 45, 2), "45 + 45 + 45 per side");
  assert.equal(text(275, 45, 2), "45 + 45 + 25 per side");
  assert.equal(text(225, 45, 2), "45 + 45 per side");
  assert.equal(text(135, 45, 2), "45 per side");
  assert.equal(text(185, 45, 2), "45 + 25 per side");
  assert.equal(text(255, 45, 2), "45 + 45 + 10 + 5 per side");
  assert.equal(text(50, 45, 2), "2.5 per side");
  assert.equal(text(45, 45, 2), "No plates");
  assert.equal(text(30, 45, 2), "Lighter than the empty bar or sled");
});

test("machines and one-ended loading", () => {
  assert.equal(text(400, 0, 2), "45 + 45 + 45 + 45 + 10 + 10 per side", "leg press, plates only");
  assert.equal(text(400, 100, 2), "45 + 45 + 45 + 10 + 5 per side", "leg press with a 100 lb sled counted");
  assert.equal(text(90, 0, 1), "45 + 45 on the end", "T-bar row");
  assert.equal(text(115, 0, 1), "45 + 45 + 25 on the end");
});

test("weights that can't be made exactly show the closest", () => {
  assert.equal(text(277, 45, 2), "45 + 45 + 25 per side (closest: 275 lb, 2 short)");
  assert.equal(text(315, 45, 2, [45, 25, 10, 5]), "45 + 45 + 45 per side");
  assert.equal(text(295, 45, 2, [45, 25, 10]), "45 + 45 + 25 + 10 per side");
  assert.equal(text(290, 45, 2, [45, 25, 10]), "45 + 25 + 25 + 25 per side (closest: 285 lb, 5 short)");
});

test("kilograms", () => {
  assert.equal(text(140, 20, 2, PLATE_CONFIG.plates.kg, "kg"), "25 + 25 + 10 per side");
  assert.equal(text(102.5, 20, 2, PLATE_CONFIG.plates.kg, "kg"), "25 + 15 + 1.25 per side");
});
