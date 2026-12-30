// Browser tests against the built app in docs/. Run `python3 scripts/build.py` first (npm test does).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");
const { program, session, deloadHistory, normalHistory, settings } = require("./helpers.js");

const ROOT = path.join(__dirname, "..");
const NEW = path.join(ROOT, "docs");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".md": "text/plain" };

// The build currently on main (what's on your phone), for the update and look-alike tests.
function oldBuild() {
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minmax-main-"));
    fs.cpSync(NEW, dir, { recursive: true });
    for (const f of ["index.html", "sw.js"]) fs.writeFileSync(path.join(dir, f), execFileSync("git", ["show", "origin/main:docs/" + f], { cwd: ROOT }));
    return dir;
  } catch (e) { return null; }
}
const OLD = oldBuild();

// Static server whose folder can be swapped, like GitHub Pages after a merge.
function serve(dir) {
  const srv = { dir };
  srv.server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(srv.dir, p);
    if (!file.startsWith(srv.dir) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
    fs.createReadStream(file).pipe(res);
  });
  cleanups.push(async () => { srv.server.closeAllConnections(); srv.server.close(); });
  return new Promise((ok) => srv.server.listen(0, "127.0.0.1", () => { srv.url = "http://127.0.0.1:" + srv.server.address().port + "/"; ok(srv); }));
}

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser.close(); });

const cleanups = [];
test.afterEach(async () => { while (cleanups.length) await cleanups.pop()().catch(() => {}); });
async function open(srv, { sw = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: sw ? "allow" : "block" });
  ctx.setDefaultTimeout(8000);
  cleanups.push(() => ctx.close());
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { ctx, page, errors };
}
async function seed(page, url, sessions) {
  await page.goto(url);
  await page.evaluate(([p, d]) => {
    localStorage.clear();
    localStorage.setItem("minmax.program", p);
    localStorage.setItem("minmax.v1", d);
  }, [JSON.stringify(program), JSON.stringify({ sessions, settings })]);
  await page.goto(url + "#today");
  await page.reload();
}
// Which build a page is running: the text of its inline scripts.
const scriptsOf = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
const NEW_SCRIPTS = scriptsOf(fs.readFileSync(path.join(NEW, "index.html"), "utf8"));
const onNewBuild = (page) => page.evaluate(() => [...document.scripts].filter((s) => !s.src).map((s) => s.textContent).join("\n")).then((t) => t === NEW_SCRIPTS);
// Tap Start, then close the reminder that pops up (older builds don't have one).
async function start(page, w, d) {
  await page.click('[data-act=start][data-w="' + w + '"][data-d="' + d + '"]');
  const go = await page.waitForSelector("[data-pump]", { timeout: 1500 }).catch(() => null);
  if (go) { await go.click(); await page.waitForSelector(".pump", { state: "detached" }); }
}
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("minmax.v1")));
const values = (page) => page.$$eval("#main input, #main textarea:not(#coachbox)", (els) => els.map((e) => [e.id, e.type === "checkbox" ? e.checked : e.value]));

// Start Week 6 Arms/Delts (not done yet in the history) and log part of it, the way you would mid-workout.
async function logHalfAWorkout(page) {
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="6"]');
  await start(page, 6, 3);
  await page.fill("#w-0-0", "150"); await page.fill("#r-0-0", "9"); await page.fill("#q-0-0", "1");
  await page.click('#ex-0 [data-act=done][data-s="0"]');
  await page.fill("#w-0-1", "150"); await page.fill("#r-0-1", "8"); // typed, not ticked yet
  await page.fill("#note-0", "seat 4");
  await page.fill("#snotes", "felt good");
  await page.waitForTimeout(50);
}

test("an in-progress workout survives a reload and a fresh start of the app", async () => {
  const srv = await serve(NEW);
  const { ctx, page, errors } = await open(srv);
  await seed(page, srv.url, normalHistory());
  await logHalfAWorkout(page);
  const before = await stored(page), inputs = await values(page), hash = await page.evaluate(() => location.hash);
  const live = Object.values(before.sessions).find((s) => s.status === "active");
  assert.ok(live, "the workout is saved as in progress");
  assert.deepEqual(live.ex[0].sets.map((t) => [t.w, t.r, t.done]), [["150", "9", true], ["150", "8", false]]);
  assert.equal(live.ex[0].sets[0].rir, "1");

  await page.reload();
  assert.deepEqual(await stored(page), before, "storage is identical after a reload");
  assert.deepEqual(await values(page), inputs, "the screen shows the same numbers after a reload");

  // Re-initialise: close the app and open it again from the home screen.
  await page.close();
  const again = await ctx.newPage();
  await again.goto(srv.url + hash);
  assert.deepEqual(await stored(again), before, "storage is identical after reopening");
  assert.deepEqual(await values(again), inputs);
  await again.goto(srv.url + "#today");
  assert.match(await again.textContent(".hero"), /In progress · Week 6/);
  assert.deepEqual(errors, []);
  await ctx.close(); srv.server.close();
});

