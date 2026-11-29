const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const Core = require("../core.js");
const { build } = require("../model.js");

const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const { runnerFromParams } = require("../model.js");
const race = JSON.parse(read("data/race.json"));
const keith = runnerFromParams({ name: "Keith", goal: "4:35", wave: "7:10", sel: "9406136" }, race);
const model = build(keith.runner);
const cams = Core.loadCameras(read("data/cameras.csv"));
const sea = iso => Date.parse(iso + "-08:00");   // Seattle wall-clock on race day (PST)

test("parseCSV handles quotes, commas, escaped quotes, CRLF", () => {
  const rows = Core.parseCSV('a,b\r\n"x, y","say ""hi"""\r\n\r\n3,4');
  assert.deepStrictEqual(rows, [{ a: "x, y", b: 'say "hi"' }, { a: "3", b: "4" }]);
});

test("loadCameras skips bad rows with a warning instead of failing", () => {
  const csv = "mile,show,rating,name,id,still_url,hls_url\n" +
    "1,yes,great,Good,A,https://x/a.jpg,\n" +
    "abc,yes,,Bad mile,B,https://x/b.jpg,\n" +
    "2,maybe,,Bad show,C,https://x/c.jpg,\n" +
    "3,yes,,Dup,A,https://x/d.jpg,\n" +
    "4,yes,,No media,D,https://x/page.html,\n" +
    "5,no,poor,Hidden,E,https://x/e.jpg,\n";
  const warnings = [];
  const out = Core.loadCameras(csv, { warn: w => warnings.push(w) });
  assert.deepStrictEqual(out.map(c => c.id), ["A"]);
  assert.strictEqual(warnings.length, 4, warnings.join("\n"));
  assert.deepStrictEqual(Core.loadCameras(csv, { showHidden: true }).map(c => c.id), ["A", "E"]);
});

test("rangeText shows viewer time plus Seattle time when they differ", () => {
  const [a, b] = model.windowMs(18.86);
  assert.strictEqual(Core.rangeText(a, b, "America/Los_Angeles", "America/Los_Angeles"),
                     "10:21–10:38 am Seattle time");
  assert.strictEqual(Core.rangeText(a, b, "America/New_York", "America/Los_Angeles"),
                     "1:21–1:38 pm your time (10:21–10:38 am Seattle)");
  // am/pm kept on both ends when the range crosses noon
  assert.strictEqual(Core.fmtRange(sea("2026-11-29T11:58"), sea("2026-11-29T12:04"), "America/Los_Angeles"),
                     "11:58 am–12:04 pm");
});

test("test clock runs at speed, pauses, steps", () => {
  let real = 1000;
  const clock = Core.makeClock({ test: true, startMs: 0, speed: 60, realNow: () => real });
  real += 1000; assert.strictEqual(clock.now(), 60000);
  clock.pause(); real += 5000; assert.strictEqual(clock.now(), 60000);
  clock.step(30000); assert.strictEqual(clock.now(), 90000);
  clock.resume(); real += 1000; assert.strictEqual(clock.now(), 150000);
  const realClock = Core.makeClock({ realNow: () => 42 });
  assert.strictEqual(realClock.now(), 42);
});

const pickId = (iso, opts, list = cams) => list[Core.pickCamera(list, model, sea(iso), opts).index].id;
const camById = id => cams.find(c => c.id === id);

test("pickCamera: 10:27 am on race day is Fremont (CMR-0392), per the handoff doc", () => {
  assert.strictEqual(pickId("2026-11-29T10:27"), "CMR-0392");
});

test("pickCamera: cuts over at the midpoint between expected times (Fremont holds until ~11:05)", () => {
  // Fremont ETA ~10:27, finish cam ~11:43 → midpoint ~11:05 (Keith: it switched to the finish too early).
  assert.strictEqual(pickId("2026-11-29T11:00"), "CMR-0392");
  assert.strictEqual(pickId("2026-11-29T11:10"), "CMR-0261");
  // Lake Washington gap: 23rd Ave lid (~7:42) until the midpoint with Montlake (~9:46) ≈ 8:44.
  assert.strictEqual(pickId("2026-11-29T08:30"), "CMR-0360");
  assert.ok(camById(pickId("2026-11-29T09:00")).mile > 15, "after ~8:44 it should be at Montlake");
});

test("pickCamera: before the start → first camera; after the finish → last camera", () => {
  assert.strictEqual(Core.pickCamera(cams, model, sea("2026-11-29T06:00")).index, 0);
  assert.strictEqual(Core.pickCamera(cams, model, sea("2026-11-29T13:00")).index, cams.length - 1);
});

