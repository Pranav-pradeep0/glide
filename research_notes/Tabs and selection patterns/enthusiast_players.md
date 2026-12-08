# Enthusiast players and addon/debrid apps: source pickers, quality filters, track pickers, TV focus

Scope note: about 19 tool calls. Many apps on the list (Plex track UI, official Jellyfin Android/TV, Findroid, Kodi Estuary, Seren/POV/Umbrella dialogs, VLC, MX Player, Syncler, Weyd, Cinemata, Vidi, TiviMate) gave no citable UI detail in this pass. They are listed under Gaps, not filled from memory.

## 1. How do source pickers group streams and expose quality filtering (tabs, chips, dropdown, none)? Counts? Recommended pick?

### Takeaway
Most addon apps group sources by addon (addon chips or tabs) and have no built-in quality filter. Quality filtering is pushed into settings (Fen Light, Umbrella) or into aggregator addons (AIOStreams). Users of Nuvio keep asking for quality chips with counts and a "Best Match" sort. The 2026 proposals describe exactly this: an All chip, one chip per quality with its match count, an optional Other chip, and AND-combination with the addon chip.

### Cited Findings
- Nuvio (Desktop/TV, 2026): streams are grouped by addon, and "the addon chips only narrow it by source". With several addons "the stream list gets long". — [NuvioDesktop #1309](https://github.com/NuvioMedia/NuvioDesktop/issues/1309)
- Nuvio badges come from user-imported regex "badge groups" that sync with the profile. — [NuvioDesktop #1309](https://github.com/NuvioMedia/NuvioDesktop/issues/1309)
- Proposal #1309: per opted-in badge group (`"showAsFilter": true`), add a chip row under the addon chips. The row has an **All** chip, one chip per filter **with its match count**, and an optional **Other** chip for streams matching nothing. The selected chip combines with the addon chip. Example: a "Quality" group gives 4K / 1080p / 720p chips. The author had a hard-coded quality chip row working on Android TV and Desktop. Closed by its author as a duplicate of #1310 on 2026-11-29. No maintainer response appears on the page. — [NuvioDesktop #1309](https://github.com/NuvioMedia/NuvioDesktop/issues/1309)
- Related Nuvio TV requests for quality/resolution filters: #4859, #2758, #4350, #4923, #4924. — [NuvioDesktop #1309](https://github.com/NuvioMedia/NuvioDesktop/issues/1309); [NuvioTV #4924](https://github.com/NuvioMedia/NuvioTV/issues/4924)
- NuvioTV #4499 asks for a "compact, collapsible filtering toolbar above the stream list". It would cover language, quality, HDR, source, provider, availability, sorting and reset, with combinable filters and match counts. Other asks: cards with a prominent resolution badge and HDR indicators on the left, and the addon title and badges on the right. A "Best Match" sort would put "the most suitable stream at the top of the list". It "must also respect active filters" and must not auto-start playback. Users could switch between the current and the visual layout. On TV it asks for "clear focus indicators and readable stream cards from a distance". Open, no maintainer reply. — [NuvioTV #4499](https://github.com/NuvioMedia/NuvioTV/issues/4499)
- Community Nuvio fork (NuvioMobile-Enhanced 1.1.0-beta.2) adds stream filters by resolution, HDR/DV, codec, audio, source (Remux, Blu-ray, WEB-DL), file size, and "Instant only". — [newreleases.io](https://newreleases.io/project/github/luqmanfadlli/NuvioMobile-Enhanced/release/1.1.0-beta.2)
- A third-party Nuvio provider pack filters to 720p or higher and sorts from highest to lowest resolution (Hindi-tagged first at equal quality). The filtering is done in the provider, not in the UI. — [nuvio-hindi-providers](https://github.com/sagar2waghmare/nuvio-hindi-providers)
- Stremio Origin (third-party native Android TV app for Stremio addons) offers "The best stream picked in one press, and a sources tray with a tab for each addon". "if a stream is refused, the next best one starts by itself". Its changelog says the tray fits 8 or more addons. — [stremio-origin/androidtv](https://github.com/stremio-origin/androidtv); [changelog](https://stremioorigin.com/changelog/)
- Stremio-offline fork (Android TV): side panels "take focus, land on the ticked row and give focus back". This fixed the Sources panel trapping the remote. — [PR #350](https://github.com/NickRabit/stremio-offline/pull/350)
- Fen Light (Kodi): pressing **left** on the source select screen opens a source filtering menu. Sorting/filtering settings (prioritise or exclude HEVC, HDR, DV, AV1, CAM, 3D) live in the Results settings tab. With auto-play on, the list is skipped. — [howtomediacenter Fen Light](https://howtomediacenter.com/en/install-fen-light-kodi-addon/)
- Umbrella (Kodi): manual "Source Select" is reached from the context menu and is mutually exclusive with auto-play. Filtering lives in the "Sorting and Filters" settings tab. The guide does not say whether these settings apply to the manual list. — [howtomediacenter Umbrella](https://howtomediacenter.com/en/install-umbrella-kodi-addon/); [DeepWiki Umbrella context menu](https://deepwiki.com/umbrellaplug/umbrellaplug.github.io/4.1-context-menu-system)
- AIOStreams (aggregator addon): merges all addons into one list. It filters by resolution, quality, encode, HDR/DV, audio, language, size, bitrate, seeders, age, cache status, keywords and regex. "Stream expressions" cover whole-list rules (e.g. drop 720p only when there is enough 1080p). Sorting uses stacks of criteria, set separately for movies, series and anime and for cached vs uncached, with ranked/scored preferences. It dedupes by filename, hash or fingerprint. Its own apps have a "Versions" section with search, saved quick filters and badges. — [AIOStreams GitHub](https://github.com/Viren070/AIOStreams)
- AIOStreams row text comes from a formatter with live preview and ready-made formats. Sample Torrentio-style output ends with "⚡[RD]Torrentio" (⚡ cached, ⏳ uncached). `{stream.languageEmojis}` turns languages into flag emoji. — [Valhalla formatter docs](https://streaming.valhalladev.org/configuration/formatter); [AIOStreams custom formatter](https://aiostreams.org/reference/custom-formatter/)
- DeepWiki lists a predefined `TorrentioFormatter` (resolution, visual tags, size, seeders) and a "Prism" formatter using emoji for resolutions. — [DeepWiki AIOStreams stream formatting](https://deepwiki.com/Viren070/AIOStreams/5.8-stream-formatting)

### Inferences
- The pattern users ask for is the one the Nuvio proposal describes: addon chips plus quality chips with counts, combined as AND, and a recommended pick shown at the top without auto-playing. (Inference from #1309 and #4499.)
- In the Stremio world, row content is mostly decided by the addon's formatted text (emoji, multi-line). Apps that parse it into badges (Nuvio's regex badge groups) are working around free-form text. (Inference.)
- "Best stream in one press" plus a tray of all sources (Stremio Origin) is a common way to show the recommended pick in TV apps. (Inference from one source.)

### Gaps
- Official Stremio v4/v5/Lite/Android TV stream list: I found no primary source on its grouping or filter control (an addon dropdown is widely believed to exist but was not verified).
- Syncler, Weyd, Cinemata, Vidi, Seren, POV, Umbrella dialog row layouts: no citable source found.
- No Reddit threads (r/StremioAddons, r/Addons4Kodi) were reachable via search in this pass.

## 2. Subtitle and audio track pickers (Infuse, Plex, Jellyfin clients, VLC, MX, Just Player)

### Takeaway
Infuse (Apple TV) uses a tabbed Playback menu with separate Audio Tracks and Subtitles tabs. Details of the highlighted audio track show beside the list, and "Get More..." inside the Subtitles tab loads OpenSubtitles results. Infuse users have long complained about "Track #" prefixes and asked for "Language - Codec Channels" rows. Plex and Android players gave no citable detail here.

### Cited Findings
- Infuse (Apple TV): hold select to open the Playback menu, then pick the **Subtitles** or **Audio Tracks** tab. Details of the highlighted audio track appear to its left. The Subtitles tab holds appearance, position and offset options, plus "Get More..." for OpenSubtitles with the right language at the top. Default audio follows the Apple TV language settings. The article is old (about 5 years) and covers tvOS only. — [Firecore support](https://support.firecore.com/hc/en-us/articles/215090907-Subtitles-and-Audio-Tracks)
- Infuse complaint (2017–2019): "Infuse puts Track/Number # in front of audio and subtitles". Users asked for "[LANG] - [CODEC] [CHANNELS]" (e.g. "English - DTS-HD MA 7.1") and language-only subtitle rows. Staff said "Good idea, we'll see what we can do". In June 2018 the user said the list "is still the same". — [Firecore community](https://community.firecore.com/t/improve-audio-subs-list-ui/15223)
- Stremio Origin labels each subtitle track with its format (ASS, PGS, VobSub). It remembers audio and subtitles per show, original language by default. — [stremio-origin/androidtv](https://github.com/stremio-origin/androidtv)
- Wholphin (Jellyfin, Android TV): audio is chosen by saved preference, then series default, then Jellyfin user config. A subtitle choice set by the user wins, and "disabled" is stored as its own state. — [DeepWiki Wholphin stream selection](https://deepwiki.com/damontecres/Wholphin/5.3-stream-selection)
- Wholphin carries audio/subtitle choices between episodes and has an in-player bitrate control. XDA: "I don't have to leave the video to adjust it". — [XDA](https://www.xda-developers.com/one-of-my-favorite-jellyfin-clients-for-android-tv-just-got-even-better-with-its-latest-update/)
- Wholphin+ fork: pressing D-pad up with the controls hidden focuses the caption/audio/settings row, not play/pause. — [Wholphin-plus](https://github.com/SergeiAK/Wholphin-plus)
- Common patterns in small open-source players: a checkmark on the current choice and "Off" as the first subtitle row (macfin PR). Starlit merged audio and subtitles into one side panel with two columns. — [macfin PR #1](https://github.com/eliorpom-cmd/macfin/pull/1); [starlit PR #391](https://github.com/Beelzebub2/starlit/pull/391)
- Just Player: Media3-based, supports Android TV, and lists audio/subtitle track selection as a feature. No UI detail was found. — [moneytoo/Player](https://www.github.com/moneytoo/Player)

### Inferences
- The polished pattern is tabs (Audio / Subtitles) with a detail pane, and rows led by language rather than track numbers. (Inference from Infuse sources.)
- Putting "Off" first and a checkmark on the active track is a common convention. (Inference from small projects, not big apps.)

### Gaps
- Plex: the support article (support.plex.tv/articles/204985238) returned 403. Search found only general complaints that the new UI is "confusing and slow" ([Yahoo/Lifehacker](https://tech.yahoo.com/streaming/articles/plex-reversing-unpopular-part-app-172641244.html)) and nothing about the track picker.
- Infuse 7/8 on iOS/Android: there is no current documentation of the layout.
- Official Jellyfin Android TV, Findroid, VLC for Android, MX Player, Kodi Estuary OSD: no citable details collected.

## 3. TV focus/selected styling (white fill vs outline vs scale)

### Takeaway
No primary source in this pass documents which apps use white fill, outline or scale. The only TV evidence is about focus behaviour, not visuals: land on the ticked row, return focus, and readable cards from a distance.

### Cited Findings
- Requests ask for "clear focus indicators and readable stream cards from a distance" on TV. — [NuvioTV #4499](https://github.com/NuvioMedia/NuvioTV/issues/4499)
- In the stremio-offline fork, focus lands on the ticked (current) row when the panel opens and goes back to the opener when it closes. — [PR #350](https://github.com/NickRabit/stremio-offline/pull/350)
- Findroid-CE treats Wholphin as the reference for Android TV focus strategy, while noting Wholphin gets focus leaving a text field wrong. — [findroid-ce #121](https://github.com/midasvo/findroid-ce/issues/121)
- Stremio Origin has an "Accent colour" setting. Whether it drives focus highlights is not stated. — [stremio-origin/androidtv](https://github.com/stremio-origin/androidtv)

### Inferences
- Focus should open on the selected item, and "focused" and "selected" need different looks. (Inference from PR #350's fix.)

### Gaps
- White-fill vs outline vs scale per app (TiviMate, Stremio TV, Plex TV, Jellyfin TV, Wholphin, Kodi Estuary): not verified. Screenshots or source code (Compose for TV `Surface` focus styles) would be needed.

## 4. User praise and complaints

### Takeaway
The main complaints are long, unfiltered stream lists (Nuvio), track-number clutter (Infuse) and the general new UI (Plex). Praise goes to apps that work well with a remote and keep choices between episodes (Wholphin).

### Cited Findings
- Nuvio: long lists with several addons, and addon chips are the only filter. — [NuvioDesktop #1309](https://github.com/NuvioMedia/NuvioDesktop/issues/1309)
- Nuvio: users "may have to scroll through long lists of results" and compare entries one by one. — [NuvioTV #4499](https://github.com/NuvioMedia/NuvioTV/issues/4499)
- Stremio fork: the Sources panel trapped the remote. — [PR #350](https://github.com/NickRabit/stremio-offline/pull/350)
- Infuse: track-number prefixes clutter the lists. — [Firecore community](https://community.firecore.com/t/improve-audio-subs-list-ui/15223)
- Plex: the redesign is "divisive", and Reddit users "regularly complain about the interface being confusing and slow". — [Yahoo/Lifehacker](https://tech.yahoo.com/streaming/articles/plex-reversing-unpopular-part-app-172641244.html)
- Wholphin is praised as "the Jellyfin client Android TV should have shipped with" (teaser) and as "written from scratch and allows more choice". — [XDA](https://www.xda-developers.com/one-of-my-favorite-jellyfin-clients-for-android-tv-just-got-even-better-with-its-latest-update/)

### Inferences
- The strongest demand is quality filtering with counts in the source list. (Inference from at least five linked Nuvio requests.)

### Gaps
- Direct Reddit thread quotes (r/StremioAddons, r/Addons4Kodi, r/Infuse, r/jellyfin, r/AndroidTV) were not retrieved. Searches returned no Reddit hits for these screens.
