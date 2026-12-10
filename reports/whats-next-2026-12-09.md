# What's next (as of 2026-12-10) — read this when the owner asks "what's next"

Done 2026-12-10: TV check of search Down (works) and the film-page More panel (works). Owner approved
three board proposals and reported bugs; see docs/ux-overhaul.md §9 "Session 2026-12-10".

## Next, in order (owner, 2026-12-10)
1. Hold OK on TV (never worked: RN has no D-pad long press) — fix once in TvRemoteModule + Touchable.
2. TV film page Resume: ResumeButton with ring and time left; then a round Start over after it
   (film and series pages), as on the board.
3. TV Discover like the phone (board page 3): featured top, Continue watching, rows; darker others,
   1.12x grow, no blurred glow, grow kept on low-memory TVs.
4. More of the description where it fits (TV film/series pages, Discover top).
5. Discover rows: Down lands on a random poster — rows should take focus at the last-left or first item.
6. Cancel while the player loads: nothing focused on the title page afterwards.
7. Remote audio key opens the Audio panel. (Brightness/volume sliders dropped for now.)

## Needs the TV (only when the owner says so at that moment)
- Check the new TV Discover (phone-like) on the TV once built; hold OK; series page More.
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
