# Part 8 session log, 2026-12-18 (evening): TV focus lag, measured root causes

Read with reports/plan-2026-12-17.md §F and reports/focus-map-2026-12-18.md. This is where part 8 stands.

## Owner's reported problems (TV)
1. Held Right (Discover rows; wheel not checked yet): focus look shows only after release, then slides in. Now "works but slow and sluggish".
2. Source panel ("Choose a source"): a light focus shows first, the white one later; focus "resets to random areas" while moving.
3. Back from a series page landed on another row/poster.

## Measured (Hermes profile via temp broadcast, React commit counter + per-commit cost, focus-move log with stacks)
- JS thread was ~92% busy while holding Right; each React commit costs ~15-300 ms on the 1 GB TV (tree walk/bailout + Fabric commit).
- Per focus move on Discover rows, median JS: still top words (TvSelectedTop) 108-152 ms, focus ring (Touchable) 37-69 ms, row FlashList 15-19 ms.
- Catalogue page loads re-rendered every Discover row (300-1400 ms). Fixed.
- Title page re-rendered whole per link result (300-500 ms). Fixed.
- Source panel JS: old JS link test reads 64 KB per link via fetch().arrayBuffer() -> base64 toByteArray (~3 s JS per 20 s), plus re-ranking / linksToCheck / sourcesView per result (~2 s per 20 s). Rows re-sort as results arrive (the "random jumps"). Belongs to plan part 4 (owner not yet asked whether to do it next).
- Light vs white look: the light one is Android's native ripple focus tint (instant); the white one is JS (late).
- Back bug, caught with stacks: Android briefly gave the hidden Discover window's focus to another poster when the title opened; watch() remembered it; after Back, react-native-screens restored the right poster, then watch()'s page-pick redirect (own(redirect) posted) moved focus to the stale remembered one 0.3 s later.

