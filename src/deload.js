// Deload-week load suggestions. Pure functions: they read the program and
// logged sessions and never change them.

// Everything tunable lives here.
const DELOAD_CONFIG = {
  loadFactor: 0.875,   // normal loaded exercises: source load × this
  assistFactor: 1.15,  // assisted exercises: source assistance × this
  minRir: 2,           // a deload RIR below this is shown as `rirFloor`
  rirFloor: "2-3",
  // Rounding steps by equipment, per unit. Dumbbells drop to the light step
  // when the suggested load is at or under `dumbbellLightMax`.
  increments: {
    lb: { barbell: 5, machine: 5, dumbbell: 5, dumbbellLight: 2.5, dumbbellLightMax: 20, cable: 2.5, assisted: 5, other: 5 },
    kg: { barbell: 2.5, machine: 2.5, dumbbell: 2, dumbbellLight: 1, dumbbellLightMax: 10, cable: 1.25, assisted: 2.5, other: 2.5 },
  },
  // First match on the exercise name wins.
  equipment: [
    { type: "assisted", pattern: /assist/i },
    { type: "cable", pattern: /cable|pulldown|pushdown|crossover|kickback|bayesian|face pull/i },
    { type: "dumbbell", pattern: /\bDB\b|dumbbell/i },
    { type: "barbell", pattern: /barbell|\bRDL\b|deadlift/i },
    { type: "machine", pattern: /machine|smith|leg press|leg extension|leg curl|pec deck|hack|pendulum|belt squat|t-bar|calf|shrug|hip thrust/i },
    { type: "barbell", pattern: /squat|bench press/i },
  ],
  // Exercises where a load can mean assistance (an assisted machine). The
  // card offers a "load is assistance" switch for these.
  maybeAssisted: /pull-?up|chin-?up|\bdips?\b/i,
};

function deloadIsWeek(program, week) {
  const info = program && program.weeks && program.weeks[week - 1];
  return !!(info && /deload/i.test(info.label || ""));
}

function deloadEquipment(name, assisted, cfg = DELOAD_CONFIG) {
  if (assisted) return "assisted";
  const hit = cfg.equipment.find((e) => e.pattern.test(name || ""));
  return hit ? hit.type : "other";
}

function deloadRound(value, type, unit, cfg = DELOAD_CONFIG) {
  const inc = cfg.increments[unit] || cfg.increments.lb;
  let step = inc[type] || inc.other;
  if (type === "dumbbell" && value <= inc.dumbbellLightMax) step = inc.dumbbellLight;
  return Math.round(Math.round(value / step) * step * 100) / 100;
}

const deloadNum = (v) => (v === "" || v == null || isNaN(+v) ? null : +v);
const deloadFmt = (v) => String(Math.round(v * 100) / 100);
function deloadRange(s) {
  const m = /^(\d+)(?:-(\d+))?/.exec(s || "");
  return m ? [+m[1], +(m[2] || m[1])] : null;
}

// The most recent finished, non-deload session with logged sets in this slot
// (same day, same position). A substitution logged in the slot counts.
function deloadSource(program, sessions, day, slot, excludeId) {
  let best = null;
  for (const s of sessions || []) {
    if (!s || s.deleted || s.status !== "done" || s.id === excludeId || s.day !== day) continue;
    if (deloadIsWeek(program, s.week)) continue;
    const x = s.ex && s.ex[slot];
    const sets = x ? (x.sets || []).filter((t) => t && t.done && (deloadNum(t.w) != null || deloadNum(t.r) != null)) : [];
    if (!sets.length) continue;
    const t = s.finishedAt || s.startedAt || 0;
    if (!best || t > best.t) best = { session: s, name: x.name, sets, t };
  }
  return best;
}

// Heaviest set that reached the bottom of the rep range; if none did, the heaviest set.
function deloadSourceSet(sets, reps) {
  const lo = (deloadRange(reps) || [0])[0];
  const heaviest = (list) => list.reduce((a, t) => {
    if (!a) return t;
    const wa = deloadNum(a.w) ?? -1, wt = deloadNum(t.w) ?? -1;
    return wt > wa || (wt === wa && (deloadNum(t.r) || 0) > (deloadNum(a.r) || 0)) ? t : a;
  }, null);
  return heaviest(sets.filter((t) => (deloadNum(t.r) || 0) >= lo)) || heaviest(sets);
}

function deloadRepsText(reps) {
  const r = deloadRange(reps);
  if (!r) return null;
  const mid = Math.floor((r[0] + r[1]) / 2);
  return mid > r[0] ? r[0] + "-" + mid : String(r[0]);
}

function deloadRirText(rirs, cfg = DELOAD_CONFIG) {
  const vals = (rirs || []).map(deloadNum).filter((v) => v != null);
  if (!vals.length) return cfg.rirFloor;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo < cfg.minRir) return cfg.rirFloor;
  return lo === hi ? String(lo) : lo + "-" + hi;
}

/*
 * opts: { program, sessions, week, day, slot, name, unit, assisted, excludeId, config }
 * Returns { kind, load, reps, rir, source, text } where kind is
 * "load" | "assist" | "timed" | "bodyweight" | "none".
 */
function deloadSuggestion(opts) {
  const cfg = opts.config || DELOAD_CONFIG;
  const def = opts.program.days[opts.day].exercises[opts.slot];
  const unit = opts.unit || "lb";
  const name = opts.name || def.name;
  const reps = deloadRepsText(def.reps);
  const rir = deloadRirText(def.rir && def.rir[opts.week - 1], cfg);
  const src = deloadSource(opts.program, opts.sessions, opts.day, opts.slot, opts.excludeId);
  if (!src) return { kind: "none", load: null, reps, rir, source: null, text: "Deload: No history yet" };

  const other = src.name && src.name !== name ? ", " + src.name : "";
  if (def.timed) {
    const last = src.sets.map((t) => (deloadNum(t.r) ?? "–") + "s").join(", ");
    return { kind: "timed", load: null, reps: null, rir, source: { sets: src.sets, name: src.name }, text: "Deload: no load change (last: " + last + other + ")" };
  }
  const set = deloadSourceSet(src.sets, def.reps);
  const w = deloadNum(set.w), r = deloadNum(set.r);
  const source = { load: w, reps: r, name: src.name, at: src.t };
  const tail = " @ RIR " + rir;
  if (w == null || w <= 0) {
    return { kind: "bodyweight", load: null, reps, rir, source, text: "Deload: bodyweight x " + reps + tail + " (last: BW x " + (r ?? "–") + other + ")" };
  }
  const type = deloadEquipment(name, opts.assisted, cfg);
  if (type === "assisted") {
    const load = deloadRound(w * cfg.assistFactor, "assisted", unit, cfg);
    return { kind: "assist", load, reps, rir, source, text: "Deload: " + deloadFmt(load) + " " + unit + " assist x " + reps + tail + " (last: " + deloadFmt(w) + " assist x " + (r ?? "–") + other + ")" };
  }
  const load = deloadRound(w * cfg.loadFactor, type, unit, cfg);
  return { kind: "load", load, reps, rir, source, text: "Deload: " + deloadFmt(load) + " " + unit + " x " + reps + tail + " (last: " + deloadFmt(w) + " x " + (r ?? "–") + other + ")" };
}

if (typeof module !== "undefined") {
  module.exports = { DELOAD_CONFIG, deloadIsWeek, deloadEquipment, deloadRound, deloadSource, deloadSourceSet, deloadRepsText, deloadRirText, deloadSuggestion };
}
