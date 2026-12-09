# Design best practices: skip/next overlays, series page, selection controls (2026-12-09)

Big streaming apps publish almost no specs; numbers from forums or reviews are marked as such.

## 1. Skip intro / Skip recap / Next episode overlays

**What the sources show**
- Netflix: "Skip Intro" sits **bottom right, just above the timeline**. It is a small single button, not a panel. At the end of a series or film the **credits shrink into a smaller window** with suggestions beside them, and picking the window makes it full screen again. Mid-series, a "Next Episode" button shows a **colour wipe across the button as the countdown** (about **5 s** per GCN). The original post-play countdown was **15 s**. With autoplay off, the button still shows but waits for a press.
- Prime Video: the skip icon shows for **about 5 s** (Phile-web). It has "Skip Credits / Watch Credits" buttons and a short countdown.
- Jellyfin Android TV: the prompt tells you to press **OK** to skip, then disappears after **8 s** or when you press **Back**.
- Plex: the button shows for **about 3 to 10 s** (users report 3–5, 8 and 10). After that it is **still there inside the controls** (press Up, then move to it). Users complain that it **vanishes before they reach the remote** and that it is a **"glaringly bright popup"**. They ask for a **dimmed, see-through** button instead of one that disappears.
- Apple (tvOS HIG): **do not move focus without the user doing something**. In full-screen video, presses should act on the content, not move focus around.
- Android TV layout: keep key items inside the **48 dp side / 27 dp top-bottom** safe margins (5%) on a 960×540 dp canvas.

**Recommendation for Glide**
1. **One small pill, bottom right**, its right edge on the 48 dp margin (phone: 16 dp), sitting just above where the timeline would be. Height **40 dp on TV**, 36 dp on phone. Label only ("Skip intro"), no icon panel. It should cover **under 3% of the picture**, not a card.
2. **Background:** dark see-through fill (**black at 50–60%**) with a 1 dp white border at 30–40%, white text. Keep text contrast at least **4.5:1** against the fill. This is the "dimmed, not bright" fix users ask for. Use blur only where the device can handle it cheaply. Skip it on low-memory TVs.
3. **Timing:** show it in full for **8 s**, then **fade to about 40% opacity** (keep it on screen, smaller is optional) until the segment ends. Do not remove it the way Plex does. When the controls open, it returns to full strength and becomes part of the controls row.
4. **TV remote:** when it appears with the controls hidden, **OK skips** (Jellyfin pattern). This is not stealing focus, because nothing else is focusable while the controls are hidden. **Back dismisses the pill** for this segment. It never exits playback while the pill is showing. D-pad left/right still seek as usual.
5. **Next episode:** do not cover the picture until the credits. At credits, show **one pill, "Next episode"**, bottom right, with the **countdown as a fill sweeping across the pill** (Netflix style), **10 s** by default (between the 5 s and 15 s that sources report). OK plays now, Back cancels and lets the credits run. Shrink the video to a corner only at the **end of the last episode / film**, where there is something to recommend.
6. Skip recap uses the same pill; never two at once.

