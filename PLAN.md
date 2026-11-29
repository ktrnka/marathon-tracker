# Marathon tracker: plan and decisions

Source spec: Claude Doc "Seattle Marathon 2026 webcam + Strava tracker: handoff for Claude Code"
(https://claude.ai/artifact/9aZnTqYp7aPtqPn5rVze9T, rev 14, read 2026-11-28 3:28 pm PT).
Race: Sun 2026-11-29, Keith's wave 7:10 am America/Los_Angeles.

## Decisions (Keith's answers, 2026-11-28 planning grill)

- YouTube: Keith first answered "never streamed", then corrected: "it looks like I've live streamed
  on youtube before". So the 24 h wait shouldn't apply; Stretch 1 (OBS → YouTube) is back on, and
  Stretch 2 (AI commentary) is possible after everything else. Verify streaming is enabled in Studio.
- Phone: Android. Beacon records on the phone. No iOS device known yet for the iOS Safari HLS test.
- 4:35 pacer wave: 7:10, same as Keith. Pacing model stands; pacer start stays a config value.
- Hosting: public GitHub repo + GitHub Pages (account ktrnka).
- Beacon privacy: option A, link committed to public beacon.txt is fine. Keith: "I'm not worried
  about privacy during the race and it won't leave much of a paper trail (the race stats are public anyway)".

- Beacon link updater: Keith himself, from the start corral ("let's assume it's me at the start
  corral. I might have to pre-make a PR or something"). Agent's proposed flow: placeholder beacon.txt
  committed tonight; home-screen shortcut to github.com/ktrnka/marathon-tracker/edit/main/beacon.txt;
  paste + commit to main at ~7:05; rehearse during tonight's Beacon test. Cameras don't depend on it.

- Viewers (Keith, 2026-11-28):
  - Brother (Eastern): would prefer to stream on TV or Xbox; laptop if needed; schedule uncertain.
  - Mom (Eastern): not very tech savvy; could maybe check a phone link but prefers her TV. Sister
    often visits then and could help.
  - Jerry (maybe): just wants the Strava link to know when to say hi at the Fremont Bridge.
  - Mallory or Jeff (maybe). Jeff is in Japan, mostly asleep during the race.

## Agent proposals from the viewer answers (not yet confirmed by Keith)

- TV mode (`?tv=1`) is core, not stretch: forced auto-advance, big type, no buttons, camera +
  countdown + Strava. Targets: Edge on Xbox; Chrome tab cast to Mom's TV. Test hls.js in Xbox Edge.
- YouTube unlisted stream is the main TV path (YouTube app on Xbox/Roku/Fire/Chromecast; sister
  casts for Mom). OBS captures the same `?tv=1` view. Twitch idea dropped since YouTube works.
- Show times in viewer local time with Seattle time secondary; compute in America/Los_Angeles.
- Make Jerry one of the 3 Beacon contacts. Fremont Ave N & N 34th camera (CMR-0392, mile 18.86,
  ~10:27) is at the north end of the Fremont Bridge.

- Time and pacing (Keith): time is gated by motivation and a sense of progress; needs tangible
  progress in the first 30 min. Total 1-3 h tonight.
- Spike first (Keith): before more planning, build a prev/next video viewer with ~5 webcams;
  webcam list configured in data so mile, lat/lon etc. are easy to edit. → `index.html` +
  `cameras.csv` (CSV chosen by agent: same columns as the handoff doc, spreadsheet-editable).

- Spike feedback (Keith, 2026-11-28): "That 5th and Broad camera is awesome". Next→Prev dropped
  to still (fixed: prefer hls.js over Chrome's native HLS). 5th Ave & Denny still URL 404s.
  "I-90 @ Rainier is a low res still so that's not too useful."

- Still-only cameras (Keith): I-90 @ Rainier "is at mile 3.2 and we have a live video feed at 3.5
  so it's not that useful. If we had a much bigger gap between live cameras then the still image
  with auto-reload might be more interesting." Agent turned this into: show a still-only cam only if
  no live cam within 0.5 mi (threshold is the agent's); I-90 @ 12th hand-hidden (low-res, 0.55 mi).
- `show` column in cameras.csv: Keith "completely agree[s]". `?all=1` shows hidden cams too.
- Runner vs camera data (Keith): "I'd prefer to have a separate data file for the runner vs cameras.
  If this works reasonably well I'd like others to be able to use this for other runners."
  → `data/cameras.csv` (course facts only), `data/course.csv` (mile markers), `runners/keith.json`
  (pacing), `model.js` computes windows; `?runner=<name>` picks the runner file.
- Validation pass 2026-11-28 ~4:15 pm: 22 live streams OK (all send CORS `*`), 14 still-only,
  5th & Denny still dead (302), Space Needle + UW Red Square are web pages. 26 of 38 shown.
- Auto-pause (Keith: "the webcam view seems to auto-pause a lot"): agent removed video controls,
  added a watchdog (resume if paused, jump to live edge if frozen 8 s). Not yet confirmed fixed.

- Camera review (Keith, 2026-11-28 ~4:30 pm): per-camera verdicts are in data/cameras.csv
  `rating` + `review` (his words). 13 cameras shown after it.
- Camera criteria, Keith's words (correcting the agent's summary):
  - "If the camera doesn't show the runners at all, that's not worth showing. Better to show
    runners going by on other cams even if I'm not there"
  - "If I have a choice between a camera facing the runners' fronts I prefer that over backs"
  - "Side view of runners could be great if it's zoomed in enough, but most weren't"
  - "In some cases the camera seemed foggy (maybe dirty lens)"
  Implication (agent's reading): the page is partly about watching the race, not only spotting
  Keith, so in a coverage gap a camera showing other runners beats a camera showing no runners.
- Gap cameras: Keith will have Claude web search targeted areas while we improve the site.
- "Between cameras" screen (Keith): "Hmm maybe? Integration with pacing is something we should
  explore but not quite yet. I do like the idea of a countdown to the next camera tho".
- Live badge shows LIVE even when paused/retrying (Keith): wants a state like "reconnecting".
- Finish cam CMR-0261 moved to mile 26.25: Keith says the finish is ~0.05 mi NW of it along Alaskan.
- CMR-0047 "degraded to a still ... stream failed: timeout" after about a minute. Agent's guess:
  background-tab throttling. Fix: count the start-up timeout only while visible; retry the stream
  every 60 s after any failure.

- Design pass (Keith: "take a step back and improve the technical design for maintenance,
  extensibility, reliability"), ~5 pm: split into core.js / feed.js / app.js / model.js; player is
  a component with explicit states and its own timers; cameras load even if the runner file fails;
  bad CSV rows skipped with a warning; data validation test; one clock seam (`Core.makeClock`) and
  `Core.cameraAt` built + tested but NOT wired into the UI yet (waiting on Keith re auto-advance).
  Behavior is meant to be unchanged.
- Auto-advance concern (agent): with the midpoint rule, Pine EW and Pike each hold only ~0.6 min
  (36 s) downtown; Broad→Battery→…→Washington all within ~25 min. Revisit when wiring auto-advance.
- Reliability (agent): hls.js loads from a floating `cdn.jsdelivr.net/npm/hls.js@1`. If the CDN is
  unreachable, Chrome falls back to its buggy native HLS. Proposal: vendor a pinned copy.

## Requirements added in planning (agent's, not Keith's)

- All times computed and shown in America/Los_Angeles regardless of viewer's timezone.
- Don't probe all ~31 HLS playlists on every viewer's page load; probe only current + next camera.

## Open questions

- Viewers: how many, on cellular?
- Bib number (deep-link the official laurelt tracker).
- Route: Montlake Bridge? S King St?
- Keith's time tonight; which tests he can run; MVP cut line.

## Ideas parked

- Coverage gaps after the review: miles 3.5–15.3 (Lake Washington Blvd, ~2 h) and 18.9–26.2
  (Ship Canal Trail → waterfront, ~1.3 h). Keith on Montlake: "that's quite a gap!" Options: find
  other public webcams there; or decide what TV mode shows in a gap (Strava map, countdown to the
  next camera, last camera). Open.
- Post-race recap/replay for viewers who were asleep (Jeff in Japan). Agent's idea, low priority.
