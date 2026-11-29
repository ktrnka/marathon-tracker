// Page glue: loads data, owns the stepper UI, auto-advance, countdowns and the tracker panel.
// Pure logic lives in core.js (tested); the player lives in feed.js; the pacing model in model.js.
//
// URL params (the setup form in index.html builds the runner ones):
//   ?name=Keith      runner's name, for display
//   &goal=4:35       expected finish time, H:MM; the page assumes even pace from the wave start
//   &wave=7:10       start wave (one of race.json "waves"; default race.json "default_wave")
//   &sel=9406136     the runner's ID on the official live tracker (shows the tracker panel)
//   ?all=1           include show=no cameras
//   ?test=07:05      simulated clock starting at a race-day time (test=1 → 07:05) &speed=60
//   ?now=<time>      frozen clock at a race-day time, e.g. now=10:27 or now=2026-11-29T10:27
//   ?tracker=0       hide the official tracker panel
//   #<camera id>     open on that camera (turns auto-advance off)
(function () {
  "use strict";

  const params = new URLSearchParams(location.search);
  const CAMERAS_URL = "data/cameras.csv";
  const RACE_URL = "data/race.json";
  const SHOW_HIDDEN = params.has("all");

  const $ = id => document.getElementById(id);
  const feedEl = $("feed");
  const viewerTZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

  let cams = [], idx = 0, model = null, runner = null, race = null, sel = null, feed = null;
  let raceTZ = "America/Los_Angeles", raceLabel = "Seattle";
  let clock = Core.makeClock();
  // Follow is on at every page load (Keith: a link opened later shouldn't inherit an earlier
  // Prev/Next). Prev/Next turns it off for this visit; a #camera link opens with it off.
  let auto = true;

  const bust = u => u + (u.includes("?") ? "&" : "?") + "t=" + Date.now();
  const get = (url, as) => fetch(bust(url)).then(r => {
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r[as]();
  });
  const esc = t => String(t).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const name = () => esc((runner && runner.name) || "Runner");   // escaped: comes from the URL

  // ---- Clock ----
  function setupClock() {
    if (!runner) return;
    if (params.has("now")) {
      clock = Core.makeClock({ test: true, startMs: Core.raceTime(runner, params.get("now")), speed: 1 });
      clock.pause();
    } else if (params.has("test")) {
      const t = params.get("test");
      const start = Core.raceTime(runner, /^\d{1,2}:\d{2}$/.test(t) ? t : "07:05");
      clock = Core.makeClock({ test: true, startMs: start, speed: Number(params.get("speed")) || 60 });
    }
    if (!clock.test) return;
    $("testbar").hidden = false;
    $("testinfo").textContent = params.has("now") ? "(frozen by ?now=)" : `${clock.speed}× speed`;
    $("tPause").onclick = () => { clock.paused ? clock.resume() : clock.pause(); tick(); };
    $("tBack").onclick = () => { clock.step(-5 * 60000); tick(); };
    $("tFwd").onclick = () => { clock.step(5 * 60000); tick(); };
  }

  function clockText(now) {
    const raceT = Core.fmt(now, raceTZ);
    const local = Core.fmt(now, viewerTZ);
    return raceT === local ? `${raceT} ${raceLabel} time` : `${local} your time · ${raceT} ${raceLabel}`;
  }

  // ---- Rendering ----
  function render() {
    const cam = cams[idx];
    $("name").textContent = cam.name;
    $("mile").textContent = `mile ${cam.mile.toFixed(1)}`;
    $("meta").textContent = [
      model ? `expected ${Core.rangeText(...model.windowMs(cam.mile), viewerTZ, raceTZ, raceLabel)}` : "",
      `tier ${cam.tier}`, cam.note,
    ].filter(Boolean).join(" · ");
    $("count").textContent = `${idx + 1} / ${cams.length}`;
    $("prev").disabled = idx === 0;
    $("next").disabled = idx === cams.length - 1;
    updateHash();
    if (feed) feed.destroy();
    feed = createFeed(feedEl, cam);
    updateStatus();
  }

  // A #camera hash is a "stay on this camera" link, so only keep it while auto-advance is off.
  function updateHash() {
    history.replaceState(null, "", location.search + (auto || !cams[idx] ? "" : "#" + cams[idx].id));
  }

  // Text that changes with the clock: countdowns, the header clock, the neighbor labels.
  function updateStatus() {
    const now = clock.now();
    $("clock").textContent = clockText(now);
    if (clock.test) $("testclock").textContent = clockText(now) + (clock.paused ? " (paused)" : "");
    $("tPause").textContent = clock.paused ? "Resume" : "Pause";

    const cam = cams[idx];
    const eta = c => model ? model.etaMs(c.mile) : null;
    const when = c => {
      const e = eta(c);
      if (e == null) return "";
      const [a, b] = model.windowMs(c.mile);
      if (now < a) return `in ${Core.fmtDuration(a - now)}`;
      if (now <= b) return "now";
      return `${Core.fmtDuration(now - e)} ago`;
    };

    let status = "";
    if (model) {
      const w = when(cam);
      if (w === "now") status = `<b>${name()} expected here now</b>`;
      else if (w.startsWith("in")) status = `${name()} expected here <b>${w}</b>`;
      else status = `${name()} probably passed here ${w}`;
      if (now < model.startMs) status = `Race starts in ${Core.fmtDuration(model.startMs - now)} · ` + status;
    }
    $("status").innerHTML = status;

    const prev = cams[idx - 1], next = cams[idx + 1];
    $("prevName").textContent = prev ? `${prev.name} (mi ${prev.mile.toFixed(1)})` : "—";
    $("nextName").textContent = next
      ? `${next.name} (mi ${next.mile.toFixed(1)})${model && when(next).startsWith("in") ? " · " + when(next) : ""}`
      : "—";
  }

  // ---- Auto-advance ----
  function followEstimate() {
    if (!auto || !model) return;
    const p = Core.pickCamera(cams, model, clock.now());
    if (p.index !== idx) { idx = p.index; render(); }
  }

  function setAuto(on) {
    auto = on;
    $("auto").checked = on;
    if (on) followEstimate();             // re-renders only if the camera changes
    updateHash();
  }

  function tick() {
    if (!cams.length) return;
    followEstimate();
    updateStatus();
  }

  // ---- Navigation ----
  function go(delta) {
    const n = Math.max(0, Math.min(cams.length - 1, idx + delta));
    if (auto) setAuto(false);            // manual navigation lets the viewer linger
    if (n !== idx) { idx = n; render(); }
  }
  $("prev").onclick = () => go(-1);
  $("next").onclick = () => go(1);
  $("auto").onchange = e => setAuto(e.target.checked);
  document.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    if (e.key === "ArrowLeft") go(-1);
    if (e.key === "ArrowRight") go(1);
  });
  let touchX = null;
  feedEl.addEventListener("touchstart", e => { touchX = e.touches[0].clientX; }, { passive: true });
  feedEl.addEventListener("touchend", e => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX; touchX = null;
    if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
  });

  // ---- Tracker panel ----
  function setupTracker() {
    if (params.get("tracker") === "0" || !race || !sel) return;
    const url = race.tracker_runner_url.replace("{sel}", encodeURIComponent(sel));
    $("trackerPanel").hidden = false;
    $("trackerFrame").src = url;
    $("trackerLink").href = url;
  }

  // Title, setup link, and any problems with the URL params.
  function setupHeader(problems) {
    const who = runner ? runner.name : (params.get("name") || "").trim();
    const raceName = race ? race.name : "the race";
    $("title").textContent = `${who || "Course cameras"}${who ? " at the " : " · "}${raceName}`;
    document.title = `${who ? who + " at the " : ""}${raceName}: course cameras`;
    $("setup").href = "./" + location.search;
    $("setup").textContent = runner ? "Change runner" : "Set up for a runner";
    $("autoLabel").textContent = `Follow ${runner ? runner.name : "the runner"}`;
    const notes = [...problems];
    if (!runner) notes.push("No goal time set, so cameras won't auto-advance. Use “Set up for a runner”.");
    $("notice").hidden = !notes.length;
    $("notice").textContent = notes.join(" ");
  }

  // ---- Boot ----
  // Cameras are required; race facts and the runner are optional (cameras work without times).
  Promise.allSettled([get(CAMERAS_URL, "text"), get(RACE_URL, "json")]).then(([c, r]) => {
    let problems = [];
    if (r.status === "fulfilled") {
      race = r.value;
      raceTZ = race.timezone || raceTZ;
      raceLabel = race.timezone_label || raceLabel;
      const p = Object.fromEntries(["name", "goal", "wave", "sel"].map(k => [k, params.get(k) || ""]));
      const res = PaceModel.runnerFromParams(p, race);
      problems = res.problems; sel = res.sel;
      try { if (res.runner) { runner = res.runner; model = PaceModel.build(runner); } }
      catch (e) { runner = null; model = null; console.error("couldn't build pacing model:", e); }
    } else console.error(`couldn't load ${RACE_URL}: ${r.reason}`);
    setupHeader(problems);
    setupClock();
    setupTracker();

    if (c.status === "rejected") {
      feedEl.innerHTML = `<div class="msg">Couldn't load camera data (${c.reason}).
        If running locally, serve this folder over HTTP, e.g. python3 -m http.server</div>`;
      return;
    }
    cams = Core.loadCameras(c.value, { showHidden: SHOW_HIDDEN, warn: m => console.warn(m) });
    if (!cams.length) { feedEl.innerHTML = `<div class="msg">No cameras to show.</div>`; return; }

    const fromHash = cams.findIndex(x => x.id === location.hash.slice(1));
    if (fromHash >= 0) { idx = fromHash; auto = false; }
    $("auto").checked = auto;
    $("auto").disabled = !model;
    if (auto && model) idx = Core.pickCamera(cams, model, clock.now()).index;
    render();
    setInterval(tick, clock.test && clock.speed > 1 ? 250 : 1000);
  });
})();
