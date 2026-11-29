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
    streamRetrySec: [60, 120, 240, 300],         // after failures, retry after these delays (last repeats)
    frozenBufferingMs: 4000,                     // frozen frame this long → show "Reconnecting"
    frozenJumpMs: 8000,                          // frozen this long → jump to live edge
    resumeInPlaceMs: 10000,                      // hidden longer than this → restart the stream on return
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
    let retryTimer = null, failures = 0;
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
      const refreshMs = (o.stillRefreshSec[cam.owner] ?? 60) * 1000;
      let lastLoad = Date.now();
      load();
      // Don't refresh while the tab is hidden; catch up as soon as it's visible again.
      const timer = setInterval(() => {
        if (document.hidden) return;
        if (Date.now() - lastLoad >= refreshMs) { lastLoad = Date.now(); load(); }
      }, 5000);
      const onVis = () => { if (!document.hidden && Date.now() - lastLoad >= refreshMs) { lastLoad = Date.now(); load(); } };
      document.addEventListener("visibilitychange", onVis);
      stopCurrent = () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVis); };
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
      let lastT = -1, frozenSince = Date.now();   // watchdog state (reset when the tab returns)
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
        if (!retry) return;
        const delays = o.streamRetrySec;
        const sec = delays[Math.min(failures, delays.length - 1)];
        failures++;
        log(`retrying stream in ${sec} s`);
        retryTimer = setTimeout(() => { retryTimer = null; if (!destroyed) showStream(); }, sec * 1000);
      };

      video.addEventListener("playing", () => { started = true; failures = 0; set("live"); });
      video.addEventListener("waiting", () => set(started ? "buffering" : "connecting"));
      video.addEventListener("stalled", () => { if (started) set("buffering"); });
      video.addEventListener("pause", () => { if (!ended) set("paused"); });
      // Hidden tab: stop downloading video. Back after a short absence: resume in place. Back
      // after a longer one: start a fresh player, because resuming would request chunks the
      // server has already dropped (the old buffer plays out, then loads fail → still image).
      let hiddenAt = null;
      const onVisible = () => {
        if (ended) return;
        if (document.hidden) {
          hiddenAt = Date.now();
          if (hls) hls.stopLoad(); else video.pause();
          log("tab hidden; stopped loading");
          return;
        }
        const away = hiddenAt ? Date.now() - hiddenAt : 0;
        hiddenAt = null;
        if (away > o.resumeInPlaceMs) {
          log(`tab visible after ${Math.round(away / 1000)} s; restarting stream at live edge`);
          showStream();                                   // clear() stops this player first
          return;
        }
        if (hls) hls.startLoad(-1);
        lastT = -1; frozenSince = Date.now();
        video.play().catch(() => {});
        log("tab visible; resumed in place");
      };
      document.addEventListener("visibilitychange", onVisible);

      // Prefer hls.js wherever MSE exists (incl. newer Chrome, which also reports native HLS
      // support but fails on revisits with ERR_CONTENT_DECODING_FAILED on a 206 playlist response).
      // Native playback is the fallback for browsers without MSE, e.g. older iOS Safari.
      if (root.Hls && Hls.isSupported()) {
        log("playing via hls.js");
        // backBufferLength 0: don't keep already-shown video in memory. (Forward buffer stays at
        // the default: a live stream can't fetch past the live edge anyway, and a small cap
        // just makes stalls more likely.)
        hls = new Hls({ lowLatencyMode: false, backBufferLength: 0 });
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
