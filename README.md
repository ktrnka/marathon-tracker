# Marathon tracker

A static page for friends and family following a runner on race morning. It shows one public
course camera at a time (live video where available, otherwise a refreshing still), with each
camera's expected time window from the runner's pacing plan. Built for the 2026 Seattle Marathon.

## Run locally

```sh
npm run serve     # python3 -m http.server on http://127.0.0.1:8000
npm test          # node --test: pacing model, camera selection, data-file validation
```

The page fetches its data files, so open it over HTTP, not `file://`.

## URL options

| Param | Effect |
| --- | --- |
| `?runner=<name>` | Load `runners/<name>.json` (default `keith`) |
| `?all=1` | Also show cameras marked `show=no` |
| `#<camera id>` | Open on that camera, e.g. `#CMR-0392` |

## Files

| File | What it is |
| --- | --- |
| `data/cameras.csv` | Course cameras: mile, `show`, `rating`/`review`, feed URLs. Course facts only, no runner times. |
| `data/course.csv` | Official mile-marker coordinates from the course KML |
| `runners/<name>.json` | One runner's plan: start time, paces, walk rule, pacer, scenarios |
| `model.js` | Pacing model: simulates the plan in 1 s steps → ETA and window per mile |
| `core.js` | Pure logic: CSV, validation, time formatting, the clock, camera selection |
| `feed.js` | Camera player component (hls.js / native HLS / still, with watchdog and retry) |
| `app.js` | Page glue: loads data, Prev/Next stepper |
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

## Adding a runner

Copy `runners/keith.json` to `runners/<name>.json`, change the start time, paces and pacer,
run `npm test`, and share the page with `?runner=<name>`. Times are computed in the runner's
`timezone` and shown in each viewer's local time, with the race's local time alongside.

## Live video notes

- hls.js is preferred everywhere it works. Newer Chrome claims native HLS support but fails when
  you return to a camera (`ERR_CONTENT_DECODING_FAILED` on a 206 playlist response).
- A stream that doesn't start within 12 s of visible time falls back to the still and retries
  every 60 s. The badge shows the real state: LIVE / Reconnecting / Paused / Still.
- hls.js is vendored at `vendor/hls-1.7.4.min.js` (no CDN dependency on race day).
- SDOT's streams send `Access-Control-Allow-Origin: *` (checked 2026-11-28), so they play from
  GitHub Pages.
