// Plain-text workout log to paste into an AI coach (e.g. a health app's chat).
// Pure functions: they only read sessions, never change them.
// Inlined into the app by scripts/build.py; also loaded by the tests.

// Forgot to tap Finish? A finished workout longer than factor x suggested minutes counts as the baseline.
// Only what's shown changes: the stored start and finish times are never touched.
const LONG_WORKOUT = { suggestedMins: 45, factor: 1.5, baselineMins: 45 };
function workoutDuration(s, fix) {
  if (!s || !s.finishedAt) return null;
  const rawMins = Math.round((s.finishedAt - s.startedAt) / 60000);
  const f = Object.assign({}, LONG_WORKOUT, fix || {});
  const adjusted = f.on !== false && rawMins > f.suggestedMins * f.factor;
  return { mins: adjusted ? f.baselineMins : rawMins, rawMins, adjusted };
}
function coachNum(v) { return v === "" || v == null || isNaN(+v) ? null : +v; }
function coachW(w) { return String(Math.round(w * 100) / 100); }
function coachIsAssisted(name, assisted) { return /assist/i.test(name) || !!(assisted || {})[name]; }
// "Squat (Your Choice)" -> "Squat", "Dead Hang (optional)" -> "Dead Hang"; other details stay.
function coachExName(name) { return name.replace(/\s*\((your choice|optional)\)/gi, "").trim(); }

function coachWeekText(program, week) {
  const n = program.weeks.length, info = program.weeks[week - 1] || {};
  return "Week " + week + " of " + n + (info.label && /deload/i.test(info.label) ? ", " + info.label : "");
}
function coachDate(t, opts) {
  const f = { year: "numeric", month: "2-digit", day: "2-digit" };
  if (opts.timeZone) f.timeZone = opts.timeZone;
  return new Intl.DateTimeFormat("en-CA", f).format(new Date(t)); // YYYY-MM-DD
}
// The workout's name for the coach, e.g. "Arms/Delts Week 8 12-10" (month-day it was done).
function coachWorkoutName(program, s, opts = {}) {
  const f = { month: "numeric", day: "numeric" };
  if (opts.timeZone) f.timeZone = opts.timeZone;
  const parts = new Intl.DateTimeFormat("en-US", f).formatToParts(new Date(s.startedAt));
  const md = parts.find((p) => p.type === "month").value + "-" + parts.find((p) => p.type === "day").value;
  const label = (program.weeks[s.week - 1] || {}).label || "";
  return program.days[s.day].name + " Week " + s.week + " " + md + (/deload/i.test(label) ? " (" + label + ")" : "");
}
function coachTime(t, opts) {
  const f = { hour: "2-digit", minute: "2-digit", hour12: true };
  if (opts.timeZone) f.timeZone = opts.timeZone;
  return new Intl.DateTimeFormat("en-US", f).format(new Date(t)); // HH:MM AM/PM
}

// One set, e.g. "315 lb x 6 reps (RIR 1)", "Bodyweight x 12 reps", "45 seconds".
// pr: whether this set is a new best (the app works it out; defaults to the stored flag).
function coachSetText(t, def, unit, pr = t.pr) {
  const w = coachNum(t.w), r = coachNum(t.r), q = String(t.rir ?? "").trim();
  let s;
  if (def.timed) s = (r != null ? r : "?") + " seconds" + (w ? " with " + coachW(w) + " " + unit + " added" : "");
  else s = (w == null || w === 0 ? "Bodyweight" : coachW(w) + " " + unit) + " x " + (r != null ? r : "?") + " reps";
  const extra = [];
  if (q !== "") extra.push("RIR " + q);
  if (pr) extra.push("new best");
  return s + (extra.length ? " (" + extra.join(", ") + ")" : "");
}

function coachSessionText(program, s, opts = {}) {
  const unit = opts.unit || "lb", day = program.days[s.day];
  const lines = [coachWorkoutName(program, s, opts)];
  lines.push("•\tDate: " + coachDate(s.startedAt, opts));
  lines.push("•\tStart Time: " + coachTime(s.startedAt, opts));
  const d = workoutDuration(s, opts.longFix);
  lines.push("•\tDuration: " + (!d ? "in progress (not finished yet)"
    : d.mins + " minutes" + (d.adjusted ? " (adjusted; the app logged " + d.rawMins + " minutes because Finish was probably tapped late)" : "")));
  lines.push("Exercises:");
  s.ex.forEach((x, i) => {
    const def = day.exercises[i];
    const tech = def.tech && def.tech[s.week - 1];
    lines.push((i + 1) + ".\t" + coachExName(x.name));
    if (x.skipped) lines.push("•\tSkipped");
    else x.sets.forEach((t, k) => {
      const typed = coachNum(t.w) != null || coachNum(t.r) != null;
      lines.push("•\tSet " + (k + 1) + ": " + (t.done ? coachSetText(t, def, unit, opts.isPR ? opts.isPR(s, i, k) : t.pr) : typed ? coachSetText(t, def, unit) + " (not marked done)" : "not done"));
    });
    const notes = [];
    if (x.name !== def.name) notes.push("swapped in for " + coachExName(def.name));
    if (!def.timed && !x.skipped && coachIsAssisted(x.name, opts.assisted)) notes.push("assisted; the weight is machine assistance, so lower is harder");
    if (tech && !x.skipped) notes.push(x.tech ? "last set: " + tech : "planned last-set " + tech + ", not done");
    if (x.note) notes.push(x.note);
    notes.forEach((n) => lines.push("•\tNote: " + n));
  });
  if (s.notes) lines.push("Notes: " + s.notes);
  return lines.join("\n");
}

// sessions: list of stored sessions; returns the whole paste, oldest first.
function coachText(program, sessions, opts = {}) {
  const list = sessions.filter((s) => s && !s.deleted).slice().sort((a, b) => a.startedAt - b.startedAt);
  if (!list.length) return "No workouts in this range.";
  return list.map((s) => coachSessionText(program, s, opts)).join("\n\n");
}

if (typeof module !== "undefined") {
  module.exports = { coachText, coachSessionText, coachSetText, coachWeekText, coachExName, coachWorkoutName, workoutDuration, LONG_WORKOUT };
}
