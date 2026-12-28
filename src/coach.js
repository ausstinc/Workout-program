// Plain-text workout log to paste into an AI coach (e.g. a health app's chat).
// Pure functions: they only read sessions, never change them.
// Inlined into the app by scripts/build.py; also loaded by the tests.

const COACH_INTRO = [
  "Workout log from my Min-Max Program app (Jeff Nippard, 4x/week, 12 weeks).",
  "RIR = reps in reserve (0 = to failure). \"Plan\" is what the program prescribed for that session.",
];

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
function coachDurText(m) { return m >= 90 ? Math.floor(m / 60) + "h " + (m % 60) + "m" : m + " min"; }

function coachNum(v) { return v === "" || v == null || isNaN(+v) ? null : +v; }
function coachW(w) { return String(Math.round(w * 100) / 100); }
function coachIsAssisted(name, assisted) { return /assist/i.test(name) || !!(assisted || {})[name]; }

function coachWeekText(program, week) {
  const n = program.weeks.length, info = program.weeks[week - 1] || {};
  return "Week " + week + " of " + n + (info.label ? " (" + info.label + ")" : info.block ? " (Block " + info.block + ")" : "");
}

// One set as text, e.g. "315 lb x 6 @ RIR 1", "100 lb assistance x 8", "bodyweight x 10", "45 s".
function coachSetText(t, def, name, unit, assisted) {
  const w = coachNum(t.w), r = coachNum(t.r), q = String(t.rir ?? "").trim();
  let s;
  if (def.timed) s = (r != null ? r + " s" : "? s") + (w ? " with " + coachW(w) + " " + unit + " added" : "");
  else {
    const load = w == null || w === 0 ? "bodyweight" : coachW(w) + " " + unit + (coachIsAssisted(name, assisted) ? " assistance" : "");
    s = load + " x " + (r != null ? r : "?");
  }
  if (q !== "") s += " @ RIR " + q;
  if (t.pr) s += " (new best)";
  return s;
}

function coachSessionText(program, s, opts = {}) {
  const unit = opts.unit || "lb", day = program.days[s.day];
  const dfmt = { weekday: "short", month: "short", day: "numeric", year: "numeric" };
  if (opts.timeZone) dfmt.timeZone = opts.timeZone;
  const tfmt = { hour: "numeric", minute: "2-digit" };
  if (opts.timeZone) tfmt.timeZone = opts.timeZone;
  const start = new Date(s.startedAt);
  const lines = [];
  lines.push("=== " + start.toLocaleDateString(opts.locale, dfmt) + " · " + coachWeekText(program, s.week) + " · " + day.name + " ===");

  let done = 0, planned = 0, vol = 0, prs = 0;
  s.ex.forEach((x, i) => {
    if (x.skipped) return;
    planned += day.exercises[i].sets;
    x.sets.forEach((t) => {
      if (!t.done) return;
      done++;
      if (t.pr) prs++;
      if (!day.exercises[i].timed && !coachIsAssisted(x.name, opts.assisted)) vol += (coachNum(t.w) || 0) * (coachNum(t.r) || 0);
    });
  });
  const d = workoutDuration(s, opts.longFix);
  const status = s.status === "done" ? "Finished" : "In progress (not finished yet)";
  lines.push(status + " · started " + start.toLocaleTimeString(opts.locale, tfmt) + (d && d.mins > 0 ? " · " + coachDurText(d.mins) + (d.adjusted ? " (adjusted: the app logged " + coachDurText(d.rawMins) + ", Finish was probably tapped late)" : "") : "") +
    " · " + done + " of " + planned + " sets done" + (vol ? " · volume " + Math.round(vol).toLocaleString("en-US") + " " + unit : "") +
    (prs ? " · " + prs + " new best" + (prs > 1 ? "s" : "") : ""));
  if (/deload/i.test((program.weeks[s.week - 1] || {}).label || "")) lines.push("Deload week: loads were reduced on purpose.");

  s.ex.forEach((x, i) => {
    const def = day.exercises[i];
    const rir = (def.rir && def.rir[s.week - 1]) || [];
    const tech = def.tech && def.tech[s.week - 1];
    let head = (i + 1) + ". " + x.name + (x.name !== def.name ? " (swapped in for " + def.name + ")" : "");
    if (x.skipped) { lines.push(head + ": skipped"); if (x.note) lines.push("   Note: " + x.note); return; }
    head += " · plan " + def.sets + " x " + (def.timed ? "max hold" : def.reps) + (rir.length && !def.timed ? " @ RIR " + rir.join("/") : "") + (def.rest ? ", rest " + def.rest : "");
    lines.push(head);
    if (coachIsAssisted(x.name, opts.assisted) && !def.timed) lines.push("   (assisted: the load is help from the machine, so lower is harder)");
    x.sets.forEach((t, k) => {
      const typed = coachNum(t.w) != null || coachNum(t.r) != null;
      if (t.done) lines.push("   Set " + (k + 1) + ": " + coachSetText(t, def, x.name, unit, opts.assisted));
      else if (typed) lines.push("   Set " + (k + 1) + ": " + coachSetText(t, def, x.name, unit, opts.assisted) + " (entered, not marked done)");
      else lines.push("   Set " + (k + 1) + ": not done");
    });
    if (tech) lines.push("   Last-set technique: " + tech + (x.tech ? " (done)" : " (not marked done)"));
    if (x.note) lines.push("   Note: " + x.note);
  });
  if (s.notes) lines.push("Workout notes: " + s.notes);
  return lines.join("\n");
}

// sessions: list of stored sessions; returns the whole paste, oldest first.
function coachText(program, sessions, opts = {}) {
  const list = sessions.filter((s) => s && !s.deleted).slice().sort((a, b) => a.startedAt - b.startedAt);
  const intro = COACH_INTRO.concat(["Units: " + (opts.unit || "lb") + "."]);
  if (!list.length) return intro.concat(["", "No workouts in this range."]).join("\n");
  return intro.concat([""], list.map((s) => coachSessionText(program, s, opts)).join("\n\n")).join("\n");
}

if (typeof module !== "undefined") {
  module.exports = { coachText, coachSessionText, coachSetText, coachWeekText, workoutDuration, LONG_WORKOUT };
}