test("an in-progress workout survives the app updating to this version mid-workout", { skip: !OLD && "main build not available" }, async () => {
  const srv = await serve(OLD);
  const { ctx, page, errors } = await open(srv, { sw: true });
  await seed(page, srv.url, normalHistory());
  await page.evaluate(() => navigator.serviceWorker.ready);
  await logHalfAWorkout(page);
  const before = await stored(page), inputs = await values(page);
  assert.equal(await onNewBuild(page), false, "starts on the old build");

  srv.dir = NEW; // the PR is merged and Pages publishes it
  let updated = false;
  for (let i = 0; i < 6 && !updated; i++) {
    await page.reload();
    await page.waitForTimeout(300);
    updated = await onNewBuild(page);
  }
  assert.ok(updated, "the new build took over");
  assert.deepEqual(await stored(page), before, "storage is identical after the update");
  assert.deepEqual(await values(page), inputs, "the workout on screen is unchanged after the update");
  assert.deepEqual(errors, []);
  await ctx.close(); srv.server.close();
});

test("deload week: banner, a hint on every exercise, nothing filled in", async () => {
  const srv = await serve(NEW);
  const { ctx, page, errors } = await open(srv);
  const history = deloadHistory();
  await seed(page, srv.url, history);
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="7"]');
  await start(page, 7, 0);

  assert.equal((await page.textContent(".tech.banner")).trim(), "Deload week: same exercises, stop 1-3 reps short of failure, no extra sets.");
  const hints = await page.$$eval("[data-deload]", (els) => els.map((e) => e.textContent));
  assert.deepEqual(hints, [
    "Deload: 275 lb x 6-7 @ RIR 2-3 (last: 315 x 6)",
    "Deload: No history yet",
    "Deload: 350 lb x 6-7 @ RIR 2-3 (last: 400 x 8)",
  ]);
  assert.equal(await page.getAttribute("#w-0-0", "placeholder"), "275");
  assert.equal(await page.getAttribute("#r-0-0", "placeholder"), "6");
  assert.equal(await page.getAttribute("#q-0-0", "placeholder"), "2-3");
  const typed = await page.$$eval(".set input", (els) => els.filter((e) => e.value !== "").length);
  assert.equal(typed, 0, "no log input is filled in automatically");
  await page.screenshot({ path: path.join(os.tmpdir(), "minmax-deload-card.png") });

  // The other deload days.
  for (const [d, want] of [[1, ["Deload: 140 lb x 8-9 @ RIR 2-3 (last: 160 x 10)", "Deload: 115 lb assist x 6-7 @ RIR 2-3 (last: 100 assist x 7)", "Deload: No history yet"]],
    [2, ["Deload: 225 lb x 6-7 @ RIR 2-3 (last: 255 x 8)", "Deload: 350 lb x 8-10 @ RIR 2-3 (last: 400 x 12)", "Deload: No history yet"]],
    [3, ["Deload: 35 lb x 6-7 @ RIR 2-3 (last: 40 x 8)", "Deload: no load change (last: 45s, 40s)"]]]) {
    await page.click('[data-act=switchday][data-d="' + d + '"]');
    await page.click('[data-act=switchday][data-d="' + d + '"]');
    assert.deepEqual(await page.$$eval("[data-deload]", (els) => els.map((e) => e.textContent)), want);
  }

  // Logged history is untouched by looking at deload suggestions.
  const after = (await stored(page)).sessions;
  for (const id of Object.keys(history)) assert.deepEqual(after[id], history[id], "session " + id + " unchanged");
  assert.deepEqual(errors, []);
  await ctx.close(); srv.server.close();
});

