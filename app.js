// Page glue: loads data, owns the stepper UI, and swaps camera feeds.
// Pure logic lives in core.js (tested); the player lives in feed.js; the pacing model in model.js.
(function () {
  "use strict";

  // ---- Config (URL params) ----
  const params = new URLSearchParams(location.search);
  const CAMERAS_URL = "data/cameras.csv";
  const RUNNER_URL = `runners/${(params.get("runner") || "keith").replace(/[^a-z0-9_-]/gi, "")}.json`;
  const SHOW_HIDDEN = params.has("all");                 // ?all=1 also shows show=no cameras

  const $ = id => document.getElementById(id);
  const feedEl = $("feed");
  const viewerTZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

  let cams = [], idx = 0, model = null, raceTZ = "America/Los_Angeles", feed = null;

  const bust = u => u + (u.includes("?") ? "&" : "?") + "t=" + Date.now();
  const get = (url, as) => fetch(bust(url)).then(r => {
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r[as]();
  });

  function windowText(cam) {
    if (!model) return "";
    const [a, b] = model.windowMs(cam.mile);
    return `${model.runner.name} expected ${Core.rangeText(a, b, viewerTZ, raceTZ)} · `;
  }

  function render() {
    const cam = cams[idx];
    $("name").textContent = cam.name;
    $("mile").textContent = `mile ${cam.mile.toFixed(1)}`;
    $("meta").textContent = `${windowText(cam)}tier ${cam.tier} · ${cam.note}`;
    $("count").textContent = `${idx + 1} / ${cams.length}`;
    const prev = cams[idx - 1], next = cams[idx + 1];
    $("prevName").textContent = prev ? `${prev.name} (mi ${prev.mile.toFixed(1)})` : "—";
    $("nextName").textContent = next ? `${next.name} (mi ${next.mile.toFixed(1)})` : "—";
    $("prev").disabled = !prev;
    $("next").disabled = !next;
    history.replaceState(null, "", location.search + "#" + cam.id);
    if (feed) feed.destroy();
    feed = createFeed(feedEl, cam);
  }

  function go(delta) {
    const n = Math.max(0, Math.min(cams.length - 1, idx + delta));
    if (n !== idx) { idx = n; render(); }
  }

  $("prev").onclick = () => go(-1);
  $("next").onclick = () => go(1);
  document.addEventListener("keydown", e => {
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

  // Cameras are required; the runner file is optional (cameras still work without time windows).
  Promise.allSettled([get(CAMERAS_URL, "text"), get(RUNNER_URL, "json")]).then(([c, r]) => {
    if (r.status === "fulfilled") {
      try { model = PaceModel.build(r.value); raceTZ = r.value.timezone || raceTZ; }
      catch (e) { console.error(`runner file ${RUNNER_URL} is invalid:`, e); }
    } else console.error(`couldn't load runner file: ${r.reason}`);

    if (c.status === "rejected") {
      feedEl.innerHTML = `<div class="msg">Couldn't load camera data (${c.reason}).
        If running locally, serve this folder over HTTP, e.g. python3 -m http.server</div>`;
      return;
    }
    cams = Core.loadCameras(c.value, { showHidden: SHOW_HIDDEN, warn: m => console.warn(m) });
    if (!cams.length) { feedEl.innerHTML = `<div class="msg">No cameras to show.</div>`; return; }
    const fromHash = cams.findIndex(x => x.id === location.hash.slice(1));
    idx = fromHash >= 0 ? fromHash : 0;
    render();
  });
})();
