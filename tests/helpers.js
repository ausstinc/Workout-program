// Shared fixtures for the tests: a small program and logged sessions in the
// exact shape the app stores under localStorage "minmax.v1".
const fs = require("fs");
const path = require("path");

const program = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/program.json"), "utf8"));
const DAY = 24 * 3600e3;
const T0 = Date.UTC(2026, 8, 1, 17, 0); // fixed so rendered dates match between runs

// sets: [[load, reps], ...] -> logged, ticked sets ("" load = bodyweight)
function session(week, day, sets, extra = {}) {
  const ex = program.days[day].exercises.map((e, i) => ({
    name: (extra.names && extra.names[i]) || e.name, note: "", tech: false, skipped: false,
    sets: Array.from({ length: e.sets }, (_, k) => {
      const s = sets[i] && sets[i][k];
      return s ? { w: String(s[0]), r: String(s[1]), rir: "", done: true } : { w: "", r: "", rir: "", done: false };
    }),
  }));
  const startedAt = extra.at ?? T0 + ((week - 1) * 7 + day * 2) * DAY;
  const id = extra.id || "t-w" + week + "d" + day;
  return { id, week, day, status: extra.status || "done", startedAt, finishedAt: extra.status === "active" ? null : startedAt + 3600e3,
    notes: "", ex, updatedAt: startedAt + 3600e3 };
}

// Week 6 is the deload source; it uses the numbers from the request.
function deloadHistory() {
  const list = [
    session(5, 0, [[[300, 7], [300, 6]], [], [[390, 8]]]),
    session(6, 0, [[[315, 6], [335, 4]], [], [[400, 8]]]),
    session(6, 1, [[[160, 10], [160, 9]], [[100, 7], [100, 6]], []]),
    session(6, 2, [[[255, 8], [255, 7]], [[400, 12], [400, 11]], []]),
    session(6, 3, [[[40, 8], [40, 7]], [["", 45], ["", 40]]]),
  ];
  return Object.fromEntries(list.map((s) => [s.id, s]));
}

// Weeks 1-5 plus the first three days of week 6: next up is a normal week.
function normalHistory() {
  const out = {};
  for (let w = 1; w <= 6; w++) for (let d = 0; d < 4; d++) {
    if (w === 6 && d === 3) continue;
    const s = session(w, d, program.days[d].exercises.map((e, i) =>
      Array.from({ length: e.sets }, () => (e.timed ? ["", 30 + w] : [100 + 10 * w + i, 8]))));
    out[s.id] = s;
  }
  return out;
}

const settings = { unit: "lb", inc: 5, round: 5, bar: 45, restAt: "low", sound: false, variants: {}, updatedAt: 1 };

module.exports = { program, session, deloadHistory, normalHistory, settings, T0, DAY };
