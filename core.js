// Pure logic shared by the page and the Node tests: CSV, camera loading, time formatting,
// the clock, and camera selection. No DOM access here.
// Browser: window.Core. Node: require("./core.js").
(function (root) {
  "use strict";

  // ---- CSV (RFC 4180-ish: quoted fields, "" escapes, CRLF) ----
  function parseCSV(text) {
    const rows = []; let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.some(f => f !== "")) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field); if (row.some(f => f !== "")) rows.push(row);
    if (!rows.length) return [];
    const [header, ...body] = rows;
    return body.map(r => Object.fromEntries(header.map((h, j) => [h.trim(), (r[j] ?? "").trim()])));
  }

  // ---- Cameras ----
  const RATINGS = ["", "great", "ok", "poor", "unclear"];
  const isImageUrl = u => /\.(jpe?g|png|gif|webp)(\?|$)/i.test(u || "");

  // Problems with one camera row, as strings; empty = valid.
  function cameraProblems(c) {
    const p = [];
    if (!c.id) p.push("missing id");
    if (!c.name) p.push("missing name");
    if (!Number.isFinite(c.mile) || c.mile < 0 || c.mile > 26.5) p.push(`bad mile "${c.mile}"`);
    if (!["yes", "no"].includes(c.show)) p.push(`show must be yes/no, got "${c.show}"`);
    if (!RATINGS.includes(c.rating ?? "")) p.push(`unknown rating "${c.rating}"`);
    if (c.show === "yes" && !c.hls_url && !isImageUrl(c.still_url)) p.push("shown but has no HLS or image URL");
    return p;
  }

  // Parse + validate + filter + sort. Bad rows are skipped and reported, never fatal.
  function loadCameras(text, { showHidden = false, warn = () => {} } = {}) {
    const seen = new Set(), out = [];
    for (const raw of parseCSV(text)) {
      const c = { ...raw, mile: parseFloat(raw.mile), lat: parseFloat(raw.lat), lon: parseFloat(raw.lon) };
      const problems = cameraProblems(c);
      if (seen.has(c.id)) problems.push("duplicate id");
      if (problems.length) { warn(`cameras.csv: skipping ${c.id || "(no id)"}: ${problems.join("; ")}`); continue; }
      seen.add(c.id);
      if (showHidden || c.show !== "no") out.push(c);
    }
    return out.sort((a, b) => a.mile - b.mile);
  }

  // ---- Time formatting ----
  function fmt(ms, tz) {
    return new Date(ms).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" })
      .replace(" AM", " am").replace(" PM", " pm");
  }
  function fmtRange(a, b, tz) {
    const [x, y] = [fmt(a, tz), fmt(b, tz)];
    return x.slice(-2) === y.slice(-2) ? `${x.slice(0, -3)}–${y}` : `${x}–${y}`;  // drop repeated am/pm
  }
  // "10:24–10:30 am Seattle time" or "1:24–1:30 pm your time (10:24–10:30 am Seattle)"
  function rangeText(a, b, viewerTZ, raceTZ, raceLabel = "Seattle") {
    const local = fmtRange(a, b, viewerTZ);
    if (fmt(a, viewerTZ) === fmt(a, raceTZ)) return `${local} ${raceLabel} time`;
    return `${local} your time (${fmtRange(a, b, raceTZ)} ${raceLabel})`;
  }

  // ---- Clock: the ONE source of "now" for every time-based feature ----
  // Real mode: Date.now(). Test mode: starts at startMs, runs at `speed`x, can pause and step.
  function makeClock({ test = false, startMs = null, speed = 60, realNow = () => Date.now() } = {}) {
    if (!test) return { test: false, now: realNow, speed: 1 };
    let base = startMs ?? realNow(), anchor = realNow(), paused = false;
    const now = () => paused ? base : base + (realNow() - anchor) * speed;
    return {
      test: true, speed, now,
      get paused() { return paused; },
      pause() { if (!paused) { base = now(); paused = true; } },
      resume() { if (paused) { anchor = realNow(); paused = false; } },
      step(ms) { base = now() + ms; anchor = realNow(); },
      set(ms) { base = ms; anchor = realNow(); },
    };
  }

  // ---- Camera selection ----
  const isLive = c => !!c.hls_url && c.stream_checked !== "no";

  // Auto-advance slots (Keith: "cut over at the midpoint between the expected times at each").
  // Only live cameras get slots; stills stay reachable with Prev/Next. (If no camera is live,
  // all cameras get slots.) Slot i runs from the midpoint with the previous camera's plan ETA
  // to the midpoint with the next one's; the first and last slots are open-ended.
  function slots(cams, model, { offsetMin = 0 } = {}) {
    let idxs = cams.map((c, i) => i).filter(i => isLive(cams[i]));
    if (!idxs.length) idxs = cams.map((c, i) => i);
    const eta = idxs.map(i => model.etaMs(cams[i].mile, "plan", offsetMin));
    return idxs.map((index, k) => ({
      index, etaMs: eta[k],
      startMs: k === 0 ? -Infinity : (eta[k - 1] + eta[k]) / 2,
      endMs: k === idxs.length - 1 ? Infinity : (eta[k] + eta[k + 1]) / 2,
    }));
  }

  // Which camera auto-advance shows at nowMs: { index, etaMs, startMs, endMs }.
  function pickCamera(cams, model, nowMs, opts = {}) {
    const s = slots(cams, model, opts);
    return s.find(x => nowMs >= x.startMs && nowMs < x.endMs) ?? s[s.length - 1];
  }

  // "07:05" on race day in the runner's zone, using the offset in runner.start
  // (e.g. "2026-11-29T07:10:00-08:00"). Also accepts "2026-11-29T10:27".
  function raceTime(runner, s) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{1,2}:\d{2}(?::\d{2})?)$/.exec(s) || /^()(\d{1,2}:\d{2}(?::\d{2})?)$/.exec(s);
    if (!m) return NaN;
    const date = m[1] || runner.start.slice(0, 10);
    const offset = runner.start.slice(19) || "Z";
    const hms = m[2].split(":").map(x => x.padStart(2, "0"));
    while (hms.length < 3) hms.push("00");
    return Date.parse(`${date}T${hms.join(":")}${offset}`);
  }

  // Where the runner is relative to a camera at nowMs, from the model's window:
  //   { when: "before", inMs }  → expected to arrive in inMs (until the window opens)
  //   { when: "now" }           → inside the window
  //   { when: "after", agoMs }  → probably passed agoMs ago (since the plan ETA)
  function cameraTiming(model, mile, nowMs, offsetMin = 0) {
    const [a, b] = model.windowMs(mile, offsetMin);
    if (nowMs < a) return { when: "before", inMs: a - nowMs };
    if (nowMs <= b) return { when: "now" };
    return { when: "after", agoMs: nowMs - model.etaMs(mile, "plan", offsetMin) };
  }

  // 0 → "now", 90 s → "2 min", 65 min → "1 h 05 min"
  function fmtDuration(ms) {
    const min = Math.round(Math.abs(ms) / 60000);
    if (min < 1) return "<1 min";
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
  }

  const api = { parseCSV, RATINGS, isImageUrl, cameraProblems, loadCameras,
                fmt, fmtRange, rangeText, makeClock, isLive, slots, pickCamera, cameraTiming,
                raceTime, fmtDuration };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Core = api;
})(typeof window !== "undefined" ? window : globalThis);
