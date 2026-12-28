// Plate loading guide: which plates to put on for a given total.
// Pure functions; inlined into the app by scripts/build.py and loaded by the tests.

const PLATE_CONFIG = {
  // Plates you can load, heaviest first. Change them in the app (Guide > Plate calculator).
  plates: { lb: [45, 35, 25, 10, 5, 2.5], kg: [25, 20, 15, 10, 5, 2.5, 1.25] },
  // Ordered: the first match wins. base: start weight before plates ("bar" = your barbell setting).
  // sides: 2 = load both sides evenly, 1 = one end only (T-bar, landmine).
  kinds: [
    { key: "notplates", test: /\bDB\b|dumbbell|kettlebell|cable|pulldown|goblet|bulgarian|split squat|lunge|sissy|bodyweight|band/i, plateLoaded: false },
    { key: "onearm", test: /t-bar|landmine|meadows/i, label: "One end (T-bar / landmine)", base: 0, sides: 1,
      note: "Count only the plates on the loaded end. Set a start weight if you include the bar." },
    { key: "smith", test: /smith/i, label: "Smith machine", base: 0, sides: 2,
      note: "Smith bars weigh about 15-35 lb depending on the machine. Set it if you count it in your log." },
    { key: "sled", test: /leg press|hack squat|pendulum|belt squat|v-squat|plate[- ]loaded|hammer strength|iso-lateral|hip thrust machine/i,
      label: "Plate-loaded machine", base: 0, sides: 2,
      note: "Sled weight varies by machine. Leave the start weight at 0 if you log only the plates." },
    { key: "pin", test: /machine|selectorized|pec deck|leg extension|leg curl/i, plateLoaded: false },
    { key: "barbell", test: /barbell|\bRDL\b|deadlift|squat|bench press|overhead press|good morning|bent[- ]over row|pendlay|hip thrust|lunge|split squat/i,
      label: "Barbell", base: "bar", sides: 2 },
  ],
};

function plateKind(name) {
  const k = PLATE_CONFIG.kinds.find((x) => x.test.test(name || ""));
  return k && k.plateLoaded !== false ? k : null;
}

// total: the load you log; base: bar or sled weight counted in it; sides: 2 or 1.
// Returns { per: [plates on one side or end], loaded: total you actually get, short: what's missing }.
function platePlan(total, base, sides, plates) {
  if (!(total > 0)) return null;
  let left = (total - (base || 0)) / sides;
  if (left < -1e-9) return { per: [], loaded: base || 0, short: 0, under: true };
  // Closest load at or under the target (fewest plates among those).
  // (Heaviest-first alone misses combinations when you don't have every plate size.)
  const Q = 4, n = Math.floor(left * Q + 1e-6), sizes = plates.map((p) => Math.round(p * Q)).filter((p) => p > 0).sort((a, b) => b - a);
  const best = new Array(n + 1).fill(Infinity), pick = new Array(n + 1).fill(0);
  best[0] = 0;
  for (let x = 1; x <= n; x++) for (const p of sizes) if (p <= x && best[x - p] + 1 < best[x]) { best[x] = best[x - p] + 1; pick[x] = p; }
  let x = n;
  while (x > 0 && best[x] === Infinity) x--;
  // The usual way (heaviest plate first) when it gets just as close; otherwise the closer combination.
  let per = [], rest = n;
  for (const p of sizes) while (rest >= p) { per.push(p / Q); rest -= p; }
  if (n - rest < x) {
    per = [];
    while (x > 0) { per.push(pick[x] / Q); x -= pick[x]; }
    per.sort((a, b) => b - a);
  }
  const loaded = (base || 0) + per.reduce((a, p) => a + p, 0) * sides;
  return { per, loaded: Math.round(loaded * 100) / 100, short: Math.round((total - loaded) * 100) / 100, under: false };
}

function plateText(plan, sides, unit) {
  if (!plan) return "";
  if (plan.under) return "Lighter than the empty " + (sides === 1 ? "start weight" : "bar or sled");
  const what = plan.per.length ? plan.per.join(" + ") + (sides === 1 ? " on the end" : " per side") : "No plates";
  return what + (plan.short > 0 ? " (closest: " + plan.loaded + " " + unit + ", " + plan.short + " short)" : "");
}

if (typeof module !== "undefined") {
  module.exports = { PLATE_CONFIG, plateKind, platePlan, plateText };
}
