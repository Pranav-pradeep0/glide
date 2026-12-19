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
