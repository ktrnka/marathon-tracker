// Validates the hand-edited data files. Run after editing data/cameras.csv or runners/*.json.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const Core = require("../core.js");
const { build } = require("../model.js");

const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

test("data/cameras.csv: every row is valid (no row would be skipped)", () => {
  const warnings = [];
  const all = Core.loadCameras(read("data/cameras.csv"), { showHidden: true, warn: w => warnings.push(w) });
  assert.deepStrictEqual(warnings, []);
  assert.ok(all.length > 0);
  const header = Core.parseCSV(read("data/cameras.csv"))[0];
  for (const col of ["mile", "show", "rating", "name", "id", "owner", "still_url", "hls_url"])
    assert.ok(col in header, `missing column ${col}`);
});

test("data/cameras.csv: at least one shown camera", () => {
  assert.ok(Core.loadCameras(read("data/cameras.csv")).length > 0);
});

test("data/course.csv: mile markers 0..26 with coordinates", () => {
  const rows = Core.parseCSV(read("data/course.csv"));
  assert.ok(rows.length >= 27);
  for (const r of rows) assert.ok(Number.isFinite(+r.lat) && Number.isFinite(+r.lon), `bad coords at mile ${r.mile}`);
});

for (const f of fs.readdirSync(path.join(root, "runners")).filter(f => f.endsWith(".json"))) {
  test(`runners/${f}: required keys present and model builds`, () => {
    const r = JSON.parse(read(`runners/${f}`));
    for (const k of ["name", "start", "timezone", "distance_mi", "run_pace", "walk", "pacer", "scenarios"])
      assert.ok(k in r, `missing ${k}`);
    assert.ok(!Number.isNaN(Date.parse(r.start)), "start must be an ISO timestamp with offset");
    const m = build(r);
    assert.ok(m.etaMs(r.distance_mi) > m.startMs);
  });
}