test("non-deload weeks look exactly the same as the build on main", { skip: !OLD && "main build not available" }, async () => {
  const history = normalHistory();
  const active = session(2, 1, [[[150, 9]], [], []], { status: "active", id: "t-active", at: Date.now() - 60000 });
  const shots = {};
  for (const [name, dir] of [["old", OLD], ["new", NEW]]) {
    const srv = await serve(dir);
    const { ctx, page, errors } = await open(srv);
    await seed(page, srv.url, { ...history, [active.id]: active });
    const html = [];
    const grab = async () => html.push((await page.innerHTML("#main")).replace(/id="elapsed">[^<]*</, 'id="elapsed"><').replace(/Started \d+ min ago/, "Started ago")
      // The assistance checkbox now shows on pull-up and dip cards in every week; nothing else may differ.
      .replace(/<label class="assistsw"[\s\S]*?<\/label>/g, "")
      // The new Reopen button on finished workouts (tested separately).
      .replace(/<button class="btn block" data-act="reopen">[^<]*<\/button>/, "").replace(' style="margin-top:8px">Back to history', ">Back to history")
      // Progress for assisted exercises now treats less help as better (tested separately).
      .replace(/<section class="card"><label class="field" for="pex">[\s\S]*?<\/section>/, "")
      .replace(/<tr><td>Assisted [\s\S]*?<\/tr>/g, "")
      // Plate loading: the card panel, plate lines in warm-ups and the Guide calculator (tested separately).
      .replace(/<details data-pl="\d+">[\s\S]*?<\/details>/g, "")
      .replace(/<div class="(muted small|small muted)">(Working [^<]*|[^<]*(per side|on the end)[^<]*)<\/div>/g, "")
      .replace(/<h2 class="sec">Plate calculator<\/h2><section class="card" id="pc">[\s\S]*?<\/section>/, "")
      .replace(/<label class="field" for="st-cof">[\s\S]*?<\/label>/, "")
      // The long-workout settings on the Guide screen (tested separately).
      .replace(/<label class="field" for="st-long">[\s\S]*?<\/label><label class="field" for="st-sugg">[\s\S]*?<\/label>/, "")
      // The new "Copy for my coach" card on workout and History screens (tested separately).
      .replace(/<section class="card"><div class="eyebrow">(Share with your coach|Copy for my coach)<\/div>[\s\S]*?<\/section>/g, "")
      // Assisted exercises now progress by dropping assistance (tested separately below).
      .replace(/<section class="card ex[^"]*" id="ex-\d+"><div class="head"><div class="title"><span class="idx">\d+<\/span><h3>Assisted[\s\S]*?<\/section>/g, ""));
    await grab(); // Today
    for (const w of [1, 2, 6, 8, 12]) { await page.goto(srv.url + "#program"); await page.click('[data-act=week][data-w="' + w + '"]'); await grab(); }
    for (const id of ["t-w1d0", "t-w2d1", "t-w6d2", "t-active"]) { await page.goto(srv.url + "#w-" + id); await grab(); }
    for (const v of ["history", "progress", "more"]) { await page.goto(srv.url + "#" + v); await grab(); }
    shots[name] = html;
    assert.deepEqual(errors, []);
    await ctx.close(); srv.server.close();
  }
  assert.equal(shots.new.length, shots.old.length);
  shots.new.forEach((h, i) => assert.equal(h, shots.old[i], "screen " + i + " differs"));
});

test("after the deload week, suggestions use the last normal week, not the deload", async () => {
  const srv = await serve(NEW);
  const { ctx, page, errors } = await open(srv);
  const history = deloadHistory();
  // Week 7 (deload) done with the lighter loads; the pull-up was only ever logged here.
  for (const s of [session(7, 0, [[[275, 6], [275, 6]], [[20, 6], [20, 6]], [[350, 7]]]),
    session(7, 1, [[[140, 9], [140, 8]], [[115, 6], [115, 6]], []])]) history[s.id] = s;
  await seed(page, srv.url, history);
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 0);

  assert.equal(await page.$$eval("[data-deload], .tech.banner", (els) => els.length), 0, "no deload hints in week 8");
  const hint = (i) => page.textContent("#ex-" + i + " .hint");
  assert.match(await hint(0), /Last time \([^)]*\): 315×6, 335×4 · deload week skipped/);
  assert.match(await hint(0), /Same load \(335\)/);
  assert.equal(await page.getAttribute("#w-0-0", "placeholder"), "315");
  assert.equal(await page.getAttribute("#w-0-1", "placeholder"), "335");
  assert.equal(await page.getAttribute("#r-0-0", "placeholder"), "6");
  assert.equal((await hint(1)).trim(), "Only deload-week logs so far");
  assert.equal(await page.getAttribute("#w-1-0", "placeholder"), "");
  // 400 x 8 hit the top of 6-8 last normal week, so the usual rule says go up (from the deload 350 it would be 355).
  assert.equal(await page.getAttribute("#w-2-0", "placeholder"), "405");

  await page.click('[data-act=switchday][data-d="1"]');
  await page.click('[data-act=switchday][data-d="1"]');
  assert.equal(await page.getAttribute("#w-0-0", "placeholder"), "160");
  assert.equal(await page.getAttribute("#w-1-0", "placeholder"), "100");

  const after = (await stored(page)).sessions;
  for (const id of Object.keys(history)) assert.deepEqual(after[id], history[id], "session " + id + " unchanged");
  assert.deepEqual(errors, []);
  await ctx.close(); srv.server.close();
});

