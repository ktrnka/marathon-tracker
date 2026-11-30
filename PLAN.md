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

- Pushed 2026-11-28 ~5:15 pm (Keith said yes): public repo ktrnka/marathon-tracker, Pages from
  main at https://ktrnka.github.io/marathon-tracker/. hls.js 1.7.4 vendored (Keith said yes).
- Pacing integration (Keith): "I'm not 100% sure of the design I want yet. We need to research
  1) if there's live data from the results website that we can use to calibrate 2) what the
  Strava feed is like. The dream would be a GET param for a runner ID of some sort, which would
  configure the site for a specific runner. I don't know if that's possible or viable; we have to
  investigate". So: clock / auto-advance / countdown wait on that research.

- Official tracker (Keith, ~5:20 pm): "it does some sort of live tracking anyway
  https://track.laurelt.com/?h=sea&sel=9406136. That's probably better than my idea of a Strava
  map". Historical pacing: "I was hoping it was the same site as past results so that we could
  pull historical pacing but it's not, and I can't find all the old ones". → Agent's reading:
  `sel=9406136` is likely Keith's tracker ID, a candidate for the runner-ID GET param.

- Tracker integration scope (Keith): "I don't want to build against its internal data model
  because we don't really have a way to test it. Better to do something like: Fill gaps by
  showing that as an embed (if we can). Though for non-Seattle folks I wish there were an easy
  way to show on a map where each webcam is". → Research 1 narrowed to embeddability.
  Header check 2026-11-28: tracker page sends no X-Frame-Options and no CSP, so iframing isn't
  blocked by headers; JS frame-busting still untested.

