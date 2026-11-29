# Marathon tracker

A static page for friends and family following a runner on race morning. It shows one public
course camera at a time (live video where available, otherwise a refreshing still), with each
camera's expected time window from the runner's pacing plan. Built for the 2026 Seattle Marathon.

## Run locally

```sh
npm run serve     # python3 -m http.server on http://127.0.0.1:8000 (setup form; cameras at /watch.html)
npm test          # node --test: pacing model, camera selection, data-file validation
npm run smoke     # headless Chrome, all external hosts blocked: checks the pages render
python3 scripts/check_cameras.py   # checks shown cameras' URLs, 1 request/s (hits real servers)
```

The page fetches its data files, so open it over HTTP, not `file://`.

## Setting it up for a runner

Open the home page (`index.html`, also linked as "Change runner" on the camera page), fill in the runner's name,
expected finish time, start wave and (optionally) their official live-tracker ID, and press the
button. It opens the camera page (`watch.html?name=…&goal=…`); share that page's address. The page assumes an even pace at the goal time from the wave start, and shows
camera windows from a 2%-faster to a 4%-slower scenario, ±3 min (see `data/race.json`).

## URL options

| Param | Effect |
| --- | --- |
| `name=Keith` | Runner's name, for display |
| `goal=4:35` | Expected finish time (H:MM); enables time windows and auto-advance |
| `wave=7:10` | Start wave, one of `waves` in `data/race.json` |
| `sel=9406136` | Runner's ID on the official live tracker; shows the tracker panel |
| `tracker=0` | Hide the tracker panel |
| `all=1` | Also show cameras marked `show=no` |
| `test=07:05` | Simulated clock from that race-day time (`speed=60` by default) |
| `now=10:27` | Frozen clock at that race-day time |
| `#<camera id>` | Open on that camera, e.g. `#CMR-0392` (turns auto-advance off) |

## Files

| File | What it is |
| --- | --- |
| `index.html` / `watch.html` / `about.html` | The setup form (home page) / the camera page it opens / about |
| `data/race.json` | Race facts: date, timezone, waves, tracker URLs, window scenarios |
| `data/cameras.csv` | Course cameras: mile, `show`, `rating`/`review`, feed URLs. Course facts only. |
| `data/course.csv` | Official mile-marker coordinates from the course KML |
| `model.js` | Pacing model (1 s steps → ETA and window per mile); `runnerFromParams` builds a runner |
| `core.js` | Pure logic: CSV, validation, time formatting, the clock, auto-advance slots |
| `feed.js` | Camera player component (hls.js / native HLS / still, with watchdog and retry) |
| `app.js` | Page glue: loads data, stepper, auto-advance, countdowns, tracker panel |
| `test/fixtures/keith-detailed.json` | Keith's detailed walk/pacer plan; exercises the model's walk logic |
| `scripts/smoke.py`, `scripts/check_cameras.py` | Offline page checks / paced camera URL checks |
| `PLAN.md` | Decisions and open questions from planning |

## Editing cameras

Edit `data/cameras.csv` in any spreadsheet or text editor, then run `npm test`. The data test
fails on bad rows; the page itself skips bad rows with a console warning rather than breaking.

- `mile`: position on the course; the page sorts by it.
- `show`: `yes` or `no`. Hide rather than delete, and say why in `show_reason`.
- `rating`: `great`, `ok`, `poor`, `unclear`, or blank. `review`: free-text notes.
- `still_url`: a direct image URL (`.jpg`), refreshed every 60 s (SDOT) or 120 s (WSDOT).
- `hls_url`: an `.m3u8` playlist; leave blank for still-only cameras.
- `stream_checked`: `yes` / `no` / `n/a`. `no` skips the stream and shows the still.

## Going easy on the camera servers

- One camera at a time; switching cameras tears down the old stream.
- Hidden tab: stream downloads stop and stills stop refreshing; both resume when visible.
- Failed streams retry after 1, 2, 4, then every 5 min, showing the still meanwhile.
- Stills refresh no faster than the cameras update (60 s city, 120 s state).
- `scripts/check_cameras.py` paces itself at 1 request/s; the smoke test and CI never touch them.

## Deploying

GitHub Pages serves `main` as-is (`.nojekyll`). Pages caches files for 10 minutes, so a push
can take that long to reach viewers.

## Live video notes

- hls.js is preferred everywhere it works. Newer Chrome claims native HLS support but fails when
  you return to a camera (`ERR_CONTENT_DECODING_FAILED` on a 206 playlist response).
- A stream that doesn't start within 12 s of visible time falls back to the still and retries
  every 60 s. The badge shows the real state: LIVE / Reconnecting / Paused / Still.
- hls.js is vendored at `vendor/hls-1.7.4.min.js` (no CDN dependency on race day).
- SDOT's streams send `Access-Control-Allow-Origin: *` (checked 2026-11-28), so they play from
  GitHub Pages.
