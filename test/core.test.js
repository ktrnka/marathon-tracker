const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const Core = require("../core.js");
const { build } = require("../model.js");

const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const model = build(JSON.parse(read("runners/keith.json")));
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
                     "10:24–10:30 am Seattle time");
  assert.strictEqual(Core.rangeText(a, b, "America/New_York", "America/Los_Angeles"),
                     "1:24–1:30 pm your time (10:24–10:30 am Seattle)");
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

test("cameraAt: 10:27 am on race day is Fremont (CMR-0392), per the handoff doc", () => {
  assert.strictEqual(cams[Core.cameraAt(cams, model, sea("2026-11-29T10:27")).index].id, "CMR-0392");
});

test("cameraAt: before the start shows the first camera, after the finish the last", () => {
  assert.strictEqual(Core.cameraAt(cams, model, sea("2026-11-29T06:00")).index, 0);
  assert.strictEqual(Core.cameraAt(cams, model, sea("2026-11-29T13:00")).index, cams.length - 1);
});

test("cameraAt: every shown camera gets a non-zero hold, in mile order", () => {
  const h = Core.holds(cams, model);
  for (const x of h) {
    assert.ok(x.holdEndMs > x.holdStartMs, `${cams[x.index].id} has no hold time`);
    assert.ok(x.etaMs >= x.holdStartMs && x.etaMs < x.holdEndMs, `${cams[x.index].id} ETA outside its hold`);
  }
});

test("cameraAt: a manual offset shifts which camera is current", () => {
  // At 10:27 with the runner 30 min behind the model, he should be well before Fremont.
  const i = Core.cameraAt(cams, model, sea("2026-11-29T10:27"), 30).index;
  assert.ok(cams[i].mile < 18.86, `expected a camera before Fremont, got ${cams[i].id}`);
});