Sources: [Netflix: origin of Skip Intro](https://about.netflix.com/news/looking-back-on-the-origin-of-skip-intro-five-years-later) · [Netflix help: credits shrink](https://help.netflix.com/en/node/114058) · [GCN: Next Episode colour wipe ~5 s](https://gcn.com/5-second-color-wipe-sweeps-across/20677/) · [TechCrunch: post-play 15 s (2012)](https://techcrunch.com/2012/08/15/netflix-post-play/) · [Slashfilm: bottom-right placement](https://www.slashfilm.com/549918/netflix-skip-intro-option/) · [Phile-web: Prime skip ~5 s](https://www.phileweb.com/news/d-av/202312/11/59459.html) · [Cord Cutters: Prime Skip/Watch Credits](https://cordcuttersnews.com/amazon-prime-video-app-update-gives-users-more-control-over-how-they-watch-tv/) · [Jellyfin Android TV 0.18: OK to skip, 8 s, Back](https://jellyfin.org/posts/androidtv-v0.18.0/) · [Plex forum: button disappears too quickly](https://forums.plex.tv/t/end-credits-button-disappears-way-too-quickly/836152) · [Plex forum: new TV app feedback (bright popup)](https://forums.plex.tv/t/new-tv-app-feedback/941835) · [Apple HIG: focus and selection](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection) · [Android TV layouts](https://developer.android.com/design/ui/tv/guides/styles/layouts)

## 2. TV series page (seasons + episodes)

**What the sources show**
- Apple TV app: a **season selector sits above one horizontal row of episodes**. Picking a season jumps to that season's episode 1.
- Netflix TV: a **"Season N" label/selector above a row of episode stills**, reached via "More episodes". Older and third-party descriptions mention seasons listed on the left with episodes on the right. Not officially documented.
- Plex (2025–26): changed the season screen to a **vertical episode list** and added a menu for switching seasons. Users of the TV app complain that **all seasons sit in one row**: season 10 takes **10 presses**, and "jumping to the end doesn't help with 20+ seasons". They want the **first tile to be episode 1**, not a "play all" tile, and dislike episodes that are not focused being hard to read.
- Android TV templates: **Content details** (title, metadata, description, actions, then rows) and **two-pane "Compilation"** (details left, items right). Focus should follow the reading order and **not bounce between panels**. Android TV tabs **can scroll and have no limit**. When you move between tabs, the content below slides with them.

**Recommendation for Glide**
1. **Top:** artwork, title, one primary button worded **"Resume S1 E2 · 6 min left"**, or **"Play S1 E1"** when the show is not started. This gets **0 presses** to the most likely action (initial focus).
2. **Seasons:** a **tab/pill row** when there are **8 or fewer** seasons. Above 8, show a **single "Season 3 ▾" button** that opens a vertical list (D-pad up/down, about 6 rows per screen). This gets any of 20+ seasons in about 2 to 4 presses instead of up to 20. Selection follows the season that is **focused** in the row (like tvOS segments), so no extra OK is needed. Default to the season of the resume episode.
3. **Episodes on TV:** **one horizontal row of 16:9 stills** (about **196–268 dp** wide, the 4- or 3-card widths from the Android TV grid). Show the **focused episode's description in one fixed area** (2–3 lines) above or beside the row, not inside each card. The row opens **on the next unwatched episode**, not E1. With 100+ episodes, page with **long press / fast scroll** and show "E 47 / 120".
4. **Phone:** a **vertical list** (120 dp thumbnail, title, 2-line description) under the season control; handles long seasons for free.
5. **Watched state:** a **3–4 dp progress bar** along the bottom of the still for episodes you have started, a **check mark** on watched ones, and a "6 min left" caption on the resume one. Do not dim watched episodes too much, because their text must stay at least 4.5:1.

Sources: [Apple support: TV shows in the Apple TV app](https://support.apple.com/en-gu/guide/tv/atvb314f957c/15.0/tvos) · [Apple community: season selector above episode row](https://discussions-jp-prz.apple.com/thread/254987025) · [Techwiser: Netflix "More episodes"](https://techwiser.com/how-to-change-seasons-or-episodes-on-netflix/) · [Plex beta release notes (vertical episode list, season menu)](https://forums.plex.tv/t/plex-for-mobile-tvs-android-ios-android-tv-tvos-beta-release-notes/912796) · [Plex forum: new TV app feedback](https://forums.plex.tv/t/new-tv-app-feedback/941835) · [Android TV layouts and templates](https://developer.android.com/design/ui/tv/guides/styles/layouts) · [Android TV tabs](https://developer.android.com/design/ui/tv/guides/components/tabs)

## 3. Selection controls (segmented, chips, dropdown)

**What the sources show**
- Material 3 (Android docs): segmented buttons are for **2 to 5 options**. For **more than 5**, or more complex choices, **use chips**.
- Apple HIG: **at most about 5 segments on phone** and **5 to 7 on wide screens**. Use the same width for each segment, and text only or icons only. On **tvOS, a segment becomes selected when focus lands on it**, so **keep other focusable items away** from it. On filtering screens, consider a **split view** instead.
- Design systems: chips for a few visible quick filters. **Beyond about 8 chips, use a dropdown** (UX4G). Put rarely used filters behind "Show all filters" (Visa).
- Android TV focus system: focus is shown by **scale (1.025, 1.05 or 1.1×)**, border/outline, glow (2–32 dp) or a colour change. "Selected" is a **separate state** in the state grid, and a chip can be selected and focused at the same time. TV filter chips draw a **border when focused and selected**.
- tvOS: up to 5 distinct states (unfocused, focused, highlighted, selected, unavailable). **Focused** = larger, raised, solid white with dark text. **Selected** = normal size, low shadow.
- WCAG: text **4.5:1**, controls and the selected indicator **3:1** (1.4.11). Focus indicator at least a **2 px outline** with **3:1** change between focused and unfocused (2.4.13). Touch targets at least **24×24 px** (2.5.8), with 44–48 dp the norm on phones.

**Recommendation for Glide**
1. **2 to 4 short options:** segmented/pill bar. **5 to 8:** a chip row that scrolls sideways. **More than 8, or a list that grows (addons):** a **dropdown button**.
2. **"All addons ▾" in the search results header is a sound, known pattern** (a single-choice filter over a growing list). About **1 press to open, 2 to 3 to choose** on TV; it doesn't push results down and its label shows the current choice. Open it as a **side panel or menu** with results visible behind.
3. **Selected on dark backgrounds:** a **filled pill** (accent or light surface, at least 3:1 against the bar) with a **check mark**, so colour is not the only signal. Unselected: outline or a 10–15% white fill, with text at 4.5:1.
4. **TV focus must look different from selected:** focus = **scale 1.05×** plus a **2–3 dp white outline** (or a white fill with dark text, as on tvOS). Selected = filled with a check, no scale. A focused + selected item shows **both** (filled + outline + scale). Never show focus by colour change alone.
5. On TV, a segmented control that **selects on focus** must not sit right next to other focusable items. Leave at least one row of space, or make it **select on OK** and say so with the focus state.

Sources: [Android: segmented button (2–5, else chips)](https://developer.android.com/develop/ui/compose/components/segmented-button) · [Apple HIG: segmented controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls) · [Apple HIG: focus and selection](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection) · [Android TV focus system](https://developer.android.com/design/ui/tv/guides/styles/focus-system) · [TV FilterChipDefaults](https://developer.android.com/reference/kotlin/androidx/tv/material3/FilterChipDefaults) · [UX4G chip group (8 max)](https://ux4g.gov.in/components/chip-group) · [Visa filters pattern](https://design.visa.com/patterns/filters) · [WCAG 2.4.13 Focus Appearance](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html) · [WCAG 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) · [WCAG 2.5.8 Target Size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