test("assisted exercises progress by taking assistance away in normal weeks", async () => {
  const srv = await serve(NEW);
  const { ctx, page, errors } = await open(srv);
  const history = deloadHistory(); // week 6 Upper: Assisted Pull-Up 100 x 7, 100 x 6
  const fb = session(6, 0, [[[315, 6], [335, 4]], [[150, 8], [150, 8]], [[400, 8]]]); // Pull-Up 150 x 8 on both sets
  history[fb.id] = fb;
  await seed(page, srv.url, history);
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 0);
  const hint = (i) => page.textContent("#ex-" + i + " .hint");

  // Plain "Pull-Up": treated as added weight until you say it's assistance.
  assert.equal(await page.isChecked("#as-1"), false, "the assistance switch shows in a normal week");
  assert.match(await hint(1), /Go up to 155 lb/);
  assert.equal(await page.getAttribute("#w-1-0", "placeholder"), "155");
  await page.check("#as-1");
  assert.match(await hint(1), /Drop the assistance to 145 lb\. If that drops you under 6 reps, stay at 150/);
  assert.equal(await page.getAttribute("#w-1-0", "placeholder"), "145");
  assert.deepEqual((await stored(page)).settings.assisted, { "Pull-Up (Wide Grip)": true });

  // "Assisted Pull-Up" is assisted by name; 7 and 6 reps didn't reach the top of 6-8, so keep the assistance.
  await page.click('[data-act=switchday][data-d="1"]');
  await page.click('[data-act=switchday][data-d="1"]');
  assert.equal(await page.$("#as-1"), null, "no switch needed when the name says assisted");
  assert.match(await hint(1), /Same assistance \(100 lb\), beat your reps\./);
  assert.equal(await page.getAttribute("#w-1-0", "placeholder"), "100");
  assert.match(await hint(0), /Go up to 165 lb|Same load \(160\)/, "normal exercises unchanged");

  const after = (await stored(page)).sessions;
  for (const id of Object.keys(history)) assert.deepEqual(after[id], history[id], "session " + id + " unchanged");
  assert.deepEqual(errors, []);
  await ctx.close(); srv.server.close();
});

test("copy for my coach: one workout or a range, as plain text, nothing saved", async () => {
  const srv = await serve(NEW);
  const { ctx, page, errors } = await open(srv);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: srv.url.slice(0, -1) });
  const history = deloadHistory();
  history["t-w6d0"].ex[0].note = "belt on set 2";
  history["t-w6d0"].notes = "slept 6h";
  await seed(page, srv.url, history);
  const before = await stored(page);

  // From a workout screen.
  await page.goto(srv.url + "#w-t-w6d0");
  await page.click("[data-act=coach][data-r=open]");
  await page.waitForFunction(() => !document.querySelector("#coachbox").hidden);
  const one = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(await page.inputValue("#coachbox"), one, "the same text is shown on screen");
  assert.match(one, /^Full Body Week 6 \d{1,2}-\d{1,2}\n•\tDate: \d{4}-\d{2}-\d{2}\n•\tStart Time: \d{2}:\d{2} (AM|PM)\n•\tDuration: 60 minutes\nExercises:\n/);
  assert.equal(one.split("\n\n").length, 1, "one workout");
  assert.match(one, /1\.\tSquat\n•\tSet 1: 315 lb x 6 reps\n•\tSet 2: 335 lb x 4 reps\n•\tNote: belt on set 2\n/);
  assert.match(one, /2\.\tPull-Up \(Wide Grip\)\n•\tSet 1: not done/);
  assert.match(one, /\nNotes: slept 6h$/);

  // From History: everything, oldest first.
  await page.goto(srv.url + "#history");
  await page.click("[data-act=coach][data-r=all]");
  await page.waitForFunction(() => !document.querySelector("#coachbox").hidden);
  const all = await page.evaluate(() => navigator.clipboard.readText());
  const heads = all.split("\n\n").map((b) => b.split("\n")[0]);
  assert.deepEqual(heads.map((h) => h.replace(/ \d{1,2}-\d{1,2}$/, "")), ["Full Body Week 5", "Full Body Week 6", "Upper Week 6", "Lower Week 6", "Arms/Delts Week 6"]);
  assert.match(all, /2\.\tAssisted Pull-Up\n•\tSet 1: 100 lb x 7 reps\n•\tSet 2: 100 lb x 6 reps\n•\tNote: assisted; the weight is machine assistance, so lower is harder/);
  assert.match(all, /2\.\tDead Hang\n•\tSet 1: 45 seconds\n•\tSet 2: 40 seconds/);

  await page.click("[data-act=coach][data-r=last]");
  await page.waitForFunction(() => document.querySelector("#coachbox").value.startsWith("Arms/Delts"));
  assert.equal((await page.inputValue("#coachbox")).split("\n\n").length, 1);

  assert.deepEqual(await stored(page), before, "copying never changes stored data");
  assert.deepEqual(errors, []);
  await ctx.close(); srv.server.close();
});

