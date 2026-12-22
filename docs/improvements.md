# Improvements backlog

Running list of bugs, rough edges and small features spotted while working. One line each:
**where** — what — why it matters — size (S < 1h, M = a few hours, L = a day+). Native or JS makes no difference until launch: each item gets its root-cause fix wherever that lives.
Started 2026-10-11 from a walk of the main screens.

## Bugs


### Video player

- **Perf** — measured on a Nothing Phone 2 (release build, temporary render counter) — S–M
  - Above 100% volume, each volume key press still redraws the player once
  - A server answering HTTP 429 while a film plays logs a NullPointerException or IllegalStateException in the extractor; playback recovers by itself. Seen on the TV, 2026-12-22
  - After a stall the player starts again with ~2 s buffered (`setBufferDurationsMs`, 2.5 s to start, 5 s after a stall), so on a slow line it stalls again within seconds
  - Other per-step state found (batch 8 item 7): the speed hold gesture sets React state per 0.25× step; `play()` / `pause()` / `handleEnd` always build a new state object (per tap, not per frame). Playback progress itself renders nothing: refs and shared values only

## UI / UX rough edges

- **Discover wheel (TV)** — changing rows shows grey tiles for a split second before the posters — S
- **Now Playing** — equalizer icon never shows "active" when a preset is on — S
- **Headers** — Settings uses a raw title (different inset from other tabs); Album/Artist use a centred bar with `chevron-left`, AlbumVideos/Search a left bar with `arrow-left`, PlayerDetail a floating chevron — M
- **Small features** — consider "Third-party licences" instead of "Open source licences" as the Settings label so nobody reads it as Glide being open source — S each
- **Album / Artist detail** — inline unmemoised song rows duplicating `TrackRow`; all re-render on every play/pause — S
