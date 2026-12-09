# Season picker on TV: what the big apps do (research, 2026-12-09)

How to read this: **[S]** = stated by a linked source. **[U]** = from general knowledge of the apps, not confirmed by a source found today; check on a device before relying on it. Write-ups of TV series pages are thin; redesign coverage (Netflix 2025, Prime 2024) is about home screens.

## Per app

**Netflix (TV)**
- [S] In the episodes view, "on the left side, you'll see a list of seasons. On the right side, you'll see the episodes" ([TabletMonkeys, Jan 2024](https://tabletmonkeys.com/how-to-easily-switch-seasons-or-episodes-on-netflix/)).
- [S] The title screen shows each episode's description and a progress bar (2013 source, layout since redone) ([TechCrunch](https://techcrunch.com/?p=913883)).
- [S] The May 2025 redesign covered the home screen, not series pages ([Tudum](https://www.netflix.com/tudum/articles/netflix-new-tv-layout)).
- [U] The season list is a vertical text column. Up/Down changes the season and the episodes on the right change at once. Right moves into a vertical list of episodes, each with a still, title, runtime and a 2–3 line synopsis; partly watched episodes show a red bar. The chosen season is bright white; other seasons are dimmed grey. Top of the page: backdrop, title logo, a white "Resume" or "Play" button, with the episode label ("S2:E3") nearby.

**Peacock (TV)**
- [S] "The show's number of seasons will appear on the left-hand side … the episodes in the season appearing on the right-hand side. Use the arrow buttons to go to an episode and press OK" ([Xfinity help, undated](https://www.xfinity.com/support/articles/peacock-app-overview)).
- [S] Home tiles offer "Watch"/"Resume" and "More Episodes" ([Streamable, 2023](https://thestreamable.com/peacock-introduces-new-features-to-make-it-easier-to-get-back-to-watching-your-favorite-shows-and-movies)).

**Disney+**
- [S] A title page has the tabs Episodes, Suggested, Extras and Details; series open on Episodes ([AFB, 2021, iOS](https://afb.org/aw/22/4/17490), [Pocket-lint](https://www.pocket-lint.com/disney-plus-extras-features-collections/)).
- [S] A 2025 review calls the details page "simple to navigate, with ease of moving between seasons" ([Streamable, Jul 2025](https://thestreamable.com/disney-plus-user-interface-review)).
- [U] On TV the seasons sit as a row of text tabs ("Season 1  Season 2 …") above a horizontal row of episode stills. The chosen season is white and underlined.

**HBO Max (Fire TV)**
- [S] The in-player Episodes carousel is horizontal; "press down from the Episodes carousel" to reach the seasons ([Streamable, Jul 2025](https://thestreamable.com/hbo-max-user-interface-review)).
- [S] On the Episodes tab you choose a season number, then browse that season's episodes (HBO Max help, quoted in search results; the page redirects outside the US).

**Prime Video**
- [S] "A drop down menu directly under the title … from which you can select the season" ([Amazon forum, 2020](https://www.amazonforum.com/s/question/0D54P00007dqmmHSAQ/how-can-i-see-the-episodes-for-a-season)).
- [U] Series pages have the tabs Episodes, Related and More details, with a "Season N" selector that opens a list.

**Apple TV app (tvOS)**
- [S] "Select an episode, or select a season, then browse episodes" ([Apple guide](https://support.apple.com/en-gu/guide/tv/atvb314f957c/15.0/tvos)).
- [S] A user describes a season selector above a single horizontal episode row ([Apple Community](https://discussions.apple.com/thread/254987025)).
- [U] The main button reads "Play S1, E1" or "Resume S2, E4". Seasons are text tabs; moving focus onto a tab switches the episode row.

**Hulu**
- [S] On Android TV the show page has an "Episodes" section at the bottom ([Google TV Community](https://support.google.com/googletv/thread/212207578)).
- [S] Choosing a show on the home screen starts playback; the details page is reached through Info ([Streamable, Jun 2025](https://thestreamable.com/hulu-user-interface-review)).

**Paramount+, YouTube:** no source describes their season control. YouTube shows are "organized by seasons and episodes" ([Lowpass, Oct 2025](https://www.lowpass.cc/p/youtube-tv-app-shows-immersive-previews)).

**Google TV details pages**
- [S] The July 2025 redesign brought a larger banner, a centred header, new buttons and colour taken from the artwork ([Android Authority](https://www.androidauthority.com/google-tv-material-3-expressive-partial-rollout-3577125)).
- No source found for its season control.

**Plex (2026 app)**
- [S] "ALL seasons of a long running show are in a single row." Reaching season 10 takes ten Right presses, and users ask for the row to wrap as it used to ([Plex forum, Aug 2026](https://forums.plex.tv/t/new-tv-app-feedback/941835)).
- [S] Users dislike a "Season" play-all card placed before episode 1 (same thread).
- [S] The older Android TV app had a "textual top row with Seasons" ([Emby forum, 2022](https://emby.media/community/topic/106843-seasons-row-in-episode-detail-view)).

**Jellyfin Android TV**
- [S] The series page lists seasons. Picking one opens a separate season page, and you "have to go back" to change season, which users call tedious ([forum, Oct 2025](https://forum.jellyfin.org/t-tv-season-selection-when-browsing-seasons)).
- [S] Version 0.20 (Nov 2026) added buttons to move between a series and its seasons ([release notes](https://jellyfin.org/posts/androidtv-v0.20.0)).

**Stremio, Crunchyroll, Kodi:** no usable source on layout. [S] Stremio can jump from Library straight to an episode's streams ([bug #1861](https://github.com/Stremio/stremio-bugs/issues/1861)). [U] Stremio and Crunchyroll use a "Season" dropdown above a vertical episode list.

## Handling many seasons and Specials

- Sources show only the pain: a long sideways row costs one Right press per season (Plex); a separate season page forces Back (Jellyfin).
- [U] A vertical season list scrolls, so 20–30 seasons stay one press each.
- [U] Specials usually come last as "Specials" (Plex, Jellyfin, Apple) or are left out (Netflix).

## Conclusion: the most familiar pattern, and the best for a remote

**Two patterns are common:**
- A **season column on the left with episodes on the right**: Netflix, Peacock.
- **Season text tabs above a sideways row of episode stills**: Apple TV, Disney+, Max, old Plex.

**Netflix's layout is the most widely recognised, and it suits a remote best:**
- Up/Down changes season.
- Right goes into the episodes; Left comes back.
- A long list of 30 seasons scrolls without cost.
- The two directions never compete (the tab layout uses Right both for moving across seasons and, from the episode row, for moving across episodes).
- Plex's 2026 complaints are exactly the problem of the sideways layout.

**Layout details to copy (1080p, dark page):**
- **Top of the page:** full-bleed backdrop, darkened toward the bottom-left. Title logo top-left, then a line of year · rating · seasons count, then a 2–3 line synopsis.
- **Main button:** "Resume S2:E4" (or "Play S1:E1"), focused when the page opens. Then secondary buttons (Watchlist, Trailer).
- **Season column:** on the left, about 20–25% of the width.
  - Labels "Season 1 … Season 12, Specials" at body size (~26–28 px; 24 px is the TV minimum ([Smashing, 2025](https://smashingmagazine.com/2025/09/designing-tv-principles-patterns-practical-guidance/))).
  - Use one style per state:
    - **Chosen, not focused:** white, semibold, with a short accent bar on its left edge.
    - **Other seasons:** about 55–60% white, regular weight.
    - **Focused:** a filled light pill (near-white background, dark text) or a clear border with a slight scale. Smashing lists scale, inverted colours and a border as the standard focus styles.
  - Avoid pure white on large areas.
  - Moving focus onto a season switches the episodes **immediately**; there is no OK press to confirm.
  - On entry, start on the season of the next episode to watch.
- **Episodes:** on the right, a vertical list. Each row has:
  - a 16:9 still about 280 px wide;
  - "3. Title" and the runtime;
  - a 2-line synopsis (shown in full only on the focused row);
  - a thin progress bar under the still, and a tick when watched.
- **Moving between them:** Left from any episode returns to the chosen season, not to the top. Back moves focus to the Resume button.

**Uncertainty:** the exact Netflix visuals (vertical episode list, colour of the chosen season, instant switching) are from memory [U]. Check them on a TV before building.
