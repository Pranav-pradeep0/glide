# Missed / unbuilt work, audit of 2026-12-09 (plans vs code)

> **History.** Much of this was built since. What is open now: `docs/status.md`.

Many sessions were built without ticking their box; the boxes undercount.

## Bugs / broken promises (fix first)
- "Save for later" titles are deleted once history passes 500 (`videoHistoryStore.ts` prune) — cleanup review bug #2.
- "Child already has a parent" crash still open (cleanup review).
- First-run Discover screen can never show: the tab exists only when an addon has rows (RootNavigator.tsx `discoverShown`).
- That screen promises "hide Discover in Settings › Addons": no such switch.
- release-notes/4.0.0.txt says Discover appears "once an addon has something to show"; plan says Discover from day one.
- docs/android-tv.md Status still describes the old focus ring.

## Loading placeholders (§12.3.1, never finished)
- Missing: 300 ms delay + 120 ms fade (fast loads flash grey), one shared pulse clock.
- Wrong shape: See all is one row, not a grid (CatalogScreen.tsx); Discover loading is one row, plan says 3 rows with headers.
- None at all: title page (film/series), opened folder (full-screen Loader), album, artist, recent music.

## Partly built
- Phase 0: built, boxes unticked; missing image fadeDuration 0; TV jank 14–22% vs ≤5% target.
- Session 4: no "can't play torrents" line on Play build, no Show all on "Nothing in {genre}", 4 font sizes 9/10 left, no text cue on spinners.
- Session 6: no brightness/volume sliders in Playback panel, no remote audio key, "Colour" vs "Color".
- Session 3 / §12.8.2: no "Didn't play" dimming, no probing before recommending.
- §12.8.1: list rows don't grow ~6% on TV focus. §12.8.9: no "Matches this video", Original/Dubbed.
- No More button (Start over, Mark watched, Remove) on title pages/cards.
- Session 2: "Keeps buffering" prompt never seen on TV; speed check unfinished.

## Not started
- Session 6b: moving titles (marquee), Lighter animations switch, frame-stats script.
- Session 7: subtitle auto-sync on addon plays (gated off for network streams), caption style, per-show audio/subs memory, second audio language, forced-only subs.
- Session 8: profiles, PIN, kids, private play.
- Session 9: Android TV home-screen Watch Next row, random episode, next-episode sources during credits, focus restore.
- Session 10: sticky Settings chips, two-level TV Settings, recent searches, typo tolerance, one-screen onboarding.
- Session 3: source presets (Best quality / Balanced / Custom); only Data saver exists.
- Session 5: full device check + §10 measurements.
- Phase 3; after-addons.md GitHub build/torrents; desktop-and-web.md.

## Owner decisions open
- TV Discover A or B; word list (board page 5).
- Away-decisions to confirm (TV Recents sort, Specials first, film Recap, no TV Recap, bookmark delete, white player focus, Up next wait, second connection).
- Dead Recommended rows; credits line; Continue watching spacing; year on Recents rows; Resume line changing while loading.
- 10-bit wording; §11 questions 1–4; cleanup review picks; desktop-and-web §6; after-addons §6.
