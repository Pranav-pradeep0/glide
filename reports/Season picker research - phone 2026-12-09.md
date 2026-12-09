# Season picker research: phones (2026-12-09)

**[S]** = a linked source backs it. **[O]** = my own knowledge of the apps, not confirmed by a source; check against a phone screenshot before building. Sources rarely describe this control's looks, so most visual details are [O].

## Per app

**Netflix**
- **Season control:**
  - [S] A "Season" drop-down button on the title page, under "Episodes & info" ([TechWiser, Jan 2023](https://techwiser.com/how-to-change-seasons-or-episodes-on-netflix/)).
  - [S] Netflix's accessibility notes (Android, Nov 2021) say "Changed season selector to a button on the title details page" ([Netflix help](https://help.netflix.com/en/node/119359)).
  - [O] It sits under a tab row (Episodes | Collection / More Like This | Trailers & More). A red bar on the top edge marks the chosen tab.
  - [O] The button reads "Season 2 ▾": white text on a dark-grey rounded rectangle, left-aligned.
  - [O] Tapping it opens a full-screen dark overlay with the seasons in a centred vertical list. The chosen season is white, bold and larger; the others are grey. A round white X button closes it, bottom centre.
- **Episodes:**
  - [O] A vertical list. Each row has a 16:9 thumbnail on the left with a play icon, "1. Title" and the length ("52m") beside it, and a download icon on the far right. A grey description runs below, full width. A red progress bar sits under the thumbnail.
  - [S] iOS added a whole-season download button ([PhoneArena](https://www.phonearena.com/news/netflix-iphone-season-download-button_id167122)).
- **Many seasons:** [O] The overlay scrolls; split shows list "Part 1/2" or "Volume".

**Disney+**
- [S] The 2025 redesign changed the home screen, not the series page ([Disney+](https://www.disneyplus.com/explore/articles/disney-plus-app-redesign-new-features), [9to5Mac Oct 2025](https://9to5mac.com/2025/10/02/disney-reveals-app-redesign-coming-soon-to-ios-and-tvos/)).
- [O] Tabs: Episodes | Suggested | Extras | Details. A "Season 1 ▾" drop-down sits at the top of Episodes.
- [O] Episode rows: thumbnail left, number and title, length, download icon, description, progress bar.
- **Uncertain:** whether the season list opens full screen or as a menu.

**Prime Video**
- [S] Season download and per-episode download icons are in the episode list ([Prime Video help](https://www.primevideo.com/help/video/download-titles)).
- [O] A "Season 1 ▾" drop-down sits near the title, above the Episodes | Related | Details tabs. Each season is its own page in Amazon's catalogue, so the drop-down switches pages.
- [O] Episode rows: thumbnail left, "Episode 1 · title", date, length, download icon, description, progress bar.
- **Uncertain:** whether the list opens as a bottom sheet or a full-screen list.

**HBO Max**
- [S] The help centre says to choose a season number, then browse that season on the Episodes tab (search snippet of [Missing episode](https://help.hbomax.com/us-en/answer/detail/000002561); the page redirects outside supported countries).
- [S] It lists every episode by season and episode, which critics say suits reality TV badly ([Tom's Guide](https://www.tomsguide.com/opinion/i-like-max-but-its-missing-one-obvious-feature-for-discovery-plus-shows)).
- [O] "Season 1 ▾" drop-down. **Uncertain:** its exact look.

**Apple TV app (iPhone)**
- [S] Episodes run in one horizontal row you swipe ([Gadget Hacks, 2019](https://ios.gadgethacks.com/news/all-new-apple-tv-features-ios-12-3-for-iphone-0195313/)).
- [S] A season selector sits above the row and jumps to episode 1 of the chosen season ([Apple Community](https://discussions-jp-prz.apple.com/thread/254987025); describes Apple TV boxes).
- [O] Seasons are text tabs ("Season 1  Season 2 …"); the chosen one is brighter or bold. This is the main exception to the drop-down.

**Hulu**
- [S] Users asked Plex for a season drop-down "like Hulu" ([Plex forum 2020](https://forums.plex.tv/t/drop-down-menu-for-seasons-instead-of-banners/638955)).

**Paramount+**
- [S] A season drop-down. iPad users reported it not responding (2025) ([Apple Community](https://discussions-jp-prz.apple.com/thread/256123884), [AskTech](https://www.asktech.support/software/sx6ej-trying-watch-survivor-ipad-will-not.html)).

**Peacock**
- **Phone control unknown.** [S] Help pages describe only the TV layout: seasons on the left, episodes on the right ([Xfinity](https://www.xfinity.com/support/articles/peacock-app-overview)).

**YouTube**
- [S] "Shows" with seasons and episodes launched July 2026 for partner creators. The press said it "looks nearly identical to browsing a series on Netflix" ([Dexerto](https://www.dexerto.com/youtube/youtube-unveils-new-season-and-episode-playlist-feature-and-it-looks-just-like-netflix-3385113/), [YouTube help](https://support.google.com/youtube/answer/16590581)).
- No source describes the control.

**Crunchyroll**
- [S] A season drop-down. Old complaints say it was cluttered when each dub counted as a season (Spy x Family showed "nine seasons"). That was fixed in Jan 2023 by moving language into the player ([Epicstream](https://epicstream.com/article/crunchyroll-fixes-its-seasons-interface)).
- [O] The list opens as a bottom sheet with names like "S1: Title".
- **Many seasons:** cours and dubs make long lists.

**Plex**
- [S] The classic design uses season poster cards, then a season page.
- [S] Users have long asked for a "Netflix-style season selector (drop down list)" ([2023](https://forums.plex.tv/t/netflix-style-season-selector-drop-down-list-or-maybe-similar-one-to-amazon-prime/840233)).
- [S] The new mobile app (Apr 2025) "Added menus to the season and episode screens for switching between seasons" and a "vertical episode list style" ([release notes](https://forums.plex.tv/t/plex-for-mobile-tvs-android-ios-android-tv-tvos-beta-release-notes/912796)).
- [S] In the season drop-down, shows with more than 20 seasons lost their last seasons (Dec 2024) ([forum](https://forums.plex.tv/t/tv-show-on-discover-seasons-missing-from-season-dropdown/899271)).

**Jellyfin**
- [S] Season cover cards; you pick a season, then an episode.
- [S] A 2025 request for a drop-down was declined: "no setting or CSS" can change it ([forum](https://forum.jellyfin.org/t-new-season-view)).

**Stremio**
- [S] From the source code: a season drop-down (a multi-select menu) between ‹ previous and › next arrow buttons ([SeasonsBar.tsx](https://github.com/Stremio/stremio-web/blob/development/src/components/SeasonPicker/SeasonsBar.tsx)).

**Nuvio**
- [S] From the source code: a "Seasons" heading over a horizontal row of season posters (the default). A toggle switches it to a row of text chips.
- [S] The chosen chip gets a filled, semi-transparent background and bold white text. The selector is hidden when a show has one season.
- [S] Episodes show as a horizontal card row by default, with a vertical list as an option. Cards carry a progress bar and a watched badge ([DetailSeriesContent.kt](https://github.com/NuvioMedia/NuvioMobile/blob/main/composeApp/src/commonMain/kotlin/com/nuvio/app/features/details/components/DetailSeriesContent.kt)).

## Conclusion: the most familiar pattern

**A "Season N ▾" drop-down button above a vertical episode list, usually under an "Episodes" tab.**
- **Where it shows up:**
  - [S] Netflix, Paramount+, Crunchyroll, Stremio and the new Plex.
  - [S/O] HBO Max, Hulu, Prime Video and Disney+.
  - Users of poster-based apps (Plex, Jellyfin, Infuse) keep asking for it by name ("like you see on pretty much every other streaming platform").
- **The exceptions:**
  - Apple TV: text tabs and a horizontal episode row.
  - Nuvio: poster or chip row.
  - Jellyfin and old Plex: poster cards.

**Netflix's version is the reference** (all visual details [O], check against a screenshot):
- **Button:**
  - Left-aligned under the tab row. The red bar marks the Episodes tab, not the button.
  - About 32–36 dp tall, with a small corner radius (~4 dp).
  - Fill is dark grey (roughly #2F2F2F, or white at ~15% on black), with no border.
  - Text is white semibold ~15 sp, "Season 1", then a small white chevron-down.
  - On some titles the season download icon sits on the same line.
- **What opens:**
  - A full-screen overlay: near-black (~90%) over the page.
  - The season names are stacked and centred horizontally, with about 24 dp between rows. The list scrolls when there are many seasons.
  - A round white button with a black X closes it, pinned bottom centre. Tapping a name selects it and closes the overlay.
- **How the chosen season shows:**
  - In white, bold and slightly larger.
  - The others are mid-grey, regular weight.
  - No checkmark or radio dot.
- **After choosing:** the list below swaps to that season.

Netflix is the reference because it is the largest app and its picker is the one others get compared to ([Plex forum](https://forums.plex.tv/t/netflix-style-season-selector-drop-down-list-or-maybe-similar-one-to-amazon-prime/840233), [Dexerto](https://www.dexerto.com/youtube/youtube-unveils-new-season-and-episode-playlist-feature-and-it-looks-just-like-netflix-3385113/)).