// A copy of this build with a new version number, like the next update after this one.
function nextBuild() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minmax-next-"));
  fs.cpSync(NEW, dir, { recursive: true });
  const sw = path.join(dir, "sw.js");
  fs.writeFileSync(sw, fs.readFileSync(sw, "utf8").replace(/const CACHE = "minmax-[^"]+"/, 'const CACHE = "minmax-next"'));
  const idx = path.join(dir, "index.html");
  fs.writeFileSync(idx, fs.readFileSync(idx, "utf8").replace("</body>", '<div id="next-build" hidden></div></body>'));
  return dir;
}

test("an update shows a Reload prompt, and reloading keeps the workout in progress", async () => {
  const srv = await serve(NEW);
  const { page, errors } = await open(srv, { sw: true });
  await seed(page, srv.url, normalHistory());
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now running under the service worker, like the installed app
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller));
  assert.equal(await page.$(".updbar"), null, "no prompt on the first install");
  await logHalfAWorkout(page);
  const before = await stored(page), inputs = await values(page);

  srv.dir = nextBuild(); // the next update is published
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // you switch back to the app
  await page.waitForSelector(".updbar", { timeout: 15000 });
  assert.match(await page.textContent(".updbar"), /A new version of the app is ready\. Your workouts are kept\./);
  assert.deepEqual(await stored(page), before, "nothing changes until you tap Reload");
  assert.deepEqual(await values(page), inputs);

  await page.click('[data-upd="reload"]');
  await page.waitForSelector("#next-build", { state: "attached" });
  assert.equal(await page.$(".updbar"), null);
  assert.deepEqual(await stored(page), before, "storage is identical after updating");
  assert.deepEqual(await values(page), inputs, "the workout on screen is the same after updating");
  assert.deepEqual(errors, []);
});

test("Later hides the update prompt without reloading", async () => {
  const srv = await serve(NEW);
  const { page } = await open(srv, { sw: true });
  await seed(page, srv.url, normalHistory());
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  srv.dir = nextBuild();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForSelector(".updbar", { timeout: 15000 });
  await page.evaluate(() => { window.__stay = 1; });
  await page.click('[data-upd="later"]');
  assert.equal(await page.$(".updbar"), null);
  assert.equal(await page.evaluate(() => window.__stay), 1, "the page was not reloaded");
});

test("a workout left running shows as 45 min, and the real times are kept", async () => {
  const srv = await serve(NEW);
  const { page, errors } = await open(srv);
  const history = deloadHistory();
  const s = history["t-w6d3"];
  s.finishedAt = s.startedAt + 192 * 60000; s.updatedAt = s.finishedAt; // forgot to tap Finish
  await seed(page, srv.url, history);
  const before = await stored(page);
  await page.goto(srv.url + "#history");
  const row = (id) => page.textContent('[data-act=open][data-id="' + id + '"] .meta');
  assert.match(await row("t-w6d3"), /· 45 min \(adjusted from 3h 12m\)/);
  assert.match(await row("t-w6d2"), /· 1h 0m$/, "normal workouts are unchanged");

  await page.goto(srv.url + "#more");
  assert.match(await page.textContent('label[for="st-long"]'), /Workouts over 68 min/);
  await page.selectOption("#st-long", "0");
  await page.goto(srv.url + "#history");
  assert.match(await row("t-w6d3"), /· 3h 12m$/, "turned off: the real time");

  const after = await stored(page);
  assert.deepEqual(after.sessions, before.sessions, "the logged start and finish times are never changed");
  assert.deepEqual(after.settings.longFix, { on: false });
  assert.deepEqual(errors, []);
});

