// Pacing model: turns a runner config (runners/*.json) into a timeline of distance vs time.
// Works in the browser (window.PaceModel) and in Node (require("./model.js")).
(function (root) {
  "use strict";

  // "9:15" -> 9.25 min/mi; "4:35:00" -> 275 min
  function parseMinutes(s) {
    const p = String(s).split(":").map(Number);
    if (p.length === 2) return p[0] + p[1] / 60;
    if (p.length === 3) return p[0] * 60 + p[1] + p[2] / 60;
    throw new Error("bad time: " + s);
  }

  // Simulate one scenario in 1-second steps.
  // Returns { startMs, points: [{t: sec, d: miles, walking}], walks: [{t0,t1,d0,d1}] } sampled per second.
  function simulate(runner, scenarioName) {
    const sc = (runner.scenarios && runner.scenarios[scenarioName]) || {};
    const startMs = Date.parse(runner.start);
    const pacerStartOffset = (Date.parse(runner.pacer.start) - startMs) / 1000; // sec; + = pacer starts later
    const pacerPace = parseMinutes(runner.pacer.finish) / runner.distance_mi;   // min/mi
    const walkPace = parseMinutes(runner.walk.pace);
    const walkEvery = runner.walk.every_min * 60;
    const total = runner.distance_mi;

    function runPace(tSec, d) {
      if (sc.after_mile != null && d >= sc.after_mile) return parseMinutes(sc.run_pace);
      for (const seg of runner.run_pace) {
        if (seg.until_min == null || tSec < seg.until_min * 60) return parseMinutes(seg.pace);
      }
      return parseMinutes(runner.run_pace[runner.run_pace.length - 1].pace);
    }

    let t = 0, d = 0, walking = false, walkStart = null;
    const dist = [0];       // dist[t] = miles at second t
    const walks = [];
    while (d < total) {
      const pacerD = Math.max(0, (t - pacerStartOffset) / 60 / pacerPace);
      if (!walking && t > 0 && t % walkEvery === 0 && d > pacerD) {
        walking = true; walkStart = { t0: t, d0: d };
      } else if (walking && pacerD >= d) {
        walking = false; walks.push({ ...walkStart, t1: t, d1: d });
      }
      const pace = walking ? walkPace : runPace(t, d);
      d = Math.min(total, d + 1 / 60 / pace);
      t += 1;
      dist.push(d);
    }
    if (walking) walks.push({ ...walkStart, t1: t, d1: d });
    return { startMs, dist, walks, finishSec: t };
  }

  // Seconds after start when the runner first reaches mile m.
  function secAtMile(sim, m) {
    const a = sim.dist;
    if (m <= 0) return 0;
    if (m >= a[a.length - 1]) return a.length - 1;
    let lo = 0, hi = a.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid] >= m) hi = mid; else lo = mid + 1; }
    return lo;
  }

  // Miles at a given second after start.
  function mileAtSec(sim, s) {
    const a = sim.dist;
    if (s <= 0) return 0;
    return a[Math.min(a.length - 1, Math.floor(s))];
  }

  // Build every scenario; window per mile = earliest - pad .. latest + pad.
  // offsetMin shifts all estimates (manual correction; + = runner is behind the model).
  function build(runner) {
    const sims = {};
    for (const name of Object.keys(runner.scenarios || { plan: {} })) sims[name] = simulate(runner, name);
    const startMs = Date.parse(runner.start);
    const pad = (runner.window_pad_min ?? 3) * 60000;
    return {
      runner, sims, startMs,
      etaMs(mile, scenario = "plan", offsetMin = 0) {
        return startMs + secAtMile(sims[scenario], mile) * 1000 + offsetMin * 60000;
      },
      windowMs(mile, offsetMin = 0) {
        const etas = Object.keys(sims).map(n => this.etaMs(mile, n, offsetMin));
        return [Math.min(...etas) - pad, Math.max(...etas) + pad];
      },
      // Estimated mile at a clock time (plan scenario).
      mileAt(nowMs, scenario = "plan", offsetMin = 0) {
        return mileAtSec(sims[scenario], (nowMs - startMs - offsetMin * 60000) / 1000);
      },
    };
  }

  const api = { parseMinutes, simulate, secAtMile, mileAtSec, build };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PaceModel = api;
})(typeof window !== "undefined" ? window : globalThis);
