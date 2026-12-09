# Where the lists and selection rule applies (audit, 2026-12-09)

Read-only audit of `src/` against the approved rule (docs/ux-overhaul.md, "Decided 2026-12-08":
pill bar = solid strip #2A2A2E, chosen white pill with black words, 40 px / 15 px; over five options
or long words, a chip row in the same colours; lists: chosen row = tick + bold + faint grey fill,
Off first; TV: white only where the remote is, chosen pill #4A4A50 bold, panels open on the ticked
row) and the "All addons ▾" button.

## Shared parts (`components/ui/index.tsx`), most screens follow from these
- `Segmented` :438-481 — track `colors.fill` (8%/10% white), chosen white pill; TV off-player chosen
  `fillStrong` bold; ~42 tall, 13.5 px words; changes on OK only. → pill bar: #2A2A2E, 40, 15 px,
  TV chosen #4A4A50, chooses as the remote moves.
- `Chip` :375-420 — unchosen `fill`, chosen white; TV chosen `fillStrong` bold; 34 tall. → chip row colours.
- Both gate the grey TV look on `IS_TV && !onPlayer` (:389, :446): in the TV player the chosen one is
  white. Rule: #4A4A50 everywhere on TV.
- `ListRow` :611-676 — chosen = trailing `primary` tick only; `preferFocus` on the chosen row (good).
  → add bold + faint grey fill; must differ from `ListGroup inset`'s `fill` (:567).
- `SortButton` :914-950 — "Recent ▾" opening a sheet of ticked rows: the addon button's pattern.
- `focus.ts` / `Touchable` — TV focus solid white: already matches.
- `theme/colors.ts:49-50, 69-70` — no token for #2A2A2E / #4A4A50 yet.

## Sources
- `SourceSheet.tsx:471-500` — hand-made text tabs (underline) for quality → pill bar (≤5) / chip row
  (All + up to five levels can make six; `play.ts:403`). Already hides empty qualities.
- `SourceSheet.tsx:207-221` — header (Refresh, Data saver): the "All addons ▾" button goes here.
  Data saver track hard-codes `#161618` / 0.16 (:390).
- `SourceSheet.tsx:288-296` — failed addons as a "Not answering · Retry" section; approved words
  "Not responding", inside the Addons list.
- `TitleScreen.tsx:367` — inline list on the film page sits on black.

## Title, Discover, search
- `TitleScreen.tsx:398-402` — season Chips → pill bar ≤5, chip row above.
- `DiscoverScreen.tsx:154-158` — type Chips (All/Movies/Series…) → pill bar.
- `CatalogScreen.tsx:86-91` — genre Chips → chip row.
- `DiscoverSearchScreen.tsx` — no filters; rows per catalogue labelled by addon; failures "Couldn't
  load" + Retry (`Posters.tsx:139`); no searchable addon → EmptyState "None of your addons can search
  films and shows" + Manage addons (:59-62, :174, :186).
- `SearchScreen.tsx` (local) — none.

## Player
- `TrackSelector.tsx:693-700` — Segmented (Built-in/Addons/Files/Online; Tracks/Effects) → pill bar.
- `TrackSelector.tsx:507-590` — track rows: title first, language only as caption → language first,
  details on grey line; Off first already (:581).
- `TrackSelector.tsx:866-873` — subtitle-search language chips (~15) → chip row (or ticked list).
- `TrackSelector.tsx:729-736`, `NowPlayingScreen.tsx:753-764` — EQ presets wrapped chips → chip row.
- `QuickSettingsPanel.tsx` — speed six chips + TV stepper (:208-218) → chip row; enhancement
  (:287-295) and haptics (:339-347) three chips → pill bar; Display/Sleep/Shake ListRows (:387-430)
  → ticked list.
- `PlaylistPanel.tsx:78`, `ChapterPanel.tsx:58,141`, `BookmarkPanel.tsx:57,188` — own rows,
  current item in `primary` → ticked list style.
- `PlayerMessages.tsx:340`, `PlayerControls.tsx:455,693`, `SidePanel.tsx:188/196` — none.

## Settings
- `SettingsScreen.tsx` Theme Segmented (:408-414) → pill bar; Shake action five long chips
  (:460-468) → chip row; Haptic style (:506-513), Font (:543-549), Subtitle style (:588-594) →
  pill bar; colour swatches (:562-580) → none; Audio language sheet (:691-738) → ticked list;
  Folders on Home (:742-830) multi-select ticks.
- `AddonsScreen.tsx:162-185` Recommended language → ticked list.

## Home, Recents, Music, Telegram
- `RecentsScreen.tsx:260` Videos/Music Segmented (phone, follows swipe) → pill bar; :174 SortButton.
- `FoldersScreen.tsx:277`, `AlbumVideosScreen.tsx:176`, `MusicScreen.tsx:477` SortButtons → ticked sheet.
- `MusicScreen.tsx:609-631` five tab chips with counts → chip row.
- `TelegramScreen.tsx:350-367` folder chips (variable count) → chip row.
- `NowPlayingScreen.tsx:73-93` sleep timer → ticked list.
- Network, Onboarding, AddonDetail, AddAddonSheet pills (:291, not tappable), RootNavigator → none.

## Open questions
1. Settings' wrapped chips (`chipFill`): keep wrapped, or one scrolling row?
2. Pill bar inside the player (on `playerColors.card`): does #2A2A2E still stand out?
3. Choose-as-you-move where each move loads (Discover types, Telegram folders, seasons).
4. Addon button on search (see recommendation in docs).
5. "Not responding" vs "Couldn't load" for the same failure.
6. Chapters/bookmarks/playlist "now playing" mark: same tick + bold + fill?
7. Multi-select ticks: same fill?
8. EQ presets and subtitle-search languages: chips or ticked list?
9. Speed on TV: chip row or ticked list?