test("pickCamera: still-only cameras never get an auto-advance slot", () => {
  const withHidden = Core.loadCameras(read("data/cameras.csv"), { showHidden: true });
  assert.ok(withHidden.some(c => !Core.isLive(c)), "fixture needs at least one still");
  for (const s of Core.slots(withHidden, model)) assert.ok(Core.isLive(withHidden[s.index]), withHidden[s.index].id);
});

test("pickCamera: sweeping race morning every 5 s visits every live camera once, in mile order", () => {
  const seen = [];
  for (let t = sea("2026-11-29T07:00"); t <= sea("2026-11-29T12:10"); t += 5000) {
    const i = Core.pickCamera(cams, model, t).index;
    if (seen[seen.length - 1] !== i) seen.push(i);
  }
  const live = cams.map((c, i) => i).filter(i => Core.isLive(cams[i]));
  assert.deepStrictEqual(seen, live);
});

test("pickCamera: a manual offset shifts which camera is current", () => {
  // At 10:27 with the runner 30 min behind the model, he should be well before Fremont.
  assert.ok(camById(pickId("2026-11-29T10:27", { offsetMin: 30 })).mile < 18.86);
});

test("raceTime parses HH:MM on race day and full local timestamps", () => {
  const runner = keith.runner;
  assert.strictEqual(Core.raceTime(runner, "07:05"), sea("2026-11-29T07:05"));
  assert.strictEqual(Core.raceTime(runner, "2026-11-29T10:27"), sea("2026-11-29T10:27"));
  assert.ok(Number.isNaN(Core.raceTime(runner, "soon")));
});

test("fmtDuration", () => {
  assert.strictEqual(Core.fmtDuration(20000), "<1 min");
  assert.strictEqual(Core.fmtDuration(23 * 60000), "23 min");
  assert.strictEqual(Core.fmtDuration(65 * 60000), "1 h 05 min");
});

test("runnerFromParams: even pace at the goal, chosen wave, tracker ID", () => {
  assert.deepStrictEqual([keith.name, keith.wave, keith.sel, keith.problems], ["Keith", "7:10", "9406136", []]);
  // 4:35 goal from the 7:10 wave → finish at 11:45 on plan.
  assert.strictEqual(Core.fmt(model.etaMs(26.2), "America/Los_Angeles"), "11:45 am");
  const early = build(runnerFromParams({ goal: "3:00", wave: "7:00" }, race).runner);
  assert.strictEqual(Core.fmt(early.etaMs(26.2), "America/Los_Angeles"), "10:00 am");
});

test("runnerFromParams: bad or missing values are reported, not fatal", () => {
  const r = runnerFromParams({ goal: "four hours", wave: "6:00", sel: "abc" }, race);
  assert.strictEqual(r.runner, null);
  assert.strictEqual(r.name, "Runner");
  assert.strictEqual(r.wave, "7:10");
  assert.strictEqual(r.sel, null);
  assert.strictEqual(r.problems.length, 3, r.problems.join("; "));
  assert.strictEqual(runnerFromParams({}, race).problems.length, 0);   // empty = just not configured
});

test("waveForGoal follows the race's wave guidance", () => {
  const { waveForGoal, parseGoal } = require("../model.js");
  const w = g => waveForGoal(parseGoal(g), race);
  assert.deepStrictEqual(["3:00", "3:10", "3:15", "3:50", "4:00", "4:01", "4:37", "6:30"].map(w),
                         ["7:00", "7:00", "7:05", "7:05", "7:05", "7:10", "7:10", "7:10"]);
  // No wave param → derived; an explicit wave wins (walkers, late starts).
  assert.strictEqual(runnerFromParams({ goal: "3:30" }, race).wave, "7:05");
  assert.strictEqual(runnerFromParams({ goal: "3:30", wave: "7:10" }, race).wave, "7:10");
});

test("cameraTiming: before / now / after a camera's window", () => {
  // Fremont window 10:21–10:38 for a 4:35 goal from 7:10.
  const t1 = Core.cameraTiming(model, 18.86, sea("2026-11-29T10:00"));
  assert.strictEqual(t1.when, "before");
  assert.strictEqual(Core.fmtDuration(t1.inMs), "21 min");
  assert.strictEqual(Core.cameraTiming(model, 18.86, sea("2026-11-29T10:30")).when, "now");
  const t3 = Core.cameraTiming(model, 18.86, sea("2026-11-29T11:00"));
  assert.strictEqual(t3.when, "after");
  assert.ok(t3.agoMs > 25 * 60000 && t3.agoMs < 40 * 60000);
});
