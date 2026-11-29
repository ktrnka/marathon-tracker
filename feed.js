// Camera feed component: plays a camera's HLS stream (hls.js, or native HLS as fallback),
// or a refreshing still image. Owns all of its timers; destroy() stops everything.
//
//   const feed = createFeed(containerEl, cam, { onState: s => ... });
//   feed.destroy();
//
// States: "connecting" | "live" | "buffering" | "paused" | "still" | "still-retrying" | "no-image"
(function (root) {
  "use strict";

  const DEFAULTS = {
    stillRefreshSec: { SDOT: 60, WSDOT: 120 },   // WSDOT updates ~every 4 min
    streamTimeoutMs: 12000,                      // visible time before giving up on a stream start
    streamRetrySec: 60,                          // after a failure, retry the stream this often
    frozenBufferingMs: 4000,                     // frozen frame this long → show "Reconnecting"
    frozenJumpMs: 8000,                          // frozen this long → jump to live edge
  };

  const BADGE = {
    connecting: "Connecting to live video…",
    live: "● LIVE",
    buffering: "Reconnecting…",
    paused: "Paused, resuming…",
  };

  const bust = u => u + (u.includes("?") ? "&" : "?") + "t=" + Date.now();

  function createFeed(container, cam, opts = {}) {
    const o = { ...DEFAULTS, ...opts };
    const onState = o.onState || (() => {});
    const log = (...a) => console.info(`[${cam.id}]`, ...a);
    let destroyed = false;
    let stopCurrent = () => {};          // tears down whichever mode is showing
    let retryTimer = null;
    let state = null;

    const wantStream = !!cam.hls_url && cam.stream_checked !== "no";
    const hasStill = Core.isImageUrl(cam.still_url);

    function setState(s, badgeEl, text) {
      if (badgeEl) {
        badgeEl.textContent = text ?? BADGE[s] ?? s;
        badgeEl.classList.toggle("live", s === "live");
      }
      if (s !== state) { state = s; console.debug(`[${cam.id}] state: ${s}`); onState(s); }
    }

    function clear() { stopCurrent(); stopCurrent = () => {}; container.innerHTML = ""; }

    // ---- Still image mode ----
    function showStill(reason) {
      clear();
      if (!hasStill) {
        container.innerHTML = `<div class="msg"><div>No embeddable image for this camera.<br>
          <a href="${cam.still_url}" target="_blank" rel="noopener">Open the camera page</a></div></div>`;
        setState("no-image");
        return;
      }
      const img = document.createElement("img");
      img.alt = cam.name;
      const badge = document.createElement("div");
      badge.className = "badge";
      const s = reason ? "still-retrying" : "still";
      img.onload = () => {
        const t = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
        setState(s, badge, `Still${reason ? " (" + reason + ")" : ""} · fetched ${t}`);
      };
      img.onerror = () => setState(s, badge, "Still image failed to load");
      container.append(img, badge);
      const load = () => { img.src = bust(cam.still_url); };
      load();
      const timer = setInterval(load, (o.stillRefreshSec[cam.owner] ?? 60) * 1000);
      stopCurrent = () => clearInterval(timer);
    }

    // ---- Live stream mode ----
    function showStream() {
      clear();
      const video = document.createElement("video");
      // No controls: silent live views; the watchdog keeps them playing.
      Object.assign(video, { muted: true, autoplay: true, playsInline: true, controls: false });
      video.setAttribute("playsinline", "");
      if (hasStill) video.poster = bust(cam.still_url);
      const badge = document.createElement("div");
      badge.className = "badge";
      container.append(video, badge);

      let hls = null, ended = false, started = false, waitedMs = 0, watchdog = null;
      const set = s => setState(s, badge);
      set("connecting");

      const stop = () => {
        ended = true;
        clearInterval(watchdog);
        document.removeEventListener("visibilitychange", onVisible);
        if (hls) { hls.destroy(); hls = null; }
        video.removeAttribute("src"); video.load();
      };
      stopCurrent = stop;

      const fail = (why, retry = true) => {
        if (ended || destroyed) return;
        console.warn(`[${cam.id}] stream failed: ${why}`);
        showStill("live video unavailable" + (retry ? ", retrying" : ""));   // calls stop() via clear()
        if (retry) retryTimer = setTimeout(() => { retryTimer = null; if (!destroyed) showStream(); },
                                           o.streamRetrySec * 1000);
      };

      video.addEventListener("playing", () => { started = true; set("live"); });
      video.addEventListener("waiting", () => set(started ? "buffering" : "connecting"));
      video.addEventListener("stalled", () => { if (started) set("buffering"); });
      video.addEventListener("pause", () => { if (!ended) set("paused"); });
      const onVisible = () => { if (!document.hidden && !ended) video.play().catch(() => {}); };
      document.addEventListener("visibilitychange", onVisible);

      // Prefer hls.js wherever MSE exists (incl. newer Chrome, which also reports native HLS
      // support but fails on revisits with ERR_CONTENT_DECODING_FAILED on a 206 playlist response).
      // Native playback is the fallback for browsers without MSE, e.g. older iOS Safari.
      if (root.Hls && Hls.isSupported()) {
        log("playing via hls.js");
        hls = new Hls({ lowLatencyMode: false });
        hls.on(Hls.Events.ERROR, (_, d) => {
          if (d.fatal) fail(`${d.type}/${d.details}`);
          else console.debug(`[${cam.id}] hls non-fatal: ${d.details}`);
        });
        hls.loadSource(cam.hls_url);
        hls.attachMedia(video);
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        log("playing via native HLS");
        video.src = cam.hls_url;
        video.addEventListener("error", () => fail("native video error"));
      } else {
        fail("no HLS support", false);
        return;
      }
      video.play().catch(() => {});                     // autoplay may need a tap on some devices

      // Watchdog: start-up timeout counted only while visible (browsers delay playback and
      // throttle timers in background tabs); resume if paused; jump to live edge if frozen.
      let lastT = -1, frozenSince = Date.now();
      watchdog = setInterval(() => {
        if (ended || document.hidden) return;
        if (!started) {
          waitedMs += 2000;
          if (waitedMs >= o.streamTimeoutMs) fail(`timeout (visible for ${waitedMs / 1000} s)`);
          return;
        }
        if (video.paused) { log("resuming paused video"); video.play().catch(() => {}); }
        if (video.currentTime !== lastT) {
          lastT = video.currentTime; frozenSince = Date.now();
          if (!video.paused) set("live");
          return;
        }
        const frozen = Date.now() - frozenSince;
        if (frozen > o.frozenBufferingMs) set("buffering");   // frozen frame, even without an event
        if (frozen > o.frozenJumpMs && hls && hls.liveSyncPosition) {
          log("frozen; jumping to live edge");
          video.currentTime = hls.liveSyncPosition; frozenSince = Date.now();
        }
      }, 2000);
    }

    if (wantStream) showStream(); else showStill();

    return {
      get state() { return state; },
      destroy() {
        destroyed = true;
        if (retryTimer) clearTimeout(retryTimer);
        clear();
      },
    };
  }

  root.createFeed = createFeed;
})(window);
