// Run: node --test test/
// Checks the JS pacing model against the numbers in the handoff doc.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { build } = require("../model.js");

const runner = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/keith-detailed.json"), "utf8"));
const m = build(runner);

function seattleHHMM(ms) {
  return new Date(ms).toLocaleTimeString("en-US", {
    timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit", hour12: false,
  });
}
// Allow +/- 1 minute for rounding differences vs the doc's model.
function near(ms, hhmm, label) {
  const [h, mm] = hhmm.split(":").map(Number);
  const got = seattleHHMM(ms);
  const [gh, gm] = got.split(":").map(Number);
  const diff = Math.abs((gh * 60 + gm) - (h * 60 + mm));
  assert.ok(diff <= 1, `${label}: expected ~${hhmm}, got ${got}`);
}

test("finish times match the doc (plan 11:43, fade 11:50)", () => {
  near(m.etaMs(26.2, "plan"), "11:43", "plan finish");
  near(m.etaMs(26.2, "fade"), "11:50", "fade finish");
});

test("per-mile plan/fade times match the doc table", () => {
  const rows = { 1: ["7:19", "7:19"], 8: ["8:32", "8:32"], 13: ["9:25", "9:25"], 19: ["10:28", "10:28"],
                 21: ["10:48", "10:50"], 24: ["11:21", "11:24"] };
  for (const [mile, [plan, fade]] of Object.entries(rows)) {
    near(m.etaMs(+mile, "plan"), plan, `mile ${mile} plan`);
    near(m.etaMs(+mile, "fade"), fade, `mile ${mile} fade`);
  }
});

test("walks match the doc (8:10-8:37, 9:10-9:16, 10:10-10:19, 11:10-11:18)", () => {
  const w = m.sims.plan.walks.map(x => [seattleHHMM(m.startMs + x.t0 * 1000), seattleHHMM(m.startMs + x.t1 * 1000)]);
  const want = [["8:10", "8:37"], ["9:10", "9:16"], ["10:10", "10:19"], ["11:10", "11:18"]];
  assert.strictEqual(w.length, 4, JSON.stringify(w));
  want.forEach(([a, b], i) => { near(m.startMs + m.sims.plan.walks[i].t0 * 1000, a, `walk ${i + 1} start`);
                                near(m.startMs + m.sims.plan.walks[i].t1 * 1000, b, `walk ${i + 1} end`); });
  assert.strictEqual(m.sims.fade.walks.length, 3, "fade scenario has no 4th walk");
});

test("camera windows: finish 11:40-11:53, Fremont 10:24-10:30", () => {
  const [a, b] = m.windowMs(26.2);
  near(a, "11:40", "finish window start"); near(b, "11:53", "finish window end");
  const [c, d] = m.windowMs(18.86);
  near(c, "10:24", "Fremont window start"); near(d, "10:30", "Fremont window end");
});