- Prioritization (Keith, 4:50 pm): build clock + test mode + auto-advance, countdown to next
  camera, and tracker embed ("on by default"). Defer TV mode ("either I'll stream from my computer
  or they'll have to use computers"). Defer map and manual correction. Cut Strava Beacon panel,
  AI commentary, post-race recap. Re-checking 5th & Union in morning light is not possible ("I'll
  leave for the race in the dark").
- Gap coverage (Keith): "For segments lacking coverage maybe we can augment with those crappy
  stills. That might still be better than nothing, or we can configure it to have a relatively
  low focus time when compared to the streams". New notes in the Claude Doc to review.

- Built ~5:30 pm (items 1-3): clock + `?test=1&start=&speed=` + `?now=`; auto-advance (default
  on, Prev/Next turns it off); countdowns; tracker iframe on by default
  (`tracker_url` in runner JSON, `?tracker=0` hides). Strava Beacon fields removed.
- Follow/auto-advance no longer remembered across loads (Keith: link opened "didn't have the
  auto-follow enabled"); every load starts with it on, except #camera links.
- Auto-advance v1 (agent's focus-window design) replaced after Keith's test-mode notes: "it
  switches to the Alaskan and Wall camera pretty early. I wonder if we can cut over at the
  midpoint between the expected times at each?" and a "flicker" from Montlake to the WSDOT still
  and back. Now: midpoint cutover between LIVE cameras' plan ETAs; stills get no auto slot
  (agent's recommendation; Keith checked the stills instead of choosing, and hid East Portal:
  "This one doesn't have much visibility"). Fremont holds 10:13–11:05. Downtown Pine/Pike and
  Montlake Hamlin still get under a minute each.
- Claude web's Montlake streams reviewed by Keith and hidden: CMR-0129 "I'll be wayyy in the
  distance", CMR-0346 "This doesn't point at the path". 13 cameras shown; Montlake & Shelby holds
  8:45–9:54. Of Claude web's 13 finds, none are shown now.
- Claude web's 13 gap finds merged (17 of 51 shown): Montlake CMR-0129 + CMR-0346 streams, East
  Portal still at miles 4.4 and 10.4 as gap fillers. Montlake cams tier → A. New URLs unvalidated.

- Runner config via URL (Keith, ~6 pm): "Instead of a json file per runner, let's configure with
  GET params from a config page: Total expected time in HH:MM; ID for the live tracker site with
  maybe a link to tell them how to find someone; Name". → `?name=&goal=&sel=` plus `wave=` (agent
  added: 3 waves 7:00–7:10, default 7:10), built by config.html. Race facts in data/race.json.
  Pacing is even pace at the goal; windows from 2% fast / 4% slow scenarios ±3 min (agent's
  numbers). Keith's detailed walk/pacer plan kept only as a model test fixture. Test mode param
  is now `test=07:05`.
- Waves (race guidance pasted by Keith): wave 1 7:00 elite/sub-elite/3:00–3:10; wave 2 7:05
  3:20–4:00; wave 3 7:10 over 4:00, walkers, late starts. Wave now derived from the goal unless
  `wave=` is given; goals 3:11–3:19 → wave 2 (agent's call, not in the guidance).

- Pages (Keith): "the home page is the config and then it's a different page for the tracker";
  "I'd rather have clicking the button just take me to the page, with a note that you can just
  copy/paste the URL to share. I don't like the weird make then copy/open UI". → index.html is
  the setup form; its button opens watch.html?...; share by copying the address bar.

## Break work (Keith, ~6:30 pm: "Let's commit and push! Then some steps to work on:")

- [x] "Get this to deploy via Github Pages and test that it's working" — 3936e78 built; all files
      200 and match local; live headless load: Fremont stream reached LIVE via hls.js from Pages;
      tracker iframe renders (shows its sponsor splash with Dismiss first). Pages caches
      max-age=600, so a race-morning push can take ~10 min to reach viewers.
- [x] "Make an about page for people curious about it" — about.html, drafted in Keith's voice from
      tonight's facts; linked from both pages. Keith: "I'd prefer it be attributed as AI written
      and I can add a brief note at the top in my voice, rather than this hybrid". → Rewritten in
      a neutral voice, credited to Claude; marked spot at the top for Keith's note.
- [x] "Spend some time improving the technical design in existing areas, and also consider
      whether there's anything easy we can do to be nicer to traffic cam servers" — traffic:
      hidden tab stops stream downloads + still refreshes; retry backoff 1/2/4/5 min; no back
      buffer (a forward-buffer cap was tried and reverted: no saving on live streams, more stalls); inline favicon (no 404 request). Design: countdown logic moved to
      core.js with a test; `npm run smoke` (offline headless page checks); paced
      scripts/check_cameras.py; GitHub Actions runs tests + smoke on push. LIVE badge moved to
      top-right (covered the camera's burned-in label).
- Tab-away bug (Keith tested the live site): "it pauses, then when I tab back it plays from the
  buffer until the buffer is used up, then it goes into the still image/retry". Fix: hidden > 10 s
  → fresh player at the live edge on return; shorter → resume in place. Keith: "that looks right".
- [ ] Proposed, not built (agent): show stills instead of live video outside race hours (e.g.
      before 6:30 am / 1 h after the slow-scenario finish), with a "play live" button, so a TV
      left on overnight doesn't stream all night.

## Research (open)

1. Official tracker (track.laurelt.com/?h=sea): is there a JSON API behind it? Per-runner lookup
   by bib or name? Live split times at timing mats? CORS-open for a static page, or would it need
   a proxy? Which mats exist (mile/km positions)? Can it give a runner's actual start (wave mat)?
2. Strava Beacon: does the Beacon page load position from a JSON endpoint we could poll? Does
   it allow iframing (X-Frame-Options / CSP frame-ancestors)? Needs a live Beacon session.
3. The runner-ID dream: `?bib=<n>` (or similar) configures the page: name + start from the tracker,
   pacing calibrated by live splits. Viability depends on 1.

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

## Race-day feedback (Keith, 2026-11-30)

- Sister: "I keep on having to refresh cuz the camera keeps giving me stills instead of the live
  feed ☹️ so I think it missed you". Device/browser unknown. Keith's read: "she just didn't wait
  a whole minute or three and/or didn't know to. So I'd take that as feedback about informing the
  user about the retry cadence".
- Keith: no other feedback yet; "they saw my finish times from it so it must've worked at least
  for that." "There were a lot of people so I think it was just really tough to spot me on the
  feed." He stripped a layer around mile 4 and added a distinctive armband.
- Keith's post-race thoughts:
  - "I wonder if we could've done some very basic client-side CV if I were wearing anything
    distinct, or maybe that'd actually kill the Where's Waldo type of vibe"
  - "When I was on walk breaks I tried to text them my relative position compared to
    easy-to-spot people like a Waldo, a Spock, and a ninja turtle"
  - "It would've been cool to share/text photos with the stream somehow. No clue how to do that"
  - "Strava really drained my battery! I ended the race with 9% I think"
  - "It's a real bummer that the webcams later in the race were more sparse and/or badly
    positioned"
  - "probably the URL sharing over text message was suboptimal... if they copied to desktop it's
    tougher to type. I think they figured it out tho"
