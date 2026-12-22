# Improvements backlog

Running list of bugs, rough edges and small features spotted while working. One line each:
**where** — what — why it matters — size (S < 1h, M = a few hours, L = a day+). Native or JS makes no difference until launch: each item gets its root-cause fix wherever that lives.
Started 2026-10-11 from a walk of the main screens.

## Bugs

- **AlbumVideos** (`AlbumVideosScreen.tsx:165-200`) — no pull-to-refresh — S

### Video player

- **Perf** — measured on a Nothing Phone 2 (release build, temporary render counter) — S–M
  - hardware volume keys re-render the whole player on every press (7–11 renders/s while held): the HUD show dispatches go through `useReducer`, which has no eager bail-out
  - Other per-step state found (batch 8 item 7): the speed hold gesture sets React state per 0.25× step; `play()` / `pause()` / `handleEnd` always build a new state object (per tap, not per frame). Playback progress itself renders nothing: refs and shared values only

## UI / UX rough edges

- **Now Playing** — equalizer icon never shows "active" when a preset is on — S
- **Music › A–Z scroller** — small letters with small targets, tap-only (no drag along the strip) — S
- **Headers** — Settings uses a raw title (different inset from other tabs); Album/Artist use a centred bar with `chevron-left`, AlbumVideos/Search a left bar with `arrow-left`, PlayerDetail a floating chevron — M
- **Wording** — "Play All" vs "Play all", "Song Options" in title case against sentence case elsewhere; Album/Artist have no primary action button — S
- **Settings** — "Reset to default" for subtitle appearance has no confirm; "Clear subtitle cache" says it was cleared even when it failed (`FileService.cleanSubtitleCache` swallows the error) — S
- **Small features** — re-tapping a tab scrolls to top; folder-scoped search from AlbumVideos; consider "Third-party licences" instead of "Open source licences" as the Settings label so nobody reads it as Glide being open source — S each
- **Folders** (`FoldersScreen.tsx:252-253`) — `onPress={() => handleAlbumPress(item)}` is a new closure per render, defeating the cards' `React.memo` (the VideoRow fix in `21dce13` never reached this screen) — S
- **Settings sliders** (`SettingsScreen.tsx:353, 453, 502`; `SubtitleControls.tsx:262, 310, 322`) — every drag frame writes the store and MMKV and re-renders the screen; commit on `onSlidingComplete` like `FontSizeSliderControl` — S
- **Album / Artist detail** — inline unmemoised song rows duplicating `TrackRow`; all re-render on every play/pause — S