test("plate loading: a panel on plate-loaded exercises and a calculator on the Guide tab", async () => {
  const srv = await serve(NEW);
  const { page, errors } = await open(srv);
  const history = deloadHistory(); // week 6 Full Body squat 315 x 6, 335 x 4
  await seed(page, srv.url, history);
  const before = await stored(page);
  const rows = (i) => page.$$eval("#pl-" + i + " .plrow", (els) => els.map((e) => e.textContent));

  // A logged workout: plates for what you lifted.
  await page.goto(srv.url + "#w-t-w6d0");
  assert.deepEqual(await rows(0), ["Set 1 · 315 lb45 + 45 + 45 per side", "Set 2 · 335 lb45 + 45 + 45 + 10 per side"]);
  assert.equal(await page.$("#pl-1"), null, "no panel on the pull-up");
  assert.equal(await page.$("#pl-2"), null, "no panel on the calf raise");

  // A new workout: plates for the greyed-out suggestion, then for what you type.
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 0);
  await page.click('details[data-pl="0"] > summary');
  assert.deepEqual(await rows(0), ["Set 1 · 315 lb45 + 45 + 45 per side", "Set 2 · 335 lb45 + 45 + 45 + 10 per side"]);
  await page.fill("#w-0-0", "275"); await page.fill("#w-0-1", "275");
  assert.deepEqual(await rows(0), ["Set 1–2 · 275 lb45 + 45 + 25 per side"]);
  await page.fill("#pb-0", "55"); await page.dispatchEvent("#pb-0", "change"); // a heavier bar
  assert.deepEqual(await rows(0), ["Set 1–2 · 275 lb45 + 45 + 10 + 10 per side"]);
  assert.match(await page.textContent("#pl-0"), /With 55 lb bar\./);
  assert.deepEqual((await stored(page)).settings.plateBase, { "Squat (Your Choice)": 55 });
  await page.click('#ex-0 [data-act=done][data-s="0"]'); // the screen redraws; the panel stays open
  assert.equal(await page.getAttribute('details[data-pl="0"]', "open"), "");

  // Leg press: plates only, live as you type.
  await page.click('[data-act=switchday][data-d="2"]');
  await page.click('[data-act=switchday][data-d="2"]');
  const lp = await page.$$eval("#main h3", (els) => els.map((e) => e.textContent).indexOf("Leg Press"));
  assert.match(await page.textContent("#pl-" + lp), /Enter a load and the plates show here\./);
  await page.fill("#w-" + lp + "-0", "400");
  assert.deepEqual(await rows(lp), ["Set 1 · 400 lb45 + 45 + 45 + 45 + 10 + 10 per side"]);
  assert.match(await page.textContent("#pl-" + lp), /Sled weight varies by machine/);

  // Guide tab calculator.
  await page.goto(srv.url + "#more");
  await page.fill("#pc-w", "225");
  assert.equal(await page.textContent("#pc-out .plrow b"), "45 + 45 per side");
  await page.selectOption("#pc-kind", "onearm");
  await page.fill("#pc-w", "90");
  assert.equal(await page.textContent("#pc-out .plrow b"), "45 + 45 on the end");
  await page.selectOption("#pc-kind", "barbell");
  await page.uncheck('[data-f=plateset][value="45"]'); // a gym with no 45s
  await page.fill("#pc-w", "225");
  assert.equal(await page.textContent("#pc-out .plrow b"), "35 + 35 + 10 + 10 per side");
  assert.deepEqual((await stored(page)).settings.plates, { lb: [35, 25, 10, 5, 2.5] });

  const after = await stored(page);
  for (const id of Object.keys(history)) assert.deepEqual(after.sessions[id], before.sessions[id], "session " + id + " unchanged");
  assert.deepEqual(errors, []);
});

test("starting a workout shows the growth reminder once; nothing is saved", async () => {
  const srv = await serve(NEW);
  const { page, errors } = await open(srv);
  await seed(page, srv.url, deloadHistory());
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="8"]');
  const before = await stored(page);
  await page.click('[data-act=start][data-w="8"][data-d="0"]');
  await page.waitForSelector(".pump");
  assert.equal(await page.textContent("#pump-t"), "Growth only happens when it hurts");
  assert.match(await page.textContent(".pump p"), /The last few reps of every set, the ones that burn, are where the muscle gets built\./);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.pump), "go", "the button has focus");
  const live = Object.values((await stored(page)).sessions).filter((s) => s.status === "active");
  assert.equal(live.length, 1, "the workout started underneath");
  await page.click("[data-pump]");
  assert.equal(await page.$(".pump"), null);
  await page.fill("#w-0-0", "315"); // the workout is usable once it's closed
  await page.reload();
  await page.waitForSelector("#w-0-0");
  assert.equal(await page.$(".pump"), null, "no reminder when the app reopens mid-workout");
  const after = await stored(page);
  assert.deepEqual(Object.keys(after.settings).sort(), Object.keys(before.settings).sort(), "nothing new in settings");

  // Deload and intro weeks get the matching message instead.
  await page.goto(srv.url + "#program");
  await page.click('[data-act=week][data-w="7"]');
  await page.click('[data-act=start][data-w="7"][data-d="1"]');
  await page.waitForSelector(".pump");
  assert.equal(await page.textContent("#pump-t"), "Deload week");
  await page.click(".pump", { position: { x: 5, y: 5 } }); // tapping outside closes it too
  assert.equal(await page.$(".pump"), null);
  await page.goto(srv.url + "#program");
  await page.click('[data-act=week][data-w="1"]');
  await page.click('[data-act=start][data-w="1"][data-d="0"]');
  await page.waitForSelector(".pump");
  assert.equal(await page.textContent("#pump-t"), "Intro week");
  assert.deepEqual(errors, []);
});

