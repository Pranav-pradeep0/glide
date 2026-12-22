# What's next (as of 2026-12-12)

> **Replaced 2026-12-22 by `docs/status.md`.** Kept as the record of each session and for the list under
> "Needs the owner", which nobody has gone through since.

Done 2026-12-10: all seven steps below built and committed, plus smooth Discover rows on TV and the
gliding featured top; see docs/ux-overhaul.md §9 "Session 2026-12-10 (later)".

## Next, in order
1. TV smoothness (owner approved 2026-12-10 night, owner present): record a trace on the TV while
   moving through Discover rows and Home with the remote; find what makes frames late ("Slow UI
   thread" dominated: 14–22% janky vs ≤5%, docs/tv-low-memory.md §7); fix the biggest causes;
   measure again with gfxinfo. Part 1 done 2026-12-10 night (docs/tv-low-memory.md §7): the still
   top is the biggest cost, the poster darkening next; next is a trace with/without the still top,
   then fix both, then Home. Part 2 done 2026-12-11 (§7): rest 0.7 s committed; darkening bug fixed and
   staged with the Reanimated flag + draw-ahead 400 (owner decides on package.json); next: still-top
   picture crop (mock first), WebP launch crash, then Home. Part 3 done 2026-12-11 evening (§7):
   everything committed; crop "keep the top part" and the WebP crash fix built but not yet seen on
   the TV (TV was away). Next: check both on the TV, then Home focus moves, Continue watching / See all.
   §12.9 (featured top, dots, wheel, layout choice) and Session 10's Settings part are built
   2026-12-11 night (ux-overhaul §9); phone check pending, TV check + rowtrace of dots and wheel
   when the TV is here. Subtitle editor and stream auto sync built 2026-12-11 late night (ux-overhaul §9). 2026-12-12: built-in stream subtitles get real timing, stream sync uses the built-in subtitle then listening, listening fixed (works, ~3–5 min) (ux-overhaul §9). Later 2026-12-12: downloaded Telegram films sync from the file (f9b33d2) and the wheel's remote fix (9778507), both untested; stream Auto sync stays shown (d288a89); Telegram download Pause/Resume and survive restarts (9c1f50f), untested; Recents backdrop fixed + card tap resumes (owner OK). Next (major, owner 2026-12-12): picture appears 1–2 s after sound when a film opens (loading screen lingers); volume slider shows over the loading screen on key/remote volume; TV (Android 9) shows system + Glide volume both, out of sync: hide Glide's on TV. 2026-12-13: TV remote navigation rebuilt on native focus groups (rail, Settings, Back opens the rail), Lighter animations covers screen changes, player Back grace / resume card Up / faster audio panel, Settings previews fit (ux-overhaul §9); all untested on the TV. Later 2026-12-13: round 2 (page focus memory, Recents rail fix, sort pill, Home gap) + deep-review fixes (3fa2c90). 2026-12-13 evening (ux-overhaul §9 'TV round 3'): shared focus search (Discover chips / rail fixed, owner OK), page start rule, one Continue watching card (Discover, Telegram, TV Recents row), Telegram starts on All, player front focus, start-lag timing lines. 2026-12-13 night (ux-overhaul §9 'film start lag + player focus'): closed panels and hidden controls stop redrawing (start freeze 2.7 -> 0.7 s), TV focus follows the prompt in front (owner OK), loading leaves at ready, audio tabs keep focus. 2026-12-14 (ux-overhaul §9 'TV start-up + Discover focus glitch'): TV start-up 4.7-5.0 s -> ~3 s; Discover focus glitch fixed. 2026-12-15 (ux-overhaul §9 'owner's TV bugs'): DNS fallback (addons/streams blocked by the ISP), subtitles download via the proxy again, loading-screen focus freeze fixed, Telegram pill year removed, real out-of-sync subtitle auto-synced on the TV (owner OK). Later 2026-12-15 (ux-overhaul §9 'diagnostics + first lag fixes'): permanent logs, link-test/rescan/Telegram/addon waste fixed, focus fixes, focus-loop ANR root fixed (unreviewed). 2026-12-16 (ux-overhaul §9 'Session 2026-12-16'): MKV skip fix, link-reader trial, Telegram Continue watching fixed, Recommended decided. 2026-12-17: whole plan re-checked against current sources and approved: NEXT SESSION follows reports/plan-2026-12-17.md (its Order table replaces the list after this). Old list: label cache (profile the Title page first), then Recommended rebuilt with the reader as decided there, DV/HDR/AV1/heavy picks off on the TV, pause Telegram's chat reloads during a film, The Odyssey can't skip, wheel chip padding; then the remaining TV focus bugs (Telegram Back -> Log out, wrong scroll on page open, slow focus); profile every page (owner 2026-12-15); then (1) owner's TV checks: first launch on Home's first folder, Telegram on All + spacing, TV Recents cards, Discover Rows auto-scroll, audio/subtitle tabs keep focus, start ~3 s, Discover opens on Play with no preview over the hero; (2) remove all temp diagnostics (TvRemoteModule logs via strip-tv-logs.py, VideoPlayerScreen DrawMark/'player parts'/'player why'/jsProfile, GlideNativeModule.jsProfile, trace.ts jsProfile) and commit; (3) code-review high on 3725dd1..HEAD, fix what's real; (4) owner picks the TV start logo (still icon on Android 9 recommended); then remaining film-start cost (~0.7 s first mount of HUD/controls/Resumed), player overlay padding (TV screenshot). Then: owner's bug list; check both; screenshots of bright-scene player text and the sync card with Undo; test reference sync (Later 5 s + Auto); TV: why Auto sync is missing on local films (log line extract-subtitle); Search mockups on the board await approval; Settings mockups need approval;
   Session 10's search part (recent searches,
   typo tolerance, "Nothing found" next step).
2. Slow source testing: one refusing server keeps Recommended "still testing" 10+ s (2 tests per
   server). Wait for the owner's example.
3. Phone screenshots of the latest build: Discover loading bones, subtitle tabs, PiP, keyboard in
   the player's Online subtitle search.

## Needs the TV (only when the owner says so at that moment)
- Series page More.
- TV smoothness: 14–22% janky frames vs ≤5% target (Phase 0, docs/tv-low-memory.md).
- "Keeps buffering" corner prompt never seen on the TV; speed check unfinished (§9 Session 2).
- Recommended v2 TV test with the owner present.

## Needs the owner
- The "child already has a parent" crash: no log or steps anywhere; need steps or a crash on the test build (pull trace.log).
- Release-notes line: "New Discover tab to browse what your addons offer (you can hide it in Settings)" — approve.
- Grow on focus is off on the owner's TV (low-memory mode turns it off): allow it there?
- Away-decisions to confirm: TV Recents drops sort/grid toggle; Specials first on TV; Recap "Previously on" for films; no Recap on TV; bookmarks keep delete; player TV focus white everywhere; Up next waits for slower addons; end-of-file fetch opens a second connection.
- Phone-check open points: hide dead Recommended rows ("No working source found"); credits line on addon film pages; Continue watching row spacing 43 vs board 26; year at the start of Recents local rows; 10-bit wording.
- §11 open questions 1–4; cleanup review picks (reports/cleanup-review-2026-12-07.md); desktop-and-web §6; after-addons §6.

## Smaller, buildable
- List rows grow ~6% on TV focus (§12.8 part 1); "Matches this video", Original/Dubbed (§12.8 part 9).
- "Didn't play" dimming and probing a link before recommending (Session 3 / §12.8.2).
- Image fadeDuration 0 (Phase 0).
- TV series page has no loading placeholders (own layout).
- docs/addons.md still says Discover appears only once an addon has rows; docs/android-tv.md Status describes the old focus ring.

## Bigger phases, not started (docs/ux-overhaul.md §9)
- Session 7 Subtitles and audio: auto-sync on addon plays (gated off for network streams), caption colour/background (size and position already exist), per-show audio/subs memory, second audio language, forced-only subs.
- Session 8 Profiles: profiles, PIN, kids, private play — owner calls it "Incognito mode" (nothing saved to history/Continue watching), wants it (2026-12-09).
- Session 9 TV and next episode: Android TV home-screen Watch Next row, random episode, next-episode sources during credits, focus restore.
- Session 10 Settings and search: sticky Settings chips, two-level TV Settings, recent searches, typo tolerance, one-screen onboarding.
- Session 6b: moving titles (marquee), Lighter animations switch, frame-stats script.
- Session 3: source presets (Best quality / Balanced / Custom).
- Session 5: full device check + §10 measurements.
- Phase 3; GitHub build + torrents (after-addons.md); desktop/web (desktop-and-web.md).