## Commits this session (all on main; the TV has the build of d0e66ea)
- d16c550 fix(ui): one focus store (ring), watchFocus for every window incl. Modals (KeyboardInsetView hooks Sheets, DialogHost got a zero-size KeyboardInset), held-key repeat dropped until the next frame.
- baf7d7c perf(ui): TV title page no longer redraws per link result (useSources doesn't subscribe; useSourceState in TvPlay/SheetBody; bestNow() at tap time).
- 86cbf8b perf(tv): held key waits until JS drew the last move (native jsBehindSince + JS focusDrawn() ack, 400 ms safety); DiscoverRow memo; one row redraws per catalogue load.
- a40f4f1 perf(tv): native focus looks. TvRemoteModule.look() in watchFocus by nativeID: "tv-pic" grows 1.12; "tv-row" inverted (ColorMatrix invert hardware layer + black rounded DST_OVER backing in view.overlay). Touchable (TV): pictures nativeID tv-pic, no JS grow; stateLayer rows nativeID tv-row, no JS fill; buttons keep the JS look. remember() only the viewer's choice or ownEntry. Discover still-top words on a timer (>= 60 ms after select, max one per 300 ms). Slanted rows gradient (linear-gradient 115deg) in DiscoverHero (only our hunk; staged by writing a clean blob + git update-index).
- ef42485 fix(tv): Back: the page-pick redirect no longer excludes the restored view (it sent focus from Nocturne to Dexter); inverted rows also set React Native's filter tag (R.id.filter = [{invert:1}]) because BaseViewManager.onAfterUpdateTransaction resets the layer type on every prop update (row flashed white then went back); Settings root View nativeID "tv-light": rows inside get the ripple tint + 1.02 grow, not inverted (coloured switches looked wrong inverted).
- d0e66ea feat(tv): other posters darken again natively: PictureRowContext back (static value); pictures inside a PictureRow get nativeID "tv-pic-dim"; TvRemoteModule.dim() walks the window once per picture focus move and fades a black ColorDrawable in each one's overlay (alpha 148 = 58%, 150 ms).

## Owner's results on the TV (2026-12-18 late)
- a40f4f1: held Right on Discover rows "very fast now"; wanted the darkening back (done in d0e66ea, not tried yet).
- Inverted rows flashed white then went back to the light fill (fixed in ef42485, not tried yet).
- Back from Nocturne landed on Dexter (fixed in ef42485, not tried yet).
- Settings inverted looked wrong -> light fill there (ef42485, not tried yet). Not asked yet: should sheets opened from Settings also get the light fill?

## Temporary diagnostics (remove before the final commit; never commit them)
- android/.../GlideNativeModule.kt: broadcast receiver `adb shell am broadcast -a com.glide.PROF --ez on true|false --es name X` -> Hermes profile in files/prof-X.cpuprofile.
- src/utils/zzCommits.ts + its import line at the top of index.js: [commits] and [cost] trace lines per second (copy kept in scratchpad).
- TvRemoteModule.kt block `// TEMP (focus diagnostics, remove)`: [focusmv] trace lines + logcat FocusMv with stacks. Stacks are R8-obfuscated: decode with android/app/build/outputs/mapping/bench/mapping.txt.

## How the measuring runs work (owner must say "take over the TV" each time)
- Remote keys: `adb shell sh /data/local/tmp/k.sh DELAY L D R U B` (sendevent on /dev/input/event4, Xiaomi RC); OK = `input dpad keyevent KEYCODE_DPAD_CENTER` (k.sh OK doesn't work). Hold: `sendevent /dev/input/event4 1 106 1; ...; sleep N; sendevent ... 1 106 0`.
- Open Discover: force-stop, monkey launch, sleep 12, `k.sh 0.6 L D D`, OK, sleep 12; `k.sh 1 D D` reaches a poster row.
- Screen: screencap / screenrecord; focus: uiautomator dump is unreliable (stale), use the [focusmv] lines.
- An interrupted gradle build can corrupt node_modules/react-native-reanimated/android/.cxx (MalformedJsonException): delete that folder.

## Found, not fixed yet
- Series title page opens with nothing focused (focus only after a key): map step 4 (preferred focus).
- Discover wheel not measured (owner's TV is on Rows); step 10.
- Title page JS still blocked 0.3-1.2 s periodically = link pipeline (part 4).

## 2026-12-19 chat
Owner's results on d0e66ea: held Right fast but "kind of jittery" while held (not measured yet);
"Choose a source" rows white; Back from Nocturne right; Settings light fill alright. Sheets from
Settings: no light fill (owner: skip). Then the link check was rebuilt (reports/link-check-plan-2026-12-19.md §4).

## Next
0. (2026-12-19) Profile, with the owner's OK to take over the TV: Title page while links are checked,
   VideoPlayer start; then held Left/Right jitter on Discover rows (profile + focus log); then items 3.
1. Owner tries d0e66ea on the TV: darkening while holding Right (still fast?), "Choose a source" rows stay white with black text, Back from a series lands on the poster left, Settings light fill.
2. Ask the owner: link-check rebuild (plan part 4: native probe instead of the JS 64 KB test, no re-sort while focused) now, before the remaining focus-map steps? The source panel's rows still move while links are checked.
3. Continue the focus map steps 2-12 (step 1 done: d16c550 + the commits above), owner tests each on the TV; second Opus review before step 12; remove the temp diagnostics.

## 2026-12-19 evening: TV profiles (owner said "take over the TV")
Profiles + analyzers in reports/trace/2026-12-19-profiles/ (`node prof.js X.cpuprofile 150 40` = busy windows with
self/inclusive functions; `node under.js X.cpuprofile describe` = what runs below a function).
1. Title page (The Odyssey, 289 sources): blocks are JS, not drawing. (a) Label reading ~5 ms per source on the TV:
   PenguPlay's 202 = 1059 ms in one go (`labels: read 202 new of 293 in 1059 ms`). Inside describe(): LANGS filter
   25%, the audioText/flagsText replaces (SITE/TITLE/SUBS) 20%, TAGS 10%, cleanLine 9%, FLAGS 8%. (b) After each
   result batch: `dead()` -> `expiresAt()` 3 regexes over long signed URLs for every source, ~70% of 200-300 ms, twice.
   (c) TvPlay re-renders ~1/s while the page is idle (cause not found yet).
   FIX WRITTEN, NOT COMMITTED, NOT YET MEASURED: rank.ts expiresAt memo per URL (Map, cleared past 5000);
   streams.ts readLabels() reads an answer's labels in ~16 ms slices (setTimeout 0) and useSources (SourceSheet.tsx)
   hands the answer to the store only after it (skips if the round was aborted). tsc + jest pass.
   Not covered: AddonService.pick() (next episode in the player) still reads labels in one go via autoPick.
2. Player start (Resume, HdHub remux 35 Mbps on a 13-20 Mbps link: stalls): JS blocked 1.8 s at start, then
   0.2-1.7 s every few s. VideoPlayerScreen re-renders 1-2/s, 200-360 ms each (cause unknown: the new [why] lines
   say which hook/prop changed); GestureDetector re-renders (Reanimated createSerializable of gestures);
   TitleScreen/TvPlay under the player still re-rank (bestSource -> dead regexes; the memo fixes that part);
   installUIRuntimeBindings ~180 ms once. The slow-server switch fired: "two stalls in 5 min" -> next ranked
   1080p PenguPlay (another server), as designed.
3. Held Right/Left on Discover rows: focus moves 35-280 ms apart (uneven = the jitter); JS ~93% busy while held;
   ~20-26 commits/s: the row's horizontal FlashList re-renders on scroll ~6/s at 66-102 ms each (FlashList 2.3.3
   setRenderId on scroll offset change; heavy propagateParentContextChanges/bailout), ViewHolderCollection 7/s x 15 ms,
   Poster Touchables 5-9/s x 25-40 ms, TvSelectedTop 3/s x 40-75 ms. Native gate (TvRemoteModule ~409) drops repeats
   until JS acks focusDrawn, so pace = JS cost per move. Options (decide after [why] data): plain ScrollView rows on TV
   (map step 5 goes to ScrollView snap anyway; watch poster memory), or a steady minimum interval in the gate.
TEMP diagnostics grew: src/utils/zzCommits.ts now also writes [why] lines per second (top re-rendered component +
changed props p.X / hook slots hN=value / ctx). Original copy: none kept in repo; it stays uncommitted like before.

## 2026-12-22: built while the TV was in use, then measured on it and committed
The owner asked for work that can be checked together in one TV session. Four separate changes, each in its own files.
tsc, eslint and jest pass. Evidence: the 19 December profiles and the TV's own log of 21 December (21:51-22:04).
1. **perf(links)** `rank.ts`, `streams.ts`, `SourceSheet.tsx`, now also `AddonService.ts`: `pick()` (resume, next episode)
   reads labels in slices too. Before: `labels: read 202 new of 293 in 1059 ms`.
2. **perf(player)** `usePlayerCore.ts`, `VideoPlayerScreen.tsx`. In the longest play of that log (38 s) the redraws sit
   around start, seeks, the controls and buffering, not in a steady loop; no longer quiet stretch was logged, so confirm it
   on the TV. Each redraw is dear (200-360 ms). Found in prof-player, share of busy samples from +160 s to +200 s:
   (a) every ui/hud state change rebuilds the 8 touch gestures and sends them to the UI thread again: createSerializable
   12.7%, about three quarters of it from that kind of microtask. TV now has no GestureDetector;
   (b) `.value` of a shared value read in JS waits for the UI thread (runOnUISync 4%), ~10 reads per progress tick: the
   values only JS writes now keep a JS copy (`useJsShared`), on phones too;
   (c) `useRef(network().kind)` made a native call on every render (1.9%): now once.
   Left: TitleScreen/TvPlay under the player still re-rank (bestSource 4.9%, mostly the expiry regexes fixed in 1).
3. **perf(tv)** rows: `Posters.tsx`, `src/utils/rowWindow.ts` + test. TV posters in a plain ScrollView, at most 12 drawn around
   the focused one, like FlashList (16 at first: native heap 98 MB against 81); phones keep FlashList. Watch: memory, and Down into a new row, which now mounts
   about 10 posters instead of reusing cells.
4. **Focus map step 2** `ui/index.tsx`: Sheet and DialogHost boxes are focus guides (autoFocus + 4 traps), and `preferFocus`
   inside them is `hasTVPreferredFocus`. The log shows the bug: "Choose a source" opened on Refresh (21:54:08, 21:55:12, 21:56:16).
   Watch: a first source that arrives late takes the focus once, even if the viewer has moved.
Before-numbers from that log: player open 2161 / 1107 / 1494 ms JS blocked; choose a source open 1293-1371 ms.
5. **perf(tv)** title page, `TitleScreen.tsx`. Cause of TvPlay redrawing on an idle page: every finished background link check
   re-ranks the sources and redrew the buttons (log 19 December 15:14-15:16: each `CHECK` -> `ranked` -> `TvPlay` commit).
   Now it redraws only when Play's choice, its facts or "still loading" change. The page's own `bestSource` is skipped on TV
   (unused there); it was half of the re-ranking seen under the player. The ranking itself still runs per check (19-33 ms).
6. **feat(tv)** Discover's countdown dots animate on the TV as on the phone (owner, 2026-12-22), `useLessMotion.ts`,
   `CountdownDots.tsx`. Cause: `useLessMotion` is true on a low-memory device, so the TV drew plain dots. Asked-for calm motion
   still gives plain dots. Drawn on every frame they cost 61 late frames a second,
   so on TV the slow pieces move in 100 ms steps (about 1 px).

**Measured on the TV, before -> after** (one run each, so small differences mean little):
| | Before | After |
|---|---|---|
| Ray Gunn's page, 150 sources: JS blocked in all | 6258 ms | 1734 ms |
| One ranking / rankings in the test | 91-97 ms / 66 | 17-19 ms / 15 |
| Choose a source opens | 1809 ms | 1080-1184 ms |
| Player screen opens (before: log of 21 December, five opens) | median 1089 ms | 703, 715 ms |
| Popular row, Right held 4 s and Left 3 s: moves | 49 | 62 |
| the same, time between moves: median / 90% / spread | 146 / 191 / 81 ms | 106 / 157 / 79 ms |
| the same, late frames | 68% | 66% |
| Native heap after it | 81 MB | 81 MB |
| Discover's top at rest, frames drawn in 7 s | 97 | 117 (427 without the 100 ms steps) |
- 35 s of playback without a key: no VideoPlayerScreen redraw and no JS block. So there is no steady loop; what is left sits
  at start (0.8-1.2 s blocked), and the controls still take ~760 ms to show, as before. Not solved.
- The rows are faster, not more even: the spread is the same. Map step 5 or a steady interval in the native gate is next.
- Step 2 needed a native part (`watchFocus`, API level 38): a sheet filled after its window got focus had a focused row without
  the white look, and the opener behind kept its own. Seen right after the fix: Choose a source, the More menu, Back to the opener.
  Not seen: a dialog, and the other sheets.
- Phones not checked: they share the title page change, the player's JS copies and `Trace.kt`.
- `TraceTagTest` had failed since ffe6700 (15 December): `Trace` made a main-thread Handler when loaded. Lazy now.

## 2026-12-22 evening: second round (API level 39), measured on the TV
| | Before | After |
|---|---|---|
| Popular row, Right 4 s and Left 3 s: moves | 62 | 62 |
| time between moves: shortest / median / 90% | 28 / 106 / 157 ms | 89 / 102 / 117 ms |
| late frames | 66% | 70% |
| Native heap after it | 81 MB | 81 MB |
| Controls after a key | ~760 ms, all at once | first seen at ~0.1 s, whole at ~0.2 s (one press, screenrecord frames) |
- The "spread" of `moves.js` counts the pause between the two holds, so it hides the change; read the 90%.
- The log's "controls show" (526-659 ms) is React's redraw, now after the controls are on screen. The pause itself still
  waits for it: 0.63 s from the key to the player's pause in that press, with the old time shown until then. NEXT: pause
  natively in the key handler, before the redraw.
- Animated components (Touchable) forward only the ref they mounted with: moving one ref between siblings does nothing. The
  type bar keeps one per type.
- `am` fails from a script whose output goes to /sdcard: send its output to /dev/null.
- Films stalled in this test: the TV's Wi-Fi gave 1.3-6 Mbps. Not the app.
- Not seen: the light theme, the grey tiles (a 9 s hold never reached them), the wheel with the new type bar, phones.
- Design (owner, 2026-12-22): board "Glide TV polish", https://claude.ai/artifact/TxhBbPkWBBtF7eMxttkwBa. Approved and built:
  slanted shade, type bar with one underline (no fill). Waiting for an answer: film page with one main button, source filters.

## 2026-12-22 late: third round (API level 40)
Committed 2026-12-22 (3892126 to e890e97). Results on the TV: the next section. What is not named there is not checked. Seven chats built parts of it; every change was read, and an independent review's eight findings were fixed.
**Try on the TV**
- Pause: how soon the film stops. Film page: open a film three times (was ~0.8 s for the player's first draw, then two more redraws).
- Lists: the next item stays visible beyond the focus until the list ends (`keepRoom`); no jerk in View all on Down.
- Tabs (`LineTabs`): quick Down in the 250 ms wait keeps the old choice, and Up comes back to it. Type bar the same.
- Film page buttons open to their name; the last one's pill over the picture; Sources keeps the focus after Back.
- Continue / Saved: hold OK in Saved offers "Remove from Saved for later" and keeps the place in the film.
- Settings > Clear watch history keeps Saved for later (it deleted it before).
- Audio and Subtitles panels in the new grey; the play icon's change; light theme; wheel; dialogs.
- Telegram: order, Saved Messages, folders; more than 100 chats; a new message moves its chat; skipping far; sign out and
  in (first button focused at once); Wi-Fi off and on; leave for over 30 s and return.
- The Odyssey for over a minute, then the `mkv index` log lines; a film with only 4K copies in Recommended.
**Try on the phone:** A-Z drag, search in a folder, tap the open tab, Settings sliders, volume keys in a film, seek bar with
chapters, tab lines, Telegram swipe.
**New words, approved by the owner 2026-12-22 (the last one as "Colour enhancement on / off"):** "Saved for later" (button when saved), "Remove from Saved for later", "Search this
folder", "Type a name to search this folder", "Reset subtitle appearance", "This will reset subtitle appearance to default.
Continue?", "Couldn't clear the subtitle cache", "Colour enhancement enabled / disabled".

## 2026-12-22 night: the third round on the TV, the wheel, and sources
| | Before | After |
|---|---|---|
| Pause: key to the film stopping | ~0.6 s | 0.1-0.3 s |
| Freeze while a film opens | ~0.8 s | ~0.5 s |
- **Seen working:** closing Audio or Subtitles returns to its button; Resume has the remote after a film opened from Continue
  watching; Search no longer looks highlighted then; Telegram's headings line up and the next chat shows whole. No crashes.
- **Found and fixed on the way:** `useTvFocusScope` told native too late what had opened a panel (now a layout effect); a page
  under the player asked for the remote while it couldn't take it (`preferFocus={seen}`); as another page covers a screen Android
  gives Search the focus for ~4 ms and its blur never reaches JS (the type bar ignores focus while its page is not in front).
- **Wheel:** `useLessMotion` is on for low-memory TVs, so it jumped; it now uses `useAskedLessMotion`. A single turn is almost all
  at 60 fps, a held one misses a few frames, a step every 0.14-0.21 s. The owner tried it: good.
- **How to measure frames:** gfxinfo's percentiles are latency, not rate. Use the IntendedVsync gaps in `framestats`.
- **The Odyssey:** the copy played has a working skip index. It stalled because the Wi-Fi was too slow for a 45 GB file.
- **Sources (owner: a Dolby Vision copy was recommended, and the replacements stalled).** The TV has neither Dolby Vision nor
  HDR10, but DV+HDR files passed: now ruled out by `dv8`. The line gave 2-4 Mbps against a usual 6-8, so each server was
  blamed in turn: a second slow server now means the connection. Confirmed in the TV's log.
- **Built after that, not tried on the TV:** the next source is the sharpest that fits, tested ones first only within a quality
  (it had offered a tested 480p over a 1080p that fitted); and testing goes on with other servers while one rests. Every row had
  waited 58 s for PixelDrain and Google links, one per row, with other servers free.
- **Still open:** one Back press on a film page did nothing, not seen again. Not checked: hold OK on a wheel poster, more than
  100 Telegram chats (this account has 41), a Telegram film, the light theme, dialogs, a film with only 4K copies, series pages
  opening on the right button, phones.