test("finishing a workout copies its coach summary", async () => {
  const srv = await serve(NEW);
  const { ctx, page, errors } = await open(srv);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: srv.url.slice(0, -1) });
  await seed(page, srv.url, deloadHistory());
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 0);
  await page.fill("#w-0-0", "315"); await page.fill("#r-0-0", "7");
  await page.click('#ex-0 [data-act=done][data-s="0"]');
  await page.fill("#note-0", "felt strong");
  await page.waitForTimeout(50);
  await page.click("[data-act=finish]");
  await page.waitForFunction(() => /Coach summary copied/.test((document.querySelector(".toast") || {}).textContent || ""));
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(text, /^Full Body Week 8 \d{1,2}-\d{1,2}\n•\tDate: /);
  assert.match(text, /1\.\tSquat\n•\tSet 1: 315 lb x 7 reps \(new best\)\n•\tSet 2: not done\n•\tNote: felt strong/);
  assert.equal(text.split("\n\n").length, 1, "just the workout you finished");
  const done = Object.values((await stored(page)).sessions).filter((s) => s.week === 8 && s.status === "done");
  assert.equal(done.length, 1, "the workout is saved as finished");

  // Can be turned off.
  await page.goto(srv.url + "#more");
  await page.selectOption("#st-cof", "0");
  assert.equal((await stored(page)).settings.copyOnFinish, false);
  await page.evaluate(() => navigator.clipboard.writeText("untouched"));
  await page.goto(srv.url + "#program");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 1);
  await page.click("[data-act=finish]");
  await page.waitForFunction(() => /^Saved: /.test((document.querySelector(".toast") || {}).textContent || ""));
  assert.doesNotMatch(await page.textContent(".toast"), /copied/i);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "untouched");
  assert.deepEqual(errors, []);
});

test("PR badges on assisted exercises: less help is a PR, more help is not", async () => {
  const srv = await serve(NEW);
  const { page, errors } = await open(srv);
  const history = deloadHistory(); // week 6 Upper: Assisted Pull-Up 100 x 7, 100 x 6
  // An older bug flagged more assistance as a PR; that stored flag must no longer show.
  const easier = session(5, 1, [[], [[120, 8], [120, 8]], []]);
  easier.startedAt = history["t-w6d1"].startedAt + 864e5; easier.finishedAt = easier.startedAt + 3600e3;
  easier.ex[1].sets[0].pr = true;
  history[easier.id] = easier;
  await seed(page, srv.url, history);
  const before = await stored(page);

  await page.goto(srv.url + "#w-" + easier.id);
  assert.equal(await page.$("#ex-1 .pr"), null, "120 lb of help after 100 is not a PR, even with the old stored flag");

  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 1);
  const tick = async (si, w, r) => { await page.fill("#w-1-" + si, String(w)); await page.fill("#r-1-" + si, String(r)); await page.click('#ex-1 [data-act=done][data-s="' + si + '"]'); };
  await tick(0, 110, 9);
  assert.equal(await page.$("#ex-1 .set:nth-of-type(2) .pr"), null, "more help for more reps: no PR");
  await tick(1, 90, 6);
  assert.ok(await page.$("#ex-1 .pr"), "less help than ever, in the rep range: PR");
  assert.equal(await page.$$eval("#ex-1 .pr", (els) => els.length), 1);

  // Progress: least assistance, lower is better.
  await page.goto(srv.url + "#progress");
  await page.selectOption("#pex", "Assisted Pull-Up");
  assert.match(await page.textContent("#main .eyebrow"), /Least assistance \(lb\), lower is better/);
  assert.match(await page.textContent("#main"), /Assisted Pull-Up[^]*?90 assist×6/);

  const after = await stored(page);
  for (const id of Object.keys(history)) assert.deepEqual(after.sessions[id], before.sessions[id], "session " + id + " unchanged");
  assert.deepEqual(errors, []);
});

