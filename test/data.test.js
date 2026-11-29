// Validates the hand-edited data files. Run after editing data/cameras.csv or data/race.json.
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

test("data/race.json: required keys present and a sample runner builds", () => {
  const race = JSON.parse(read("data/race.json"));
  for (const k of ["date", "timezone", "utc_offset", "distance_mi", "waves", "default_wave",
                   "tracker_home", "tracker_runner_url", "scenarios"])
    assert.ok(k in race, `missing ${k}`);
  assert.ok(race.waves.includes(race.default_wave));
  assert.ok(race.tracker_runner_url.includes("{sel}"));
  const { runner } = require("../model.js").runnerFromParams({ goal: "4:00" }, race);
  assert.ok(build(runner).etaMs(race.distance_mi) > Date.parse(runner.start));
});
