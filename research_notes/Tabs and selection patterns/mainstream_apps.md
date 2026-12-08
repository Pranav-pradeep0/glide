# Tabs, filters and single-choice pickers in mainstream streaming apps (phone and TV)

Research date: 2026-12-08. About 20 searches and fetches. Official help pages describe how to *open* pickers but almost never how the selected item *looks*. Mobbin, Screenlane and screenshot galleries were not reachable. So most visual details (checkmark vs radio, focus fill) remain **undocumented** and are listed under Inferences or Gaps.

## Q1. In-player subtitle and audio picker: one combined panel or separate menus?

### Takeaway
There are two families. Netflix, Disney+ and Prime Video use one combined "Audio & Subtitles" (or "Subtitles and Audio") entry. Apple TV app uses separate Subtitles and Audio buttons on iPhone, TV and Mac. None of the official sources I found describes the column layout or the selection marker. Netflix's "two side-by-side columns" layout is widely known but was **not confirmed by any source I could retrieve**.

### Cited Findings
- **Netflix (all devices):** during playback you tap/click the screen, or press up/down on a TV remote (swipe up on Apple TV). You then pick "Audio & Subtitles", which sits at the top or bottom of the screen with an icon — [Netflix Help 372](https://help.netflix.com/en/node/372)
- **Netflix TV:** "On TVs, language options may appear at the bottom without the icon." You choose from the languages shown, or pick **"Other"** for the full list. So the TV has a short inline row of common choices plus an overflow to the full picker — [Netflix Help 372](https://help.netflix.com/en/node/372)
- **Netflix on Sony Android TVs:** the layout depends on the app version. The latest version has "Audio & Subtitles" in an options panel. Older versions used a separate subtitle/CC button — [Sony support](https://www.sony.co.uk/electronics/support/televisions-projectors-lcd-tvs-android-/kd-49xd8099/articles/00101157) (as summarised in search results; not fetched directly)
- **Netflix Tudum** calls it the "Audio and Subtitles" menu "on the bottom of the screen" — [Tudum audio settings](https://www.netflix.com/tudum/articles/netflix-audio-settings) (search snippet)
- **Disney+:** a single Audio-and-Subtitles icon at the **top-right** of the player. Audio options are listed **on the left** (per Android Authority, quoted in search results), which implies a two-column panel with subtitles on the right — [Android Authority](https://androidauthority.com/change-language-disney-plus-3142163) (snippet only; a direct fetch returned unrelated content); [Disney+ help](https://help.disneyplus.com/en-GB/article/disneyplus-en-es-video-language)
- **Disney+:** the last-used settings carry over to the next title — [Digital Trends](https://www.digitaltrends.com/movies/how-to-change-the-language-on-disney-plus/) (snippet)
- **Prime Video:** one speech-bubble "Subtitles" / closed-caption icon opens a menu holding both Subtitles (language or Off) and Audio. "You may see two separate options on some platforms", so on some devices it is a combined panel and on others separate entries. On web, the same menu also holds "Subtitle Settings" — [Amazon help: audio tracks](https://digprjsurvey.amazon.com/csad/help/node/GCLGRJE9934K282F); [Amazon help: subtitles on connected devices](https://digprjsurvey.amazon.com/csad/help/node/GYSDCV5YBV4UWQ56); [Android Authority](https://www.androidauthority.com/amazon-prime-subtitles-1012675/) (snippet; fetch blocked with 403)
- **Apple TV app:** subtitles and audio are **separate buttons**.
  - *TV:* swipe up, choose the Subtitles button (turn on, then "Languages" or "Style"), or choose the separate Audio button.
  - *iPhone/iPad/Android:* a Subtitles button, plus a separate Languages button for audio.
  - *Mac/web:* a Subtitles button and an Audio button.
  - *Vision Pro:* both sit under "More Controls".
  - [Apple Support 118411](https://support.apple.com/en-us/118411)
- **YouTube (phone):** since 2016, settings open in a panel rising from the bottom (a bottom sheet) instead of an overlay on the video — [9to5Google 2016](https://9to5google.com/2016/05/25/youtube-android-video-settings-menu/) (older info)
- **YouTube (phone):** in 2024 the settings sheet gained section headers and outline icons, and playback speed became a compact slider instead of a preset list — [9to5Google Oct 2024](https://9to5google.com/2024/10/22/youtube-miniplayer-redesign-settings/); [PhoneArena](https://www.phonearena.com/news/youtube-redesigns-playback-speed-controls-on-its-android-and-iphone-apps_id164612)
- **YouTube (2025 player redesign):** rolling out on Android, iOS, web and TV. On desktop, captions and settings are grouped in a pill-shaped capsule, with a more transparent settings page — [9to5Google Oct 2025](https://9to5google.com/2025/10/14/youtube-video-player-redesign/); [9to5Google Oct 2025 Android/iOS](https://9to5google.com/2025/10/23/youtube-player-redesign-android-ios/)

### Inferences
- *Inferred from general product knowledge, not from a retrieved source:*
  - Netflix's phone and TV picker is a full-screen dimmed overlay with two lists side by side, "Audio" on the left and "Subtitles" on the right, with a checkmark on the active row.
  - Disney+ uses a similar two-column overlay.
  - YouTube's caption and audio-track choices are separate rows in the settings bottom sheet. Each opens a sub-list with a checkmark.
  - Apple uses native menus/popovers with checkmarks.
  - Treat all of these as likely but unverified. The Disney+ "audio on the left" snippet is the only retrieved support for any two-column layout.
- Combined panel or two columns (Netflix, Disney+, Prime on some devices) is the dominant pattern for streaming apps. Platform-native players (Apple, YouTube) split the choices into separate menus.

### Gaps
- No retrieved source confirms Netflix's two-column layout or shows a screenshot.
- No source states the selection marker (checkmark vs radio vs filled row) for any app. This needs a hands-on check or screenshot galleries (Mobbin requires a login).
- Max, Hulu, Peacock, Google TV and JioHotstar player pickers: no sources found within the time budget.

## Q2. Catalogue tabs and filter rows (and recent redesigns)

### Takeaway
On TV, the trend in 2024-2025 is a short top or left nav holding the main sections (Home, Shows, Movies, and so on). Genre and category filters were demoted into Search (Netflix) or into the Movies/TV destination pages (Prime). Max went the other way and moved its top menu to a left side panel on TV in 2025. No source describes chip-vs-underline styling explicitly.

### Cited Findings
- **Netflix TV (tested June 2024, then broad rollout):**
  - The left-hand shortcuts bar was replaced by a slim **top navigation bar** with Search, Home, Shows, Movies and "My Netflix". Categories and New & Popular were removed.
  - A focused tile **expands in place**, with the trailer playing in the enlarged area and metadata underneath.
  - [Android Authority, 7 Jun 2024](https://www.androidauthority.com/netflix-tv-app-redesign-3449668/)
- **Netflix TV, current help page:**
  - The top menu offers TV shows, movies, games, My Netflix and profiles, and the Back button returns to the top menu.
  - **Genres are now found via Search**, as a list on the left side of the search screen.
  - New & Popular is replaced by "New on Netflix" and Top 10 rows.
  - [Netflix Help: updated TV layout](https://help.netflix.com/en/node/321880164349028)
- **Netflix, 7 May 2025 announcement:** Search and My List moved from the left side to the top. The stated goals are a "more intuitive and responsive homepage" and a cleaner look. The post says nothing about tabs or focus styling — [Netflix About, May 2025](http://about.netflix.com/en/news/unveiling-our-innovative-new-tv-experience)
- **Netflix on Apple TV:** the redesign reached Apple TV in Aug 2025 — [MacRumors](https://www.macrumors.com/2025/08/13/netflix-rolls-out-redesigned-interface-apple-tv/)
- **Netflix, later test:** one report says Netflix began testing a return to a slim left icon rail that expands on focus. Unconfirmed — [What's on Netflix](https://www.whats-on-netflix.com/news/netflix-tv-app-redesign-test-sidebar-menu/) (search summary only, not fetched)
- **Prime Video, 2024 redesign:**
  - A content-forward **top navigation bar**: Home, Movies, TV Shows, Sports, Live TV, then the add-on channels you subscribe to.
  - A "Prime" tab shows only included titles.
  - The home screen has filters for movies and TV, plus quick links into Categories (Comedy, Action & Adventure).
  - Search filters, which already existed on web and mobile, came to the big screen.
  - [About Amazon](https://aboutamazon.com/news/entertainment/prime-video-updated-steaming-experience); [Engadget](https://www.engadget.com/prime-video-gets-a-much-needed-ui-overhaul-with-a-new-content-bar-and-ai-recommendations-120019397.html); [Android Authority](https://www.androidauthority.com/amazon-prime-video-prime-tab-3463561/)
- **Prime Video, 2022 (older):** icon-based nav. Movies and TV were sub-navigation, not top-level — [TechCrunch 2022](https://techcrunch.com/2022/07/18/amazon-refreshes-prime-video-design-with-icon-based-navigation-and-a-dedicated-sports-tab)
- **Design rationale:** The Wrap interviewed Prime's Kam Keshmiri about building the new interface — [TheWrap](https://www.thewrap.com/prime-video-app-update-amazon-kam-keshmiri-interview) (not fetched)
- **Max TV (Jan 2025):**
  - The top nav moved to a **left side panel** on TVs only (not web or mobile).
  - It holds Home, Series, Movies, HBO, B/R Sports and CNN Max, alongside Search and My Stuff.
  - Rationale: it frees the top of the screen for the hero carousel.
  - [9to5Google, 30 Jan 2025](https://9to5google.com/2025/01/30/max-google-tv-redesign/); [WBD press](https://press.wbd.com/ca/media-release/hbo-max/new-max-navigation-menu-launches-today)
- **Disney+ (US, Nov 2025):** the nav bar gained a "For You" tab plus tabs for Disney+, Hulu and ESPN, ahead of a unified Disney+/Hulu app in 2026 — [TechRadar](https://www.techradar.com/streaming/disney-plus/disney-is-giving-its-apps-a-visual-revamp-for-easier-navigation-and-more-personalization-heres-whats-new) (search summary); Android Authority headline dated 17 Nov 2026: "Disney Plus and Hulu will be a fully unified experience in December" — [Android Authority](https://www.androidauthority.com/change-language-disney-plus-3142163/)
- **YouTube TV (the live-TV service):**
  - The 2023 redesign gave Library and Live tabs a side panel.
  - The guide restyled with rounded tiles to match Google TV.
  - The mobile Live Guide was redesigned in Jan 2026.
  - [9to5Google 2023](https://9to5google.com/2023/01/18/youtube-tv-redesigns-library-and-live-guide/); [9to5Google 2023 guide](https://9to5google.com/2023/08/21/youtube-tv-channel-guide-redesign/); [9to5Google Jan 2026](https://9to5google.com/2026/01/11/youtube-tv-live-guide-redesign-2/)
- **JioHotstar (launched 14 Feb 2025):**
  - At launch the UI was unchanged from Disney+ Hotstar.
  - The App Store notes mention "enhanced filters and category tabs for search".
  - The older Hotstar X redesign had three bottom tabs (Home, Search, My Space) and home sub-tabs for TV Shows, Movies and Sports. That is pre-merger, so it may be stale.
  - [App Store](https://apps.apple.com/in/app/jiohotstar/id934459219); [Smartprix](https://www.smartprix.com/bytes/disney-hotstar-gets-a-new-look-see-whats-changed/)

### Inferences
- *Inferred from general knowledge, unverified:* on phones, the pattern for top-of-catalogue filters ("Shows / Movies / Categories ▾") is a row of **pills/chips**, with a dropdown chip for Categories. Netflix mobile, Prime mobile and YouTube's home topic chips all do this. On TV, section switching is usually **text tabs in a top bar** with the active one in brighter or bold text (sometimes underlined), or a left rail.
- The redesigns converge on fewer top-level tabs, with genre browsing moved into Search or a sub-page instead of a permanent filter row.

### Gaps
- No source describes chip vs underline styling for any app. Mobbin/Screenlane were not accessed.
- Hulu, Peacock, Google TV app (phone) and Apple TV app catalogue filters: no sources gathered.
- Netflix season picker (a dropdown on phone, a left-side season list on TV, from general knowledge): not verified.

## Q3. On TV: how focus vs selected is shown

### Takeaway
Almost nothing about this is documented publicly. The only firm finding is that Netflix's 2024 TV redesign shows focus on a tile by **expanding it in place** (bigger, with a trailer), not just with an outline. Apple's HIG page on focus could not be read (it renders with JavaScript).

### Cited Findings
- **Netflix TV:** a focused tile expands, a trailer plays inside it, and details appear beneath — [Android Authority 2024](https://www.androidauthority.com/netflix-tv-app-redesign-3449668/)
- **Max TV:** the left panel replaced the top menu so the hero image is unobstructed. The article does not describe the focus style — [9to5Google 2025](https://9to5google.com/2025/01/30/max-google-tv-redesign/)
- **Apple HIG "Focus and selection":** the page exists, but its body was not retrievable — [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/focus-and-selection)

### Inferences
- *General knowledge, not sourced in this pass:*
  - tvOS shows focus by scaling the item up, adding a parallax tilt and shadow, and giving text buttons a white fill with dark text. "Selected" is a separate persistent marker, such as a checkmark in menus or brighter text for the current tab.
  - Android TV / Google TV (Compose for TV) uses a scale of about 1.1, a border or white fill for focus, and a distinct selected state on tabs (pill/underline indicator).
  - Netflix and Disney+ TV pickers show focus as a white or light filled row and selected as a checkmark. This is a common convention in which **focus = fill/scale** and **selected = checkmark or bold**, kept separate so both can show at once.

### Gaps
- No public design-blog writing found from Netflix TechBlog, Prime Video or Disney Streaming on picker or tab focus styling.
- Need screenshots or video walkthroughs to verify focus vs selected markers for each app.