test("a skipped exercise can be unskipped, with anything logged kept", async () => {
  const srv = await serve(NEW);
  const { page, errors } = await open(srv);
  await seed(page, srv.url, deloadHistory());
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 0);
  await page.fill("#w-0-0", "315"); await page.fill("#r-0-0", "6");
  await page.click('#ex-0 [data-act=done][data-s="0"]');
  await page.click("#ex-0 .row [data-act=skip]"); // the accidental tap
  assert.ok(await page.isVisible("#ex-0 .unskip"), "Unskip shows on the collapsed card");
  assert.equal(await page.isVisible("#w-0-0"), false);
  assert.match(await page.textContent("#main .sub"), /1\/3 sets/, "skipped sets drop out of the count");
  await page.click("#ex-0 .unskip [data-act=skip]");
  assert.equal(await page.$("#ex-0 .unskip"), null);
  assert.equal(await page.inputValue("#w-0-0"), "315", "what you logged is still there");
  const live = Object.values((await stored(page)).sessions).find((s) => s.status === "active");
  assert.equal(live.ex[0].skipped, false);
  assert.deepEqual(live.ex[0].sets[0], { ...live.ex[0].sets[0], w: "315", r: "6", done: true });

  // Also on a finished workout, from History.
  await page.click("[data-act=finish]");
  await page.goto(srv.url + "#w-" + live.id);
  await page.click("#ex-1 .row [data-act=skip]");
  await page.click("#ex-1 .unskip [data-act=skip]");
  assert.equal(Object.values((await stored(page)).sessions).find((s) => s.id === live.id).ex[1].skipped, false);
  assert.deepEqual(errors, []);
});

test("a workout finished by accident can be reopened, with everything kept", async () => {
  const srv = await serve(NEW);
  const { page, errors } = await open(srv);
  await seed(page, srv.url, deloadHistory());
  await page.click("[data-tab=program]");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 0);
  await page.fill("#w-0-0", "315"); await page.fill("#r-0-0", "6");
  await page.click('#ex-0 [data-act=done][data-s="0"]');
  await page.fill("#snotes", "good session");
  await page.waitForTimeout(50);
  await page.click("[data-act=finish]"); // oops, one exercise to go
  const id = Object.values((await stored(page)).sessions).find((s) => s.week === 8).id;
  const finished = (await stored(page)).sessions[id];
  assert.equal(finished.status, "done");

  await page.goto(srv.url + "#w-" + id);
  await page.click("[data-act=reopen]");
  assert.equal(await page.textContent("[data-act=reopen]"), "Tap again to reopen", "asks for a second tap");
  assert.equal((await stored(page)).sessions[id].status, "done", "nothing changes on the first tap");
  await page.click("[data-act=reopen]");
  const reopened = (await stored(page)).sessions[id];
  assert.equal(reopened.status, "active");
  assert.equal(reopened.finishedAt, null);
  assert.equal(reopened.startedAt, finished.startedAt, "start time kept");
  assert.deepEqual(reopened.ex, finished.ex, "every set and note kept");
  assert.equal(reopened.notes, "good session");
  assert.ok(await page.isVisible("[data-act=finish]"), "back to an in-progress workout");
  assert.equal(await page.inputValue("#w-0-0"), "315");
  await page.goto(srv.url + "#today");
  assert.match(await page.textContent(".hero"), /In progress · Week 8/);

  // Finishing again works as normal.
  await page.goto(srv.url + "#w-" + id);
  await page.fill("#w-1-0", "100"); await page.fill("#r-1-0", "8");
  await page.click('#ex-1 [data-act=done][data-s="0"]');
  await page.click("[data-act=finish]");
  const done = (await stored(page)).sessions[id];
  assert.equal(done.status, "done");
  assert.ok(done.finishedAt >= finished.finishedAt);
  assert.equal(done.ex[1].sets[0].done, true);

  // Only one workout can be in progress at a time.
  await page.goto(srv.url + "#program");
  await page.click('[data-act=week][data-w="8"]');
  await start(page, 8, 1);
  await page.goto(srv.url + "#w-" + id);
  await page.click("[data-act=reopen]"); await page.click("[data-act=reopen]");
  assert.equal((await stored(page)).sessions[id].status, "done", "not reopened while another is in progress");
  assert.match(await page.textContent(".toast"), /Finish or delete the workout in progress first/);
  assert.deepEqual(errors, []);
});
