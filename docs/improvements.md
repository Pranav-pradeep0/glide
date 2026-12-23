# Improvements backlog

Running list of bugs, rough edges and small features spotted while working. One line each:
**where** — what — why it matters — size (S < 1h, M = a few hours, L = a day+). Native or JS makes no difference until launch: each item gets its root-cause fix wherever that lives.
Started 2026-10-11 from a walk of the main screens.

## Bugs


### Video player

- **Perf** — measured on a Nothing Phone 2 (release build, temporary render counter) — S–M
  - Above 100% volume, each volume key press still redraws the player once
  - A server answering HTTP 429 while a film plays logs a NullPointerException or IllegalStateException in the extractor; playback recovers by itself. Seen on the TV, 2026-12-22
  - Other per-step state found (batch 8 item 7): the speed hold gesture sets React state per 0.25× step; `play()` / `pause()` / `handleEnd` always build a new state object (per tap, not per frame). Playback progress itself renders nothing: refs and shared values only

## UI / UX rough edges

- **TV: Home and folder search** — Up from "Sort by" or Down from "Show as grid" skips the search box between them, and Up from "Search films and shows" lands on the grid button, not the box: Android's focus search compares centres, and the box is wide. The box is reached from the list. Belongs in the focus rebuild (`nextFocus` in `TvRemoteModule.kt`). Seen 2026-12-23 — S
- **TV: Discover wheel** — the big picture is black for about 1 s between titles, also for one shown moments before. The spec (`docs/ux-overhaul.md` §12.9) says it cross-fades. Filmed 2026-12-23, recording may have slowed it; measure first — S
- **Music: A–Z strip in a library of thousands** — with 3,205 songs the marker follows the finger, but the list is blank for the whole drag (1, 3 and 6 s drags filmed) and fills about 0.2 s after it stops. The strip scrolls natively at ~500 songs a second; the rows are drawn from JS, which can't keep up. With 205 songs it is fine. Real fix: while the finger moves faster than rows can be drawn, move the list in steps, only once the last step is on screen. That changes the approved motion, so ask the owner first. Seen on the phone 2026-12-23 — M
- **Film search with an addon that fails** — each of its rows says "Not responding · Retry", so one broken addon with many lists fills the screen and "Nothing found" never shows — S
- **Now Playing** — equalizer icon never shows "active" when a preset is on — S
- **Headers** — Settings uses a raw title (different inset from other tabs); Album/Artist use a centred bar with `chevron-left`, AlbumVideos/Search a left bar with `arrow-left`, PlayerDetail a floating chevron — M
- **Small features** — consider "Third-party licences" instead of "Open source licences" as the Settings label so nobody reads it as Glide being open source — S each
- **Album / Artist detail** — inline unmemoised song rows duplicating `TrackRow`; all re-render on every play/pause — S
