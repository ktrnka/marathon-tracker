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
    const scale = sc.pace_scale ?? 1;                                           // e.g. 1.04 = 4% slower
    const startMs = Date.parse(runner.start);
    // Walk breaks are optional: { pace, every_min } + a pacer whose catching up ends the walk.
    const walkRule = runner.walk && runner.pacer ? runner.walk : null;
    const pacerStartOffset = walkRule ? (Date.parse(runner.pacer.start) - startMs) / 1000 : 0;
    const pacerPace = walkRule ? parseMinutes(runner.pacer.finish) / runner.distance_mi : 0;
    const walkPace = walkRule ? parseMinutes(walkRule.pace) : 0;
    const walkEvery = walkRule ? walkRule.every_min * 60 : 0;
    const total = runner.distance_mi;

    function runPace(tSec, d) {
      if (sc.after_mile != null && d >= sc.after_mile) return parseMinutes(sc.run_pace);
      const paceOf = seg => (seg.pace_min ?? parseMinutes(seg.pace)) * scale;
      for (const seg of runner.run_pace) {
        if (seg.until_min == null || tSec < seg.until_min * 60) return paceOf(seg);
      }
      return paceOf(runner.run_pace[runner.run_pace.length - 1]);
    }

    let t = 0, d = 0, walking = false, walkStart = null;
    const dist = [0];       // dist[t] = miles at second t
    const walks = [];
    while (d < total) {
      if (walkRule) {
        const pacerD = Math.max(0, (t - pacerStartOffset) / 60 / pacerPace);
        if (!walking && t > 0 && t % walkEvery === 0 && d > pacerD) {
          walking = true; walkStart = { t0: t, d0: d };
        } else if (walking && pacerD >= d) {
          walking = false; walks.push({ ...walkStart, t1: t, d1: d });
        }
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
      windowMs(mile, offsetMin = 0, padMin = null) {
        const p = padMin == null ? pad : padMin * 60000;
        const etas = Object.keys(sims).map(n => this.etaMs(mile, n, offsetMin));
        return [Math.min(...etas) - p, Math.max(...etas) + p];
      },
      // Estimated mile at a clock time (plan scenario).
      mileAt(nowMs, scenario = "plan", offsetMin = 0) {
        return mileAtSec(sims[scenario], (nowMs - startMs - offsetMin * 60000) / 1000);
      },
    };
  }

  // "4:35" or "4:35:00" → minutes (a finish time is H:MM, unlike a M:SS pace). NaN if invalid.
  function parseGoal(g) {
    if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(g || "")) return NaN;
    const [h, m, s = 0] = g.split(":").map(Number);
    return m < 60 && s < 60 ? h * 60 + m + s / 60 : NaN;
  }

  // First wave rule whose max_goal the goal fits under (null max_goal = catch-all).
  function waveForGoal(goalMin, race) {
    for (const r of race.wave_rules || []) {
      if (r.max_goal == null || goalMin <= parseGoal(r.max_goal)) return r.wave;
    }
    return race.default_wave;
  }

  // Runner from URL params + race facts: even pace at the goal time from the chosen wave.
  //   params: { name, goal: "4:35" (H:MM or H:MM:SS), wave: "7:10", sel: "9406136" }
  // Returns { runner, problems }; runner is null if the goal time is missing or invalid.
  function runnerFromParams(p, race) {
    const problems = [];
    const name = (p.name || "").trim().slice(0, 40) || "Runner";
    const sel = /^\d+$/.test(p.sel || "") ? p.sel : null;
    if (p.sel && !sel) problems.push(`tracker ID should be a number, got "${p.sel}"`);
    const goalMin = parseGoal(p.goal);
    const ok = goalMin >= 120 && goalMin <= 600;
    if (p.goal && !ok) problems.push(`goal time should be H:MM between 2:00 and 10:00, got "${p.goal}"`);
    // No wave given → derive it from the goal time using the race's wave rules.
    let wave = race.waves.includes(p.wave) ? p.wave : (ok ? waveForGoal(goalMin, race) : race.default_wave);
    if (p.wave && p.wave !== wave) problems.push(`unknown wave "${p.wave}", using ${wave}`);
    const [h, m] = wave.split(":");
    const runner = !ok ? null : {
      name,
      start: `${race.date}T${h.padStart(2, "0")}:${m}:00${race.utc_offset}`,
      timezone: race.timezone,
      distance_mi: race.distance_mi,
      run_pace: [{ pace_min: goalMin / race.distance_mi }],   // even pace, min/mi
      scenarios: race.scenarios,
      window_pad_min: race.window_pad_min,
      goal: p.goal, wave,
    };
    return { runner, name, wave, sel, problems };
  }

  const api = { parseMinutes, parseGoal, waveForGoal, simulate, secAtMile, mileAtSec, build, runnerFromParams };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PaceModel = api;
})(typeof window !== "undefined" ? window : globalThis);
