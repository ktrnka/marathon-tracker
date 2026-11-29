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
  // Each camera "holds" from the midpoint between its plan ETA and the previous camera's,
  // to the midpoint with the next camera's. So the runner is expected at the camera in the
  // middle of its hold. Returns { index, holdStartMs, holdEndMs } (first/last open-ended).
  function holds(cams, model, offsetMin = 0) {
    const eta = cams.map(c => model.etaMs(c.mile, "plan", offsetMin));
    return cams.map((c, i) => ({
      index: i,
      etaMs: eta[i],
      holdStartMs: i === 0 ? -Infinity : (eta[i - 1] + eta[i]) / 2,
      holdEndMs: i === cams.length - 1 ? Infinity : (eta[i] + eta[i + 1]) / 2,
    }));
  }
  function cameraAt(cams, model, nowMs, offsetMin = 0) {
    const h = holds(cams, model, offsetMin);
    return h.find(x => nowMs >= x.holdStartMs && nowMs < x.holdEndMs) ?? h[h.length - 1];
  }

  const api = { parseCSV, RATINGS, isImageUrl, cameraProblems, loadCameras,
                fmt, fmtRange, rangeText, makeClock, holds, cameraAt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Core = api;
})(typeof window !== "undefined" ? window : globalThis);
