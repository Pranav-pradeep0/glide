# Addons (catalogues, sources and subtitles from the web)

Written for: the next agent session working on addons, and the owner. Start here.
Started 2026-11-23 on `main`, after 3.2.1 shipped. Same shape as `docs/telegram.md`: decisions,
how it works, steps, risks, owner to-do, status. Research was done on 2026-11-23 (sources at the
end); anything marked **unverified** was not checked live.

Design: the canvas "Glide Addons" (https://claude.ai/artifact/3LFgxcso9Hn7kYsPQivkgR), 17
screens. Screen numbers below (S1, S2 …) are the numbers in its frame titles.

---

## 1. What it is, in plain words

Glide gets an **Addons** page in Settings. The user pastes the link of an addon: a small web
service someone else runs. Depending on what that addon offers, Glide gains one or more of:

- **Rows of films and shows** in a new **Discover** tab (browse, search, open a title page).
- **Sources**: playable video links for a film or an episode, picked from a list and played in
  Glide's own player.
- **Subtitles**: extra subtitle choices in the player, also for films already on the phone.

The addons use the open format Stremio made for its own app ("Stremio addons"). Glide only reads
that format; it doesn't use Stremio's app, account or servers. **Glide ships with no addons,
suggests none and lists none.** Without addons there are no rows, sources or addon subtitles
(the Discover tab still shows unless switched off, decision 11).

Glide already is an external player for Stremio (`VideoPlayerActivity.kt`: the MX Player / VLC
contract). Stremio users who picked Glide as their player keep that; this feature is separate and
doesn't touch it.

### Do we need user accounts (like Stremio)? **No.**

Stremio's account exists to sync the addon list, library and watch progress between devices. For
Glide, an account would mean running a server holding every user's addon links, which often
contain their passwords or keys for other services (section 7.4). That is a cost, a security
liability, a Data safety entry and a Play review flag, for a benefit we can get without it:

- **Phone → TV:** the TV shows a QR code; the phone sends the addon link over home Wi-Fi straight
  to the TV (S10). No server.
- **Watch progress:** stays on each device, as for local films today.
- **Later, if asked for:** Trakt sign-in for progress sync (Trakt holds the data, not us).

We also **don't** sign in to the user's Stremio account to import their addons. It would mean
handling Stremio passwords and using Stremio's private API (`api.strem.io`), a grey area in
Stremio's terms (section 7.2).

---

## 2. Decisions — reopen only with the owner

Status: **confirmed by the owner 2026-11-23** (questions asked one by one; answers below).

1. **No preinstalled addons, no addon directory, no suggestions, no links to addon sites.**
   Never call Cinemeta's `addon_catalog` (Stremio's community list). The user brings every link.
2. **Glide plays only direct web links** (`url` streams: http/https, incl. HLS `.m3u8` and DASH,
   which media3 already handles: `media3-exoplayer-hls`/`-dash` are in `android/app/build.gradle`).
   **Never** torrents (`infoHash`), Usenet (`nzbUrl`), archives (`rarUrls`, `zipUrls` …), not even
   on the GitHub APK. Those streams are dropped silently: no count, no "N hidden", no message
   that names them. **Changed 2026-11-25 (owner):** a separate GitHub build will play torrent
   sources; the Play build stays as above. Plan: `docs/after-addons.md` section 4.3.
3. **`externalUrl` streams** (e.g. "open in Netflix") open outside Glide: the browser, or on TV
   the addon's Android intent if it gave one. `ytId` streams (YouTube) are dropped.
4. **"Stremio" only in one in-app help line**, never in the Play listing or screenshots (owner,
   2026-11-23). The line, on the Settings › Addons explainer card (S1): "Addons made for Stremio
   work here." Nowhere else in the app. The GitHub README may say "works with Stremio addons".
   Risk accepted: a reviewer opening that screen sees the name (section 7.1).
5. **No account** (section 1).
6. **Addon links are secrets**: encrypted on the device with the Android Keystore (the same
   `Secrets` used for SMB passwords, `android/app/src/main/java/com/glide/app/Secrets.kt`), never logged, never sent to Glide's
   proxy or crash reports, shown only as their host name.
7. **Glide identifies itself honestly**: requests send `User-Agent: Glide/<version> (Android)`.
   Never pretend to be Stremio.
8. **Adult addons are allowed behind a switch** (owner, 2026-11-23). Settings › Addons has
   "Allow adult addons", **off by default**. An addon with `behaviorHints.adult: true`:
   - switch off → the Add sheet shows S2d ("This addon is marked as adult … turn on Allow adult
     addons first", button "Go to setting"); it can't be installed;
   - switch on → normal install, with the same warning text in the preview card;
   - turning the switch off later → installed adult addons are switched off and hidden from
     Discover, sources and subtitles (kept, not deleted); on again → back as they were.
   The content rating questionnaire must be re-answered for this (section 7.1); the rating may go up.
9. **No WebView.** Addon setup pages open in the user's browser.
10. **Phones and TV both get it.** D-pad usable everywhere (AGENTS.md "Android TV"); touch-only
    parts hidden with `IS_TV`.
11. **Discover is a tab from the first run**, unless switched off with "Show Discover" in
    Settings › Addons (`showDiscover`, on by default; changed in `5305350` from "only once an addon
    offers a row"). TV Search uses addon search only when an addon offers a row
    (`discoverShown()`).
12. **Glide adds no metadata of its own to Discover.** It does not use its OMDB proxy to list or
    search films for addons. Titles come only from the user's addons. (Keeps Glide neutral, and
    keeps our proxy bill out of it.)
13. **First release includes** (owner, 2026-11-23): subtitles from addons for local/SMB/Telegram
    films too (8.3), **live TV channels** (`tv` type, no programme guide; 8.6), and **phone → TV
    by QR** (9.3). **Not now:** recap on addon plays, library/calendar, Trakt and haptics on
    streams (section 8). (Subtitle auto-sync on streams was also "not now"; it has since been
    built, `d288a89`, `ba8a055`.)
14. **Release: together with other features** in the next version (owner, 2026-11-23), not alone.
    Risk accepted: a Play rejection over addons holds back the rest of that release; be ready to
    ship a quick follow-up without addons if that happens (keep addons behind one flag,
    `ADDONS_ENABLED` in `src/utils/constants.ts`, so it can be switched off in a build).
15. **Data safety: declare it** (owner, 2026-11-23): search words and opened titles sent to addons
    are declared as collected, for app functionality, not shared, not stored by Glide (7.1).
16. **Discover is its own tab** (owner, 2026-11-23), between Recents and Music; when it shows is
    decision 11.

---

## 3. How addons work (the parts Glide needs)

Reference: the Stremio addon SDK docs (`docs/api/...` in github.com/Stremio/stremio-addon-sdk).
Plain HTTP GET, JSON back. CORS doesn't matter to a native app.

### 3.1 Addresses

An addon is identified by its **manifest link** `https://host[/config]/manifest.json`. The
**base** is that link minus `/manifest.json`. Everything else is under the base:

| Request | Path under base | Answer |
|---|---|---|
| Manifest | `/manifest.json` | the manifest |
| Catalogue (a row) | `/catalog/{type}/{catalogId}.json` or `/catalog/{type}/{catalogId}/{extra}.json` | `{ metas: [MetaPreview] }` |
| Title details | `/meta/{type}/{id}.json` | `{ meta: Meta }` (`{ meta: {} }` = not found) |
| Sources | `/stream/{type}/{videoId}.json` | `{ streams: [Stream] }` |
| Subtitles | `/subtitles/{type}/{videoId}.json` or `…/{videoId}/{extra}.json` | `{ subtitles: [Subtitle] }` |

- `{extra}` is a query string: `search=star%20wars`, `genre=Drama`, `skip=100`, joined by `&`,
  each value percent-encoded (`encodeURIComponent`). The `type` and `id` path parts are
  percent-encoded too (ids can hold `:`; keep `:` as is, as Stremio does: **check** with the mock).
- **Configured addons** put the user's settings into the path before `/manifest.json`
  (`https://torrentio.strem.fun/<settings>/manifest.json`); every later request carries the same
  prefix. That's why links are secrets: the prefix often holds API keys or OAuth tokens. One
  public example (a Trakt addon link with tokens) was found listed in Stremio's own directory.
- Ignore `stremio://` links' scheme: `stremio://host/path` = `https://host/path`. Accept both when
  pasted. Old `…/stremio/v1` addresses (a legacy transport) and `ipfs://` are refused ("This
  addon uses an old format Glide can't read").

### 3.2 Manifest

Required: `id`, `name`, `version`, `description`, `resources`, `types`, `catalogs` (may be `[]`).
Optional: `logo`, `background`, `idPrefixes`, `addonCatalogs`, `behaviorHints`, `config`,
`contactEmail`.

- `resources`: strings (`"stream"`) **or** objects
  (`{ "name": "stream", "types": ["movie","series"], "idPrefixes": ["tt","kitsu"] }`). A string
  uses the manifest-level `types`/`idPrefixes`. Both forms appear in real addons, even mixed in
  one manifest (MediaFusion).
- `catalogs[]`: `{ type, id, name, extra?: [{ name, isRequired?, options?, optionsLimit? }] }`.
  `extra` names in use: `search`, `genre`, `skip` (and `date` for TV guides; ignore).
  Legacy `extraSupported`/`extraRequired` (string arrays) still exist in old addons: read them
  as `extra` entries (required ones from `extraRequired`).
- `behaviorHints`: `adult`, `p2p`, `configurable`, `configurationRequired`. (`epgProvider`: ignore.)
- `logo` may be **relative** (`/logo.svg`): resolve against the base.
- **Validate before calling it a manifest**: an object with string `id` and `name`, and
  `resources` an array. AIOStreams' root `/manifest.json` is a PWA web manifest, not an addon.
- Custom `types` exist (`trakt`, `anime`, `events`, `Podcasts`): handle any string; show it with
  the first letter capitalised. Known labels: movie → Movies, series → Series, anime → Anime,
  channel → Channels, tv → TV.

### 3.3 Catalogue items, titles, episodes

- **MetaPreview** (rows): `id`, `type`, `name`, `poster` required in the docs, but real addons
  skip `poster`. Optional: `posterShape` (`poster` 2:3 default, `square`, `landscape` 16:9),
  `releaseInfo`, `imdbRating`, `genres`, `description`, `links`, `background`, `logo`.
- **Meta** (title page): adds `background`, `logo`, `description`, `releaseInfo`, `released`,
  `runtime`, `language`, `country`, `links` (`{name, category, url}`; categories `actor`,
  `director`, `writer`, `imdb`, `share`, `similar`), `trailers` (YouTube; ignore), `videos[]`,
  `behaviorHints.defaultVideoId`.
- **Video** (episode): `id`, `title`, `season`, `episode`, `released`, `thumbnail`, `overview`,
  `available`, `streams`. If a video carries its own `streams`, those are its sources and **no
  addon is asked**.
- **Video ids:** a film's video id = its meta id (`tt0066921`). Episodes:
  `{metaId}:{season}:{episode}` (`tt0108778:1:1`); anime from Kitsu: `kitsu:{id}:{episode}`.
- `meta.behaviorHints.defaultVideoId`: a single-video title; the title page acts like a film.

### 3.4 Streams (sources)

One of: `url` | `ytId` | `infoHash`(+`fileIdx`) | `nzbUrl` | archive lists | `externalUrl`.
Also `name` (often the quality, multi-line), `title` (old) / `description`, `subtitles[]`,
`behaviorHints`:

| Hint | Glide does |
|---|---|
| `notWebReady` | nothing (it's for browsers; ExoPlayer plays MKV/HEVC) |
| `proxyHeaders.request` | **send these headers** with the video request (already supported: `GlidePlayerView.kt` `setDefaultRequestProperties`) |
| `proxyHeaders.response` | ignore |
| `bingeGroup` | next episode: prefer the source with the same `bingeGroup` |
| `filename`, `videoSize`, `videoHash` | pass to subtitle addons; show size in the list |
| `countryWhitelist` | ignore (can't know the user's country reliably; the source just fails) |

### 3.5 Subtitles

Request `/subtitles/{type}/{videoId}[/{extra}].json`, extras `videoHash`, `videoSize`,
`filename` when known. Answer `{ id, url, lang, label? }`. `lang` is usually ISO 639-2 (`eng`);
otherwise show the text as is. Files are SRT/VTT/ASS; OpenSubtitles' addon already converts to
UTF-8 on its side. Others may not: detect the charset (section 8.3).

### 3.6 Caching hints

Answers may carry `cacheMaxAge`, `staleRevalidate`, `staleError` (seconds) in the JSON and/or as
`Cache-Control`. Use `cacheMaxAge` as the time to keep a catalogue/meta answer (section 5.6).

---

## 4. Kinds of addons and what Glide does with each

From live manifests on 2026-11-23 (section 14). Addon names here are **for this doc only**;
none of them appear in the app.

| Kind | Real examples | Offers | Glide shows | Notes |
|---|---|---|---|---|
| **Catalogue + details** | Cinemeta, TMDB addon, Anime Kitsu, Streaming Catalogs, MDBList, Trakt lists | rows, title pages | Discover rows, title page | TMDB uses `tmdb:` ids; Kitsu `kitsu:`; most others `tt` |
| **Sources only** | Torrentio, Comet, Jackettio, MediaFusion (also rows), AIOStreams | sources for `tt`/`kitsu` ids | nothing until a title is opened from another addon (S2b) | Torrentio without debrid = torrents only → nothing playable. With debrid = web links that redirect (section 4.1) |
| **Subtitles only** | OpenSubtitles v3 | subtitles for `tt` ids | player subtitle list, also for local films with a known IMDb id | |
| **Own media server bridges** | Emby (StreamBridge), Plex (Plexio), Jellyfin bridges (unverified) | sources (+ rows) from the user's own server | as above | setup required; plain web links; the cleanest legal use |
| **Setup required** | AIOStreams, MDBList, Comet (403 until set up), media-server bridges | nothing until set up | S2c: "Set it up on its website first" | Manifest has empty `resources`/`catalogs` or `configurationRequired: true` |
| **External links** | WatchHub | `externalUrl` + `androidUrl`/`androidTvUrl` | sources that open another app | |
| **YouTube** | YouTube channels (`channel` type) | `ytId` | nothing (rows of the `channel` type are hidden too) | needs a YouTube extractor; against YouTube's terms |
| **Live TV** | USA TV, IPTV addons, MediaFusion's `tv` | `tv` type rows of channels; HLS sources, often with `proxyHeaders` (User-Agent/Referer) or a proxy URL | Discover rows (square logos) → channel page (S5b) → Watch live | in the first release (decision 13); guide (`date` extra, `hasScheduledVideos`) ignored. Live answers unverified (addons timed out on 2026-11-23): test with the mock |
| **Torrent catalogues** | Public Domain Movies | rows + torrent sources | rows show, sources empty → S6b "No sources to play" | |

### 4.1 Debrid links and placeholder videos (Torrentio and similar)

- A debrid-configured Torrentio source is `https://torrentio.strem.fun/resolve/{service}/{key}/…`.
  Opening it **redirects (302)** to the debrid service's file. Resolving can take **up to about
  2 minutes** on their side. Media3 must follow redirects (already: `setAllowCrossProtocolRedirects(true)`)
  and needs **long timeouts for addon sources** (connect/read 60 s, section 8.1).
- When the file isn't ready or the key is wrong, the redirect goes to a **placeholder video**
  under `/videos/…mp4` (`downloading_v3.mp4`, `failed_access_v3.mp4`, `limits_exceeded_v2.mp4`,
  `failed_infringement_v3.mp4` …). Playing it shows a short "still downloading" clip. Glide should
  **detect the final URL** (after redirects) matching `/videos/[a-z_]+_v\d+\.mp4$` on the same
  host and show S6b's "This source isn't ready yet" instead of playing it (section 8.1).
- Torrentio switches link type by User-Agent (browser-looking UAs may get transcoded links). Our
  honest `Glide/…` UA is not a browser UA, so we get the file itself (inferred from its source).
- Rate limit: 5000 requests / 10 min / IP. Not a concern for one user.

---

## 5. The addon engine (rules)

### 5.1 Adding an addon

1. Input: pasted text, a shared link (Android share sheet, section 9.2), or a link sent from the
   phone to the TV (S10). Trim; accept `stremio://` (→ `https://`); if it doesn't end in
   `/manifest.json`, try adding it once.
2. `http://` allowed (home servers on the LAN). Refuse anything else.
3. GET with 10 s timeout, follow redirects (Cinemeta and Plexio redirect). JSON only; max 1 MB.
4. Validate (3.2). Refuse: not a manifest; `adult` while the adult switch is off (S2d, decision 8);
   legacy transport; already installed (same
   `id` **and** same link → "Already added"; same `id`, different link → offer "Replace").
5. Show the preview: name, version, host, description, what it adds (chips: Rows, Sources,
   Subtitles + types), the rows it adds. Variants:
   - only sources → S2b note ("adds no rows to Discover…");
   - `configurationRequired`, or empty `resources` → S2c (no Install; **Open website** → base +
     `/configure` in the browser; after they copy the new link and come back, the Add sheet reads
     the clipboard once on focus and offers it);
   - `configurable` but not required → Install, plus "Set up on its website" on its details page (S3).
6. Install: store it (5.2), refresh Discover.

### 5.2 Storing addons

MMKV list (new instance `glide_addons`), in user order:

```ts
interface InstalledAddon {
  id: string;            // manifest.id
  sealedUrl: string;     // Secrets.encrypt(manifest link) — the only place the link lives
  host: string;          // shown in the UI
  manifest: Manifest;    // last fetched copy (no secrets in it)
  fetchedAt: number;
  enabled: boolean;
  hiddenRows: string[];  // `${type}/${catalogId}` the user switched off
}
```

- `Secrets` is in `android/app/src/main/java/com/glide/app/Secrets.kt`, exposed to JS as
  `GlideSecrets.encrypt/decrypt`.
  A link that can't be decrypted (data restored onto another phone) → the addon shows "Add it
  again" and stays off.
- Decrypted links live in memory only, for the session.
- Excluded from backup and phone-to-phone transfer with the Telegram session
  (`res/xml/data_extraction_rules.xml`, Session 2).
- Manifest refresh: at most once a day, in the background, when Discover opens. If an update
  changes `resources`/`catalogs`, apply it; if it fails, keep the old copy.

### 5.3 Which addon is asked what (routing)

Same rules as Stremio's own client (stremio-core):

- An addon **handles** a request (resource R, type T, id I) if R is in its `resources` and T is in
  that resource's `types` (or the manifest's) and, when `idPrefixes` are given, I starts with one.
  **Catalogues are never filtered by prefix.**
- **Rows:** every enabled catalogue without a required `extra`, addons in user order, catalogues
  in manifest order, minus `hiddenRows`.
- **A dead addon is skipped for 10 minutes:** after a network error or timeout on a catalogue page,
  its pages fail at once without being asked (in memory; Retry skips the wait; `FAIL_MS` in
  `AddonService.ts`). A failed daily manifest refresh also waits 10 minutes. Sources are still asked.
- **Search:** every catalogue with a `search` extra; one row per catalogue (S4c), addons in order.
  Search-only catalogues (`search` required) appear only there.
- **Title details:** ask, **in user order**, each addon that handles `meta` for (type, id); the
  **first non-empty answer wins** (no merging). If none answers, fall back to the MetaPreview the
  row gave us (title page with what we have; no episodes).
- **Sources:** ask **all** addons that handle `stream` for (type, videoId), in parallel; show
  answers as they arrive, grouped by addon in user order (S6, S6b).
- **Subtitles:** ask all that handle `subtitles`, in parallel; merge.
- **Id bridging:** if no enabled addon handles `stream` for the title's id prefix (e.g. a `tmdb:`
  title and only `tt` source addons), look for an IMDb id in the meta: a field `imdb_id`, a
  `links[]` entry with category `imdb`, or a `tt\d+` in a link url. If found, ask with that id
  (episodes: `tt…:{season}:{episode}`). Same for subtitles. (TMDB addon's `imdb_id`: unverified.)

### 5.4 Paging rows

- First page: no `skip`. Next page when the user nears the end: `skip=<items so far>`.
- Stop when a page is empty, or every item on it was already seen (some addons ignore `skip`), or
  after 20 pages. Don't assume 100 per page (TMDB uses 20).
- A catalogue with `skip.options` (fixed list) only uses those values.

### 5.5 Sources list

> **Replaced in part.** Source order and ranking: `reports/link-check-plan-2026-12-19.md` §2 and `reports/plan-2026-12-17.md` §C; the screen is `SourceSheet.tsx`.

1. Drop: no `url` and no `externalUrl`; `url` not http/https; duplicates (same url).
2. Group by addon (user order). Within an addon keep its order (addons sort best-first).
3. Show per source: first line of `name` as quality (`4K`, `1080p` …; if none, "Source"), then
   `description`/`title` lines and `behaviorHints.filename`, size (`videoSize`, or a size found in
   the text like `1.9 GB`), tags found in the text (HEVC/H.264, 5.1/Atmos, HDR/DV). Text-matching
   is best-effort; unknown text is shown as is, max 2 lines.
4. "Last used" tag on the source matching last time's `addonId + bingeGroup` (else `addonId + quality`).
5. `externalUrl` sources: a separate small group "Open in another app" at the end.

### 5.6 Network rules

- One `AddonHttp` helper: `fetch` with `User-Agent`, `Accept: application/json`, redirects
  followed, timeouts (manifest/catalogue/meta 10 s; streams 20 s per addon; subtitles 10 s),
  max body 5 MB, `AbortController` on screen exit.
- Retry once on network error or 5xx/429 after 1 s; never on 4xx.
- Cache in memory: catalogue pages and metas for `cacheMaxAge` (default 1 h, min 5 min, max 24 h);
  manifests in MMKV (5.2). Stream requests are not HTTP-cached (debrid links expire), but each
  title's source answers are kept 10 minutes in memory (`KEEP_ANSWERS_MS` in `SourceSheet.tsx`).
- Errors per addon never break a screen: the row/addon shows its own small error (S6b).
- Never log a full addon URL; log `host` + path after the config prefix.

---

## 6. Screens (final)

> **Design of 2026-11-23, replaced in part.** Source list, order and ranking (S5, S6, S6b, S9): `reports/link-check-plan-2026-12-19.md` §2, `reports/plan-2026-12-17.md` §C and `SourceSheet.tsx` (phones list a film's sources under Play; TV uses a side panel). Discover tab: decision 11.

Every screen uses the shared primitives in `src/components/ui` (`ListGroup`, `ListRow`, `Switch`,
`Chip`, `Sheet`, `Button`, `Card`, `SectionLabel`) and the theme in `src/theme`. Posters 2:3
(or the addon's `posterShape`), radius 12 (`metrics.radius.md`), 112 dp wide on phones, 136 on TV.

| # | Screen | Where | Key behaviour |
|---|---|---|---|
| S1 | Settings › Addons | new row in Settings (new section "Addons", above "Storage") | explainer card with 3 steps and the one "Addons made for Stremio work here." line (decision 4); "Allow adult addons" switch row at the bottom (decision 8); installed list with drag handle, switch, "what it adds" line; "Add addon" row; footnote "order decides which addon's sources and subtitles are listed first". TV: reorder by a "Move up/down" pair in the details screen instead of drag |
| S2 | Add addon sheet | from S1, share sheet, phone→TV | paste field + Paste button; preview card; "It adds" chips; "Rows it adds to Discover"; note "Glide only plays links that work in its player. Sources it can't play are left out."; Cancel / Install |
| S2b | Add: sources only | variant of S2 | info box "This addon adds no rows to Discover…" |
| S2c | Add: needs setup | variant of S2 | 3 steps; note about the link holding sign-in details; Cancel / Open website |
| S2d | Add: adult addon | variant of S2 | switch off: warning + "Go to setting" (opens S1 scrolled to the switch); switch on: the same warning inside the normal preview, Install allowed |
| S3 | Addon details | tap a row in S1 | name, version, host, description; "Set up on its website" (if `configurable`); Remove (confirm dialog); "Rows in Discover" switches; "What it does" (info / sources types / subtitles) |
| S4 | Discover tab | tab between Recents and Music (phones); rail item after Recents (TV) | search field; type chips built from the row types present (All + each); "Continue watching" for addon titles (from history, 8.4); a row per catalogue: title, addon name, "See all"; skeleton rows while loading; a row that fails shows "Couldn't load · Retry" |
| S4b | See all | "See all" | grid 3 columns (TV 6); genre chips from the catalogue's `genre.options` (single choice; "All" = no genre); infinite paging (5.4) |
| S4c | Search | search field | one row per searchable catalogue (by addon); plus "On this phone" (existing local search, `useVideoSearch`) so one search covers both; 400 ms debounce; min 2 characters |
| S5 | Title page | tap a poster | backdrop (`background` or `poster`), title, `releaseInfo` · type · episodes count · genres, rating if given, description (3 lines, tap for more); main button: Play (film) / Resume S1 E2 / Play S1 E1; bookmark → adds to Continue watching list ("Save for later", 8.4); seasons as a chooser (season 0 "Specials" last); episode rows with thumbnail, progress, title, date or "left" time. Tapping an episode opens S6 for it |
| S5b | Live TV channel page | tap a channel in a `tv` row | logo (square), name, LIVE badge, addon name, description; "Watch live" (plays the Last used / first source); "Sources" list inline (usually 1–3 feeds); footnote "Live channels play from now…"; "More from <addon>" row. TV: same content, rail layout like S9 |
| S6 | Choose a source | Play / episode | sheet; filter chips per addon with counts; groups by addon; quality, name, tags, Last used; footnote "Glide picks the same source for the next episode." One source only → play it at once without the sheet (setting: none, just behaviour) |
| S6b | Source states | inside S6 | loading per addon (spinner per row, sources appear as they come); nothing playable ("No sources to play" + Manage addons / Try again); one addon failed (row with Retry); placeholder detected ("This source isn't ready yet") |
| S7 | Player › Subtitles | existing panel | new group "From your addons" between "In the video" and "More"; `label` or language name, addon name under it, "SDH" tag when the label/filename says SDH/CC/HI |
| S8 | TV Discover | rail | focused poster: white 3 dp ring, 1.05 scale (`metrics.focus`); its title/year/plot shown above the rows |
| S9 | TV title page | | info left, episodes under; sources open as a right side panel (like player panels) with the "Last used" one focused; Back closes |
| S10 | TV add addon | S1 on TV | QR (phone → TV over Wi-Fi, 9.3) + "Or type it" field (TV keyboard / voice) |

Empty and edge states (no frames needed; use existing patterns):
- Discover with addons but every row empty/failed: "Your addons have nothing to show right now"
  + "Manage addons".
- Title page for a type with no `videos` and no streams handler: Play hidden; "No addon offers
  sources for this".
- Offline: existing network error card pattern.

Copy rules: plain words; never "stream", "torrent", "debrid", "manifest" in the UI; "Stremio" only
in S1's one help line (decision 4).
"Link" for the addon address, "source" for a stream, "rows" for catalogues.

---

## 7. Risks and how we handle them

### 7.1 Google Play (the big one)

| Risk | What Google says | Our handling |
|---|---|---|
| **Copyright: app seen as a piracy tool** | IP policy: no apps that "encourage or induce infringement", examples include "streaming apps" and apps that "encourage users to stream and download copyrighted works"; Key considerations: don't "encourage or facilitates … (e.g. unauthorized streaming)". Reviewers judge the **listing text and screenshots** as well as the app. Stremio itself was suspended from Play for 19 days in Jan 2026, then restored unchanged | Decisions 1–4, 8, 12: empty by default, no directory, no torrents, neutral words. Listing: "Add your own sources: home media servers, subtitle services, open film archives." Screenshots: only Blender open movies with our mock addon. No "free movies" wording anywhere |
| **Marketing images** | IP policy lists "marketing images from movies, television" | Posters come from the user's addons at run time; never in our listing |
| **Trademark** | "improper or unauthorized use of an identical or similar trademark … likely to cause confusion" | Decision 4: never in the listing; one factual in-app line ("Addons made for Stremio work here") that doesn't use their logo or suggest a link to them. Owner accepted this risk |
| **Account-wide damage** | "Suspensions count as strikes against the good standing of your … account"; "Multiple strikes can result in the termination of individual and related … accounts"; restricted account: "all apps in your catalog will be removed" | Glide is Play-only with a Google-held key: a terminated account ends Glide. Owner chose to ship with other features (decision 14). Mitigation: `ADDONS_ENABLED` flag so a follow-up build without addons is one line; respond to any Play email at once; never appeal by arguing, fix and resubmit |
| **Adult addons** | Content rating: "Misrepresentation of your app's content may result in removal" | Decision 8 (switch off by default). Re-answer the questionnaire saying users can add sources that may show sexual content behind an opt-in setting; expect a higher rating |
| **Live TV** | Same IP policy; live TV addons are often unofficial rebroadcasts | Same neutrality rules; no channel names in listing/screenshots; mock channels only (Blender films as a "channel") |
| **Data safety** | "'Collect' means transmitting data from your app off a user's device"; exemption for transfers "based on a specific user-initiated action, where the user reasonably expects the data to be shared" | Search words and title ids go to addon servers the user chose. Conservative: declare **App activity → In-app search history** and **Other actions** as *collected, not shared, not stored by Glide, for app functionality*; privacy policy explains addons (draft in 10.4). Owner confirms in Console |
| **Content rating** | "Misrepresentation of your app's content may result in removal"; PEGI: apps that "function as portals (e.g. to stream content)" | Re-answer the questionnaire honestly at release ("users can view content from sources they add", plus the adult opt-in, decision 8) |
| **Downloaded code** | No downloading "executable code (such as dex, JAR, .so files)"; webviews with JS bridges loading untrusted content are called out | Addons are JSON data; no WebView (decision 9); never `eval` anything |
| **DMCA notices** | Google acts on "clear notices of alleged copyright infringement" | Neutral design limits it; keep this doc as the record of why each choice was made |

Not legal advice. Before the release, one read of the listing text and the Data safety answers
by someone who knows Play policy is worth it.

### 7.2 Stremio

- **Format is open** (the SDK is MIT); reading it is fine. Using Stremio's **hosted** addons
  (Cinemeta, OpenSubtitles v3) from another app is a grey area in Stremio's terms (5.3 "only for
  … the Services on Stremio", 5.4.1 no automated extracting). We never preinstall or call them;
  a user may add them, as they do in other apps (Nuvio). Not a ban, not our action.
- **Private API** (`api.strem.io`, login, addon sync): not used (section 1).
- **Stremio's own hosted addons say so in their answers**: WatchHub's stream answer carries
  `"copyright": "For use only by clients authorized in writing by Stremio…"` (seen 2026-11-23).
  Same stance as above: we never add or suggest them; the user's choice.
- **Format drift**: Stremio can add fields; we ignore unknown ones. Keep the parser lenient.

### 7.3 Addons themselves

- Down, slow, rate-limited, Cloudflare challenges (HTML instead of JSON): treat any non-JSON or
  non-2xx as "didn't answer" (S6b). A dead addon's catalogue pages are skipped for 10 minutes (5.3).
- Some refuse unknown clients (Comet 403 unconfigured). Nothing to do; show "didn't answer".
- Debrid placeholders (4.1). Expired links on resume (8.4: never replay a stored source URL).
- Huge catalogues / huge images: paging caps (5.4); images sized by the list, never full-res.
- Hostile addon: JSON can't run code; but cap sizes (5.6), escape nothing into HTML (we have none),
  open links only through `Linking` with http/https/intent checks, never auto-open anything.

### 7.4 Privacy and security

- Addon links are secrets (decision 6). Crash reports (ACRA) must not include them: they never
  enter JS logs or native logs; `AddonHttp` redacts.
- Search terms leave the device only to the user's addons; never to Glide's proxy.
- Phone→TV link transfer (9.3): LAN only, one-time code in the URL, server stops after 5 minutes
  or one link, accepts one small POST.

### 7.5 Technical

- **TV memory** (1–2 GB boxes): rows render lazily (`FlashList` horizontal), posters downscaled
  (RN `Image` with `resizeMethod="resize"`), at most ~10 rows loaded at once.
- **Cleartext**: already allowed for user content (`network_security_config.xml` base-config);
  Glide's own domains stay pinned to HTTPS. No change.
- **Haptics, recap, auto-sync on streams**: not possible or not now (section 8).

---

## 8. Glide integration

### 8.1 Player

- Open with the existing route: `navigation.navigate('VideoPlayer', { videoPath: url, videoName,
  cleanTitle, imdbId, external: { headers }, addon: AddonPlayContext })`. `isNetworkStream` is
  already true for http(s); `playMode: 'normal'` (no haptics, as for all streams today).
- New param `addon`: `{ addonId, type, metaId, videoId, title, poster, season?, episode?,
  bingeGroup?, quality? }`. Used by history, next-episode and subtitles.
- **Timeouts:** addon sources need connect/read 60 s (debrid resolve). Pass a flag; in
  `GlidePlayerView.kt` set `DefaultHttpDataSource.Factory().setConnectTimeoutMs(60_000)
  .setReadTimeoutMs(60_000)` only when it's set.
- **Placeholder detection:** native: after the first open, read the data source's final URI
  (`DataSource.getUri()` after redirects); if it matches 4.1's pattern, stop and emit an error
  code `addon_not_ready` → JS shows S6b and reopens the source sheet.
- `proxyHeaders.request` → `external.headers` (already sent with every request of that video).
- Error card: existing `PlayerErrorCard`; add "Choose another source" for addon plays.

### 8.2 Next episode

Existing Up Next / auto-play uses a playlist. For addon series: the next video in `meta.videos`
order (same season, then next season; skip season 0). Fetch its sources ~30 s before the end;
pick the same `bingeGroup` (else same addon + quality, else show S6 when the episode starts).

### 8.3 Subtitles

- Addon streams: request subtitles for `videoId` (+ `filename`, `videoSize` from the stream);
  also take `stream.subtitles`. Show in S7.
- **Local films too:** when `ContentDetector`/OMDB gives an `imdbId` (already a route param),
  ask subtitle addons with `tt…` (films) or `tt…:{s}:{e}` (episodes, from `FilenameParser`).
  Pass `filename` and `videoSize`. Works for SMB/Telegram too.
- Loading: reuse `SubtitlePickerService` / `ExternalSubtitleStore` (download → parse → cues).
  Charset: decode as UTF-8; if it has replacement characters, try the language's usual code page
  (cp1250/1251/1256 …) — check what `SubtitleParser` already does first.
- SDH detection: existing text-based detection applies to the cues.

### 8.4 History, Recents, Continue watching

- **Never store a source URL as the thing to replay** (debrid links expire within hours). Key
  addon plays as `addon://{type}/{encodeURIComponent(videoId)}` in `videoHistoryStore`, with the
  `addon` context (8.1) and poster. Teach `isReplayable` and `NavigationService.isNetworkStream`
  the `addon` scheme.
- Opening such an entry (Recents, Discover's Continue watching, title page Resume) → fetch
  sources → auto-pick "Last used" if found (else S6) → play from the saved position.
- Recents shows them with the addon poster (no frame extraction: `ThumbnailService` must skip).
- "Save for later" (bookmark on S5) = a history entry at position 0 with a `saved` flag; shown in
  Discover's Continue watching. No separate library (decision 13).

### 8.5 Things that stay off for addon plays

- **Haptics:** the engine analyses the film's whole audio (`haptic/HapticAnalysis.kt`); for a
  stream that means downloading the film. Off, as for all streams.
- **Recap:** off for streams today (`usePlayerRecap.ts`: `isNetworkStream` → not eligible). It
  only needs subtitle cues + an IMDb id, so it **could** work with addon subtitles: later.
- **Auto-sync of subtitles** is not off: on streams it uses the built-in subtitle or the audio the
  player plays (`useSubtitleAutoSync.ts`; `d288a89`, `ba8a055`). Manual sync and "pick a line" work.
- Bookmarks/chapters: as for other streams.

### 8.6 Live TV channels (`tv` type)

- **Rows:** `tv` catalogues show as rows of square tiles (`posterShape` usually `square`, else
  the poster cropped to square). Catalogues whose `extra` requires `date` (programme guides) are
  skipped. `channel` type (YouTube) rows are hidden.
- **Channel page (S5b):** from `/meta/tv/{id}.json` if an addon has it; else the MetaPreview.
  `hasScheduledVideos`/`videos` schedules are ignored (no guide in this release).
- **Sources:** `/stream/tv/{channelId}.json` (channel id, not a programme id). Usually HLS
  `.m3u8`, often with `proxyHeaders.request` (User-Agent, Referer, Origin): send them (8.1).
  Some point to a proxy service URL (e.g. a MediaFlow proxy): just another http link.
- **Player in live mode:** media3 reports `isCurrentMediaItemLive`. Check in Session 6b what
  `GlidePlayer` does with a live HLS today (seek bar, duration, resume). Wanted: a LIVE badge
  instead of the end time; seek bar only within the window the stream keeps ("seekable range"),
  with a "Go live" button when behind; no resume prompt; no Up Next; history keeps the channel
  as "watched recently" without a position (Recents shows it, opening it plays live).
- **Errors:** live feeds die often: on a playback error, try the next source of the same channel
  once, then show the error card with "Choose another source".
- **Headers are per source**: store them with the source only in memory; history keeps only the
  channel id (8.4 rule: re-fetch sources).

---

## 9. Code plan

> **History** (9.1–9.3 are built; the code differs in places). 9.4's test tools are still usable.

### 9.1 New files (JS)

- `src/services/addons/types.ts` — Manifest, Catalog, MetaPreview, Meta, Video, Stream, Subtitle.
- `src/services/addons/parse.ts` — lenient parsing/normalising of every response (string/object
  resources, legacy extras, relative logos, unknown fields dropped, size caps). Pure; unit-tested.
- `src/services/addons/url.ts` — base from manifest link, `stremio://`, building resource URLs
  with extras, redacting for logs. Pure; unit-tested.
- `src/services/addons/route.ts` — handles(addon, resource, type, id), rows, searchable
  catalogues, id bridging. Pure; unit-tested.
- `src/services/addons/http.ts` — `AddonHttp` (5.6).
- `src/services/addons/AddonService.ts` — install/preview/refresh/remove, rows, page, meta,
  streams (async iterator per addon), subtitles.
- `src/services/addons/streams.ts` — filtering, grouping, labels/tags, last-used match. Pure.
- `src/store/addonStore.ts` — zustand + MMKV `glide_addons` (5.2).
- Screens: `src/screens/addons/AddonsScreen.tsx` (S1), `AddonDetailScreen.tsx` (S3),
  `DiscoverScreen.tsx` (S4), `CatalogScreen.tsx` (S4b), `DiscoverSearchScreen.tsx` (S4c),
  `TitleScreen.tsx` (S5, S9 layout on TV), `TvAddAddonScreen.tsx` (S10).
- Components: `src/components/addons/AddAddonSheet.tsx` (S2/S2b/S2c), `SourceSheet.tsx`
  (S6/S6b; side panel on TV), `Posters.tsx` (poster card, row, skeleton, row error).

### 9.2 Changed files

- `src/navigation/RootNavigator.tsx` — Discover tab/rail item (only when rows exist); stack
  screens.
- `src/types/index.ts` — route params (`Addons`, `AddonDetail`, `Catalog`, `DiscoverSearch`,
  `Title`, `TvAddAddon`), `VideoPlayer.addon`.
- `src/screens/SettingsScreen.tsx` — "Addons" section/row.
- `src/screens/VideoPlayerScreen.tsx` + `src/hooks/video-player/usePlayerTracks.ts` +
  `SubtitlePickerService.ts` — addon subtitles group; addon context; next episode; errors.
- `src/store/videoHistoryStore.ts`, `src/services/NavigationService.ts`,
  `src/screens/RecentsScreen.tsx`, `ThumbnailService.ts` — `addon://` entries.
- `android/.../player/GlidePlayerView.kt` — long timeouts flag; placeholder detection.
- `android/.../smb/Smb.kt` → shared `Secrets` + a `GlideSecrets` JS module.
- `AndroidManifest.xml` — `ACTION_SEND` `text/plain` on the main activity (share a link to Glide
  → S2). **Not** a `stremio://` scheme (it would grab Stremio's links and use its name).
- `GlideNativeModule.API_LEVEL` bump (JS checks it before showing the TV QR and timeouts).
- Backup rules: exclude `glide_addons`.

### 9.2a Share to Glide

A link shared from the phone's browser (text containing `…/manifest.json` or `stremio://…`) opens
the Add sheet with it filled in. Other shared text: ignored (Glide isn't a text target otherwise).

### 9.3 Phone → TV link transfer (S10)

Native, TV only: a tiny HTTP server (`java.net.ServerSocket`, no new library) on a free port,
bound to the Wi-Fi address. `GET /a/{code}` serves one small HTML page (a paste field + Send);
`POST /a/{code}` with the link → JS opens S2 with it. Random 128-bit `code`; stops after one
link or 5 minutes or leaving the screen. QR drawn with an existing dependency if any (check
`react-native-svg` + a small QR encoder; else ~200 lines of a pure-TS encoder with a test).

### 9.4 Test tools (ground truth by script)

- `__tests__/addons/*.test.ts` — parse/url/route/streams with **fixture manifests** captured from
  the real addons in section 4 (secrets stripped) plus edge cases (relative logo, PWA manifest,
  legacy extras, object resources, `tmdb:` ids, empty `resources` + `configurationRequired`).
- `scripts/mock-addon.js` — a local Node addon server for device tests: rows of Blender open
  movies (public CC links), a series with seasons, sources with headers, a redirecting source, a
  placeholder source (`/videos/downloading_v3.mp4`), a slow addon (25 s), a failing addon (500),
  a Cloudflare-like HTML answer, a subtitles addon (SRT, cp1251 file, ASS). Run on the PC;
  phone/TV add `http://<pc-ip>:7000/<variant>/manifest.json`. Store screenshots use this too.

---

## 10. Steps (sessions)

> **History.** Built; Session 8 was skipped. Current work: `docs/status.md`.

Each session ends with: `npx tsc --noEmit`, `npx jest`, `./gradlew assembleDebug` (when native
changed). Device checks are batched into the device sessions. Commit per session on `main`
(AGENTS.md format, no Claude trailer).

- [x] **Session 1 — engine (no UI).** 9.1 types/parse/url/route/streams/http/AddonService/
  addonStore; fixtures + tests; `scripts/mock-addon.js`. Check: jest covers every row of section
  4's table and 5.1–5.5's rules.
- [x] **Session 2 — native bits.** Shared `Secrets` + `GlideSecrets`; player timeouts flag and
  placeholder detection + `addon_not_ready`; `ACTION_SEND text/plain`; backup exclusion;
  `API_LEVEL` bump. Unit test for the placeholder URL matcher (Gradle).
- [x] **Session 3 — Settings › Addons.** S1 (with the Stremio help line and the adult switch),
  S2/S2b/S2c/S2d, S3, share-to-Glide, clipboard offer, remove/replace/reorder, refresh, adult
  switch behaviour (decision 8), `ADDONS_ENABLED` flag. TV: reorder buttons.
- [x] **Session 4 — Subtitles from addons** (useful on its own: works for local films).
  S7 group, local-film imdb route, charset, `stream.subtitles`.
- [x] **Session 5 — Discover.** S4, S4b, S4c (+ local results), skeletons/errors, tab/rail
  appearance rule, paging, caching.
- [x] **Session 6 — Title page + sources + playback.** S5, S6/S6b, player `addon` context,
  history `addon://`, Recents/Continue watching, Resume, Save for later, next episode +
  bingeGroup, external-app sources.
- [x] **Session 6b — Live TV.** `tv` rows (square tiles), S5b channel page, live player mode
  (8.6: LIVE badge, seekable window, Go live, no resume/Up Next), fallback to the next feed,
  history entry without position. Mock: an HLS "channel" (a Blender film as a looping HLS
  stream) with required headers, and a dead feed.
- [x] **Session 7 — TV.** S8, S9 side panel, S10 transfer server + QR, focus order everywhere.
- [ ] **Session 8 — one device session (phone + Mi TV)** with `mock-addon.js` and the owner's own
  addons. Script-driven: add each mock variant, open rows, page, search, play film + episode,
  next episode, placeholder, slow/failing addon, headers source, live channels (Go live, feed fallback), subtitles (SRT/cp1251/ASS),
  resume from Recents after the source URL changed, TV D-pad through every screen, phone→TV QR.
  Read results from logcat (`[Addons]` lines) and `uiautomator dump`, not by eye.
- [x] **Session 9 — paperwork.** (Session 8 skipped by the owner, 2026-12-01.) `docs/privacy.html` (10.4), Data safety (declare, decision 15),
  content rating questionnaire (portal + adult opt-in), listing text (no "Stremio", no "free
  movies", no "live TV channels" wording that suggests TV networks), screenshots (mock addon + Blender
  films), release notes `release-notes/X.Y.Z.txt` (≤ 500 chars), README line.

**Next (planned 2026-12-03):** `docs/ux-overhaul.md` — source ranking, automatic fallback,
Recommended sources, ease of use and accessibility. Its Session 5 runs the device checks
skipped in Session 8.

### 10.1 Later, maybe

Recap on addon plays (8.5); a programme guide for live TV; Trakt progress sync;
"Export addons" to a file; trailers; per-addon "Retry" on Discover rows; channel (YouTube) type
never (needs a YouTube extractor; against YouTube terms).

### 10.4 Privacy policy draft (for `docs/privacy.html`)

> **Addons.** You can add addons: web services run by other people, which you choose by pasting
> their link. When you use one, Glide sends it what's needed to answer: what you searched for,
> which film or episode you opened, and the usual details of any web request (your IP address and
> Glide's name and version). Those services have their own privacy policies; Glide doesn't control
> them. Glide keeps addon links encrypted on your device and doesn't send them, or what you watch
> through them, to us.

---

## 11. Open questions

> **History.** All answered.

Owner questions: all answered 2026-11-23 (section 2). Left for the sessions:

1. ~~Check in Session 6b: what the player does with a live HLS today (8.6).~~ Answered in
   Session 6b (see its Status entry).
2. ~~Adult-addon wording in the content rating questionnaire~~ Answered in Session 3
   (**unverified live**: the questionnaire is inside the Play Console, behind the owner's sign-in;
   Session 9 reads the real questions and adjusts). The IARC questionnaire has no free text: it
   asks yes/no questions per kind of content (violence, sexuality, language, drugs, gambling …)
   about **the app's own content**, then about interactive features. Answers for Glide:
   - Category: keep the one Glide has now (a media player: "Utility, productivity,
     communication or other", or "Entertainment" if that's what is set).
   - Sexual content / nudity in the app itself: **No**. Glide ships no content and lists no
     addons (decision 1).
   - "Does the app give access to content from the internet that you don't control" (worded as
     unrestricted internet / browsing / users can find content): **Yes**. This is where addons,
     and the adult opt-in behind them, belong. Expected result: the "Unrestricted internet"
     interactive element on the rating; the age rating may or may not go up.
   - Users interact / share content with each other: **No** (no accounts, nothing is shared).
   - If any question asks about content behind an age gate or a setting: say adult addons are
     off by default and need "Allow adult addons", which asks the user to confirm 18 or over.
   Keep the same honesty in the listing: no adult wording there.
3. ~~Does Stremio keep `:` unencoded in ids in paths~~ Answered in Session 1: Glide keeps `:` as
   is (`tt0108778:1:1`), as the docs write it; `:` is legal in a path and SDK servers decode
   either form. Everything else is percent-encoded.
4. ~~What `SubtitleParser`/`SubtitlePickerService` already do about charsets~~ Answered in
   Session 4: neither decodes; `SubtitlePickerService` reads every file through native
   `readSubtitleText` (`player/SubtitleText.kt`, also used by SMB sidecars and zips): a BOM
   names UTF-8/16, else strict UTF-8, else **windows-1252**. So no "�" ever appears, but a
   cp1251 Russian file came out as Latin garbage. Now the caller can pass the language's code
   page (`codePage()` in `services/addons/subtitles.ts`: cp1250 Central European, 1251 Cyrillic,
   1253 Greek, 1254 Turkish, 1255 Hebrew, 1256 Arabic/Persian/Urdu, 1257 Baltic, 1258
   Vietnamese, 874 Thai, GBK/Big5/Shift_JIS/EUC-KR); strict UTF-8 still comes first.
5. ~~How Up Next/auto-play is built today~~ Answered in Session 6: no playlist object. The player
   works out `hasNext`/`handleNext` from the folder's videos (`albumVideos`, or the opening app's
   list); the Up Next card shows when the credits start (or at the end), counts down with
   "Auto-play next" or "Play all", and calls `handleNext`. Addon shows plug into the same three
   values: `useAddonNext` supplies the next episode, so `hasNext` is true, `handleNext` plays it,
   and the card shows its name. The countdown, the credits trigger, the setting and the error
   card's "Next video" all come along unchanged.

---

## 12. Owner to-do

> **History.** Current work: `docs/status.md`.

- [x] Confirm section 2 decisions (2026-11-23).
- [x] Confirm "no accounts" (section 1) (2026-11-23).
- [ ] Have one or two of your own addon links ready for Session 8 (e.g. a media-server bridge or
      a subtitles addon). The mock covers everything else.
- [ ] Session 9: Play Console Data safety + content rating answers (drafted 2026-12-01 in Status; you submit).

---

## 13. Status

> **History**, except the Play plan, owner decisions and release checklist at the end. Old entries are as written: the Discover tab rule is now decision 11, addons ship in 4.0.0 (`release-notes/4.0.0.txt`; 3.3.0 shipped with them switched off), and `glide-play-screenshots` is a folder on the owner's Desktop, not in the repo. Current work: `docs/status.md`.

**2026-11-23: research done, design final, plan written.** Nothing built yet.

**2026-11-23: owner answered every open question.** Changes from the first draft: adult addons
allowed behind an off-by-default switch (was: refused); one in-app "Stremio" help line (was:
never); live TV channels in the first release (was: later; new S5b, 8.6, Session 6b); release
together with other features (was: alone; `ADDONS_ENABLED` flag added). Confirmed as drafted: no
accounts, Data safety declared, Discover as its own tab, phone→TV QR, subtitles for local films.
Design now 17 screens (added S2d adult, S5b live channel; S1 gained the switch and help line).
Next: Session 1.

**2026-11-23: Session 1 done (engine, no UI).** Files: `src/services/addons/` (`types`, `parse`,
`url`, `route`, `streams`, `http`, `AddonService`), `src/store/addonStore.ts`,
`scripts/mock-addon.js`, `__tests__/addons/` (46 tests; fixtures are real answers captured
today, trimmed). Checks: tsc, eslint, jest (47 suites) pass; the mock answered over a real socket.
Learned from real answers, now handled:
- Cinemeta episodes give `number` beside `episode`; older addons only `number`.
- Kitsu episodes carry their own `imdb_id`, `imdbSeason`, `imdbEpisode`: used to ask `tt`-only
  addons for anime episodes. Kitsu's `imdb` link points at kitsu.io, so links alone aren't enough.
- Cinemeta catalogues send both `extra` and the old `extraRequired`; both are read.
Choices made:
- Id bridging is per addon: an addon that knows the title's own id gets it, the others get the
  IMDb form. (Plan said: bridge only when no addon knows the id. This asks more addons, never fewer.)
- `streams()` and `search()` report each addon by callback as it answers, not by async iterator.
- Not-JSON answers (Cloudflare checks, a website's own `manifest.json`) count as "didn't answer"
  or "not an addon".
- Added `APP_VERSION` to `src/native/GlideNative.ts` for the `Glide/<version> (Android)` header.
Limits until Session 2: the store uses a native `GlideSecrets` module that doesn't exist yet, so
installing an addon on a device fails with a clear error; tests use a fake. The mock's films
now come from archive.org and download.blender.org (Google's old sample videos are gone).
Run the mock: `node scripts/mock-addon.js`, then add `http://<pc-ip>:7000/films/manifest.json`.
Next: Session 2.

**2026-11-23: Session 2 done (native parts). Native API level 27.** Built:
- `com.glide.app.Secrets` (moved out of `smb/Smb.kt`, same Keystore key alias `glide_smb`, so
  saved SMB passwords open as before) and the `GlideSecrets` JS module (`encrypt`/`decrypt`,
  promises; decrypt rejects when the key is gone). Installing an addon now works on a device.
- Player: source prop `addon: true` (from the route param `addon: AddonPlayContext`, type in
  `services/addons/types.ts`) → 60 s connect/read timeouts and `player/AddonSource.kt`, which
  checks the address after redirects and stops with error `addon_not_ready` on a placeholder
  clip on the same host. The error card says "This source isn't ready yet" until Session 6 adds
  "Choose another source". Gradle test `AddonSourceTest`.
- Share to Glide: `ACTION_SEND text/plain` on the main activity. `onSharedAddonLink(handle)` in
  `src/native/GlideNative.ts` gives the link that started the app and each one shared later;
  `sharedAddonLink()` in `url.ts` keeps only `…/manifest.json` / `stremio://` links (tested).
  Nothing calls `onSharedAddonLink` yet: Session 3 subscribes to it and opens the Add sheet.
- Backup: new `res/xml/data_extraction_rules.xml`.
Learned: `allowBackup="false"` doesn't stop phone-to-phone transfer on Android 12+ (Glide targets
36), so the Telegram session was never kept out of it as `Td.kt` said. The new rules keep
`tdlib/` and `mmkv/glide_addons` out of both cloud backup and device transfer.
Choices made:
- The placeholder check wraps the HTTP data source only for addon plays; its exception is a
  `FileNotFoundException`, so media3 doesn't retry (each retry would fetch the clip again) and
  Glide's own retry policy is skipped.
- Shared text goes to JS through `GlideNative` (`takeSharedText` once + a `GlideSharedText`
  event for new intents), not React Native's `Linking`, which only sees `VIEW` links.
- SMB keeps calling its own `GlideSmb.encrypt`; both use the same `Secrets`.
Left: until Session 3, Glide shows in the share sheet for any text and ignores it.
Next: Session 3.

**2026-11-23: Session 3 done (Settings › Addons). Native API level 28.** Built:
- `ADDONS_ENABLED` in `src/utils/constants.ts`: off removes the Settings section, both screens
  and the shared-link handling.
- Settings: new "Addons" section above "Storage", one row with the count (adult ones counted
  only while allowed).
- S1 `src/screens/addons/AddonsScreen.tsx`: explainer card (the one "Addons made for Stremio work
  here." line), installed list (logo or first letter, name, "what it adds" line, switch, drag
  handle on phones), "Add addon", order footnote, "Allow adult addons" (off by default).
- S2/S2b/S2c/S2d `src/components/addons/AddAddonSheet.tsx`: link field + Paste, a "Use the copied
  link" offer read once each time the sheet opens and again on coming back to Glide (after the
  addon's website), preview card with chips and rows, Already added, Replace, sources-only note,
  setup steps + Open website (`{base}/configure` in the browser), adult blocked + "Go to
  setting" (closes the sheet, scrolls to the switch, TV focus on it), adult warning when allowed.
- S3 `src/screens/addons/AddonDetailScreen.tsx`: header, description, "Set up on its website"
  (if configurable), Remove with a confirm dialog, "Rows in Discover" switches, "What it does",
  TV-only Move up / Move down. A link that can't be opened says "Add it again" (red line in S1,
  a card with the button in S3, which opens the Add sheet); re-adding it turns it back on.
- Share to Glide: `RootNavigator` subscribes to `onSharedAddonLink`; `services/addons/handoff.ts`
  holds the newest link until navigation is ready and onboarding is done, then opens S1 with the
  sheet and the link filled in.
- Manifest refresh: `refreshManifests()` (at most once a day per addon) each time S1 is shown.
  Session 5 should call it when Discover opens too.
- Native: `GlideNative.readClipboard` (React Native no longer has a clipboard; one Kotlin method
  instead of a new library). API level 27 → 28.
- Store: `shownAddons()` (the list S1 shows) and `move()` now counts places among shown addons
  (`moveAmong`), so an adult addon hidden by the switch keeps its place. `route.ts`:
  `offerLabels`/`offersLine` for the chips and the S1 line.
- Tests (engine.test.ts, 7 new): adult hide/show in list and use, reorder with a hidden addon,
  `moveAmong` edge cases, replace keeps place and row choices, re-adding a broken link, the
  "what it adds" words, shared-link handoff.
Choices made:
- Turning "Allow adult addons" on asks for confirmation ("Only for people 18 or over"); off is
  instant. Not in decision 8's text; added because it makes the opt-in an explicit one for the
  content rating (question 2).
- The design's "Catalogue/Streams" chips and the "ends in manifest.json" hint broke the copy
  rules: the app says Rows, Search, Sources, Subtitles and "Copy the addon's link."
- Preview runs on Paste, on the copied-link offer, on the keyboard's Go and on "Check link";
  not while typing (half-typed hosts would be fetched).
- TV Move up/down buttons are never disabled at the ends (a disabled button drops the D-pad
  focus); `move()` stops at the ends instead.
- Drag has no auto-scroll (a handful of addons fits on a screen; `QueueList` has it if needed).
Learned: the React Compiler lint flags `sv.value = …` on shared values passed as props; Reanimated
4's `sv.set()`/`sv.get()` pass it. Android 12+ shows its own "Glide pasted from your clipboard"
note when the sheet reads the clipboard; that is expected.
Left: not run on a device yet (Session 8). Glide still appears in the share sheet for any text
and ignores what isn't an addon link.
Next: Session 4.

**2026-11-23: Session 4 done (subtitles from addons). Native API level 29.** Built:
- S7: the player's subtitle panel gets an **"Addons"** tab between "Built-in" and "Files" (the
  real panel has tabs Built-in / Files / Online, not the design's "In the video" / "More"
  groups; the tab sits where the design put the group). Shown only when addons gave at least one
  subtitle, so without addons the panel is exactly as before. Each row: the label or language
  name ("English", repeats of one addon numbered "English 2"), the addon name under it, "SDH"
  when the label or file name says SDH/CC/HI/hearing impaired ("hi" alone isn't SDH in a Hindi
  file). Picking one reads, parses and runs the existing SDH check on the cues, like a file from
  the phone; a spinner on the row while it loads; a failed one says so in the panel.
- `hooks/video-player/useAddonSubtitles.ts` asks once per video, only when `ADDONS_ENABLED` and a
  switched-on subtitles addon exist (checked without opening any link):
  - films from the phone, SMB or Telegram: the route's `imdbId`, **else the player looks it up
    with `ContentDetector.classify` itself** (SMB and Telegram skip the details screen, and
    Next/Previous never carried `imdbId`, so most plays had none); `tt…` or `tt…:{s}:{e}` from
    `FilenameParser`; `filename` = the video's name; `videoSize` from the file (phone) or the
    folder listing (SMB); Telegram has no size lookup, so none is sent;
  - addon plays: `AddonPlayContext` gained `subtitles`, `filename`, `videoSize`, `videoHash`
    (Session 6 fills them from the source); its own subtitles are listed first, then subtitle
    addons asked with `addon.type`/`addon.videoId`.
- `services/addons/subtitles.ts` (pure): language names for ISO 639-1/2 codes, `codePage`,
  `isSdhSubtitle`, `localVideoId`, `subtitleEntries` (order kept, the same file once).
- Charset (question 4): `readSubtitleText(uri, legacyCharset)`; `SubtitleText.decode(bytes,
  legacy)` uses it only when the bytes aren't UTF-8; unknown names fall back to windows-1252.
- External subtitles carry `source: 'addon'` (also saved with the restored copy), so an addon
  subtitle is ticked in the Addons tab and not repeated under Files.
- Tests: `__tests__/addons/subtitles.test.ts` (names, code pages, SDH tag, imdb video id,
  merging); engine.test.ts: the mock's list for a local film (request path, tags, code page),
  its cp1251 file decoded with the chosen code page, its ASS file parsed, the episode request.
  Gradle `SubtitleTextTest`: cp1251/cp1256 with the code page, UTF-8 never takes it, unknown name.
Learned: `SubtitleParser.parseASS` assumed the usual ten event columns and dropped every line of
an ASS file with its own `Format:` line (the mock's has five). It now reads the columns from the
`Format:` line (Text is always last); files without one parse as before.
Choices made:
- A tab, not a group inside Built-in: Built-in means "in the file", and the tab keeps today's
  tabs untouched when there are no addon subtitles.
- Asked when the player opens (not when the panel opens), so the tab is there on first open.
- The OMDB lookup for SMB/Telegram/next episode runs only for people with a subtitles addon;
  the same lookup the details screen makes for every local film.
- Rows are named "English · Addon name" internally (unique), shown as title + caption.
Left: not run on a device yet (Session 8: SRT, cp1251 and ASS from the mock, on phone and TV).
Addon plays don't bridge ids for subtitles yet (a `tmdb:` source asks only addons that know
`tmdb:`): Session 6 can pass the title's meta to `AddonService.subtitles`.
Next: Session 5.

**2026-11-23: Session 5 done (Discover). No native change; API level stays 29.** Built:
- Tab rule (decision 11): `discoverShown()` in `services/addons/discover.ts`; `MainTabs` adds a
  "Discover" tab (compass icon) after Recents only while a switched-on, allowed addon whose link
  opens offers a row not hidden in Settings. Phones: Home, Recents, Discover, Music, Settings; TV
  rail: after Recents. No addons: the bar and rail are exactly as before. Known without opening
  links; a link that turns out broken removes the tab once the links are opened.
- S4 `screens/addons/DiscoverScreen.tsx`: large title, a search field that opens S4c, type chips
  (All + each row type, labels per 3.2; none when only one type), a row per catalogue (name, addon
  name, "See all"), grey pulsing tiles while a row loads, "Couldn't load · Retry" per row, rows
  that answer empty are left out, "Your addons have nothing to show right now" + "Manage addons"
  once every row answered with nothing or failed. `refreshManifests()` on each focus. A marked
  place for Continue watching (Session 6).
- S4b `CatalogScreen.tsx` (route `Catalog { row }`): 3 columns (TV 6), genre chips from the
  row's `genre` options (All = none; single choice), endless paging with the engine's `pager`
  (nextSkip/takePage), skeleton first, spinner after, Retry at the end on a failed page.
- S4c `DiscoverSearchScreen.tsx` (route `DiscoverSearch`): one row per searchable catalogue in
  addon order (skeleton until it answers, Retry per row, empty answers left out), then "On this
  phone" ("On this TV") from `useVideoSearch`; 400 ms pause, at least 2 characters.
- `components/addons/Posters.tsx`: `PosterCard` (Touchable: on TV the shared white 3 dp ring and
  1.05 grow; picture with `resizeMethod="resize"`, else the name on a fill), `PosterRow`
  (horizontal FlashList), `RowHeader`, `SkeletonRow`, `RowError`. Tiles 112 dp wide (TV 136),
  landscape 16:9 wider; `tv` rows square (8.6).
- `useActiveAddons()` in `addonStore.ts` (null until links are opened); `usePulseStyle()` taken
  out of `Skeleton.tsx` for the poster bones.
- Tests: `__tests__/addons/discover.test.ts` (tab rule incl. off/hidden/broken/adult/search-only/
  channel, row filtering tv/channel/date, tile shape, type chips, search length and debounce with
  fake timers); engine.test.ts: failing and HTML rows reject their page, a pager stays ended
  without asking again.
Choices made:
- Tapping a poster does nothing visible yet: every poster goes through `openTitle()` in
  `Posters.tsx`, which Session 6 points at the title page.
- Every row's first page is asked at once when Discover opens (small JSON, cached 5.6; OkHttp
  limits requests per host); the vertical FlashList draws only the rows near the screen, so
  posters load for about as many rows as fit (7.5). Rows show their first page only; See all pages.
- Rows whose first page is empty are hidden rather than shown empty; failed rows stay with Retry.
- Type chips only with two or more types (a lone "All" + one type chip filters nothing).
- The focus ring is the shared Touchable's (white in the dark theme, 3 dp, 1.05 on TV) around the
  whole card, not only the picture. S8's "focused title's details above the rows" is Session 7.
- The phone design's field on Discover is a button that opens the search screen, as on TV.
- Search's local result rows play on tap and on "more" (no options sheet there).
Left: not run on a device with addons yet (Session 8). The mock has no `tv` row yet (Session 6b
adds the HLS channel). Rows don't page sideways (See all does).
Next: Session 6.

**2026-11-23: Session 6 done (title page, sources, playback). No native change; API level stays 29.** Built:
- S5 `screens/addons/TitleScreen.tsx` (route `Title { type, id, preview?, sheet? }`): details from
  `AddonService.meta` (first answer wins, else the row's item), backdrop with a fade, title, info
  line (year · type · N episodes · genres · ★ rating), description (3 lines, tap for more), main
  button (Play / Resume / Resume S1 E2 / Play S1 E1 / Play the next one after a finished episode),
  Save for later (bookmark toggle), season chips (Specials last), episode rows (thumbnail,
  progress, "Watched" / "12:34 left" / year, overview). `defaultVideoId` or no episodes = a film.
  A film no addon gives sources for: no Play, "No addon offers sources for this". Back arrow on
  phones only (TV: Back).
- Every poster (Discover, See all, Search) opens it through `useOpenTitle()` in `Posters.tsx`.
- S6/S6b `components/addons/SourceSheet.tsx`: one row per addon still answering (spinner), sources
  as they come in, grouped by addon in user order (`ListRow`: first text line, quality · size ·
  tags, "Last used" badge, which is also where the TV focus starts), addon chips with counts when
  two or more addons have sources, "<addon> didn't answer" + Retry (asks only that addon), "No
  sources to play" + Manage addons / Try again, "Open in another app" (browser, or `androidTvUrl`
  on TV; only http/https/intent links), "This source isn't ready yet" note, footnotes from the
  design. The sheet's open state is the route's `sheet` param, so the player can reopen it.
- `services/addons/play.ts` (pure): history keys, episode order, the main button's choice, Last
  used from history, `playerParams`, `sheetView` (the sheet's states), `autoPick` (what plays
  without asking), `continueWatching`, `titleRoute`, `externalLink`.
- Engine: `streams()` gained `onStart` (who will be asked, for the spinners) and `only` (Retry);
  `AddonService.pick()` waits for last time's source or the only one (next episode).
- Playback: `VideoPlayer` with `playerParams` (8.1): headers from the source, `AddonPlayContext`
  with the source's subtitles, file name, size and hash for Session 4's tab. Subtitle requests for
  addon plays now pass the title's details, so `tmdb:`/`kitsu:` titles get IMDb-bridged subtitles.
- `addon_not_ready` → back to the title page with the sheet open and the "isn't ready" note. The
  error card has "Choose another source" for addon plays.
- History (8.4): the player keeps addon plays under `addon://{type}/{videoId}` (`historyPath`),
  with the title, episode, addon, `bingeGroup`, quality and poster, never the source link or its
  headers. `isReplayable` and `isNetworkStream` know the scheme. `ThumbnailService` returns the
  stored poster, and Recents labels the entry "Addon". Opening one (Recents, Continue watching) goes
  to its title page; if it stopped part-way, the sheet opens and plays last time's source, and the
  player's usual resume prompt takes over.
- Save for later: `setSaved` in the history store makes an entry at 0 with `saved`. It stays out
  of Recents until it is played. Unsaving a title that was never played deletes the entry.
- Discover's Continue watching: one poster per title, newest first, with "S1 E2 · 12:34 left".
  Finished films drop out; shows stay, and their title page offers the next episode.
- Next episode (8.2): `hooks/video-player/useAddonNext.ts` takes the next video in the title's
  order (by season, then episode; Specials skipped) and plugs it into Up Next (question 5). When
  Up Next appears it looks for the source: same `bingeGroup`, else same addon and quality. If one
  is found it plays; if not, the title page opens with the sheet for that episode.
- Tests: `__tests__/addons/play.test.ts` (19: keys, stored context, replay route, saved entries,
  seasons/order/next, names, main button, params, Last used, next-episode choice, one-source rule,
  sheet states, Continue watching); engine.test.ts against the mock: who is asked and Retry asking
  one addon, a film's list (order, torrents/YouTube dropped, external kept, Last used, headers),
  next episode skipping Specials and picking the `bingeGroup`.
Learned: React Navigation 7's `popTo(name, params, { merge: true })` goes back to the title page
under the player and opens its sheet. When no title page is in the stack, it replaces the player
with one, so "Choose another source" always lands somewhere sensible.
Choices made:
- The sheet opens on Play and shows each addon answering. With exactly one playable source and
  nothing to open in another app, it plays as soon as every addon has answered. The plan said
  "without the sheet", but the per-addon spinners are part of S6b and the wait was otherwise blank.
- The next episode's source is looked for when Up Next appears (credits or end), not 30 s before
  the end. The credits trigger already exists, and Play waits for that one search.
- Seasons are chips, not a drop-down: no extra sheet, and they work with the D-pad.
- Last used comes from history (the newest play of the title), so no new store was needed.
- The sheet opens only once the title's details are in, so the addons are asked once, with the
  episode's own ids.
Left: not run on a device yet (Session 8). The TV layout of the title page (S9, side panel) is
Session 7. Live channels (`tv`) open this title page for now; Session 6b gives them S5b.
Next: Session 6b (live TV).

**2026-11-23: after Session 6, on the phone (owner).** Owner checks:
- Torrentio showed "No sources to play". It does answer (500 sources for a film, 282 for an
  episode, in 0.5 s), but every source is a torrent, and decision 2 drops them. Not a bug.
- **Owner: Torrentio must work in Glide.** Research on 2026-11-23 found four options:
  - an engine inside Glide (high Play risk: the profile of Stremio's January 2026 removal);
  - **bring your own engine**: Glide turns a torrent source into a link to the user's TorrServer
    (TorrServe on the phone or TV, or a PC), `http://host:8090/stream?link=<hash>&index=<file>&play`,
    or Stremio's server `http://127.0.0.1:11470/<hash>/<file>`, and plays that web link. Glide
    keeps no torrent code;
  - a second app outside Play;
  - as now (Glide as Stremio's player).
  Recommended: bring your own engine. **Awaiting the owner's yes before decision 2 changes.**
- Layout: a film's page had empty space under Play. Now **a film's sources are listed under
  Play** (asked once the details are in). Play uses the Last used source, else the first. Each
  source in the list plays that one. The list has the same states as the sheet. Resume and "Choose
  another source" use the list on the page instead of the sheet. Then director and cast (from
  `links`) and the running time in the info line. Shows keep the sheet for episodes. The sheet's
  caption no longer sits further in than its heading. `SourceSheet.tsx` now exports `useSources`
  and `SourceList`; `play.ts` gained `bestSource` and `credits` (tested).

**2026-11-26: Session 6b done (live TV). Native API level 30.** Built:
- What the player did with a live HLS before (question 1, read from the code): native already
  loaded it as live (`isLive` in the load event, duration 0) and went back to the live edge when
  it fell out of the window; JS ignored `isLive`. Progress then reported the window itself: the bar
  showed the window's length as the end time, the place jumped back a segment at each playlist
  refresh, history saved that place, and the resume prompt offered it next time. No Up Next
  (credits are skipped for live, and a channel has no next episode).
- Native (`GlidePlayerView.eventMap`): for a live stream, duration = its live point (media3's
  default position: the window less the hold-back) and the place is capped there. Played live, the
  place stays at the end while the window slides, so the bar reads how far behind you are and
  "Go live" is a seek to the end. Streams that never learn a length (RTSP) are as before.
- Player: `isLive` in the player state. The time row shows a red LIVE badge instead of the times;
  more than 10 s behind, the time behind on the left and a "Go live" button (also plays) instead
  of the badge. Channels (`addon.type === 'tv'`): no resume prompt. No live stream saves a place:
  the history entry from the view count stays without one, and Recents labels it "Live".
- Fallback (8.6): the channel page gives the player the next feed in list order (wrapping);
  on an error (not `addon_not_ready`) the player replaces itself with that feed once, with its
  headers, and without a further fallback; then the error card with "Choose another source". The
  fallback lives in the route params only; `storedContext` drops it.
- S5b (a `tv` branch of `TitleScreen`): square logo (poster, else logo, else a TV icon), name,
  LIVE pill, addon name, description, "Watch live", feeds listed below (the film layout), the
  footnote, "More from <addon>" (that addon's first channel row, without this channel; opening
  one pushes a new page). No bookmark. `isChannel()` in `play.ts`: a channel is played by its own
  id and counts as a film, so a guide in `videos` is ignored and there is no Up Next.
- History: opening a channel from Recents always plays (last time's feed, else the only one);
  channels stay out of Discover's Continue watching.
- Mock: variant `live` (`http://<pc-ip>:7000/live/manifest.json`): channel 1 (live feed that needs
  `X-Glide-Mock` + `Referer`, then a dead one), channel 2 (dead first: tests the fallback),
  channel 3 (dead only, no logo: the error card), a Guide row needing `date` (skipped). The
  live feed is Big Buck Bunny from Mux's public HLS test copy, 63 segments of 10 s, as a
  3-minute window that slides every 10 s on the PC's clock and loops with a discontinuity.
- Tests: engine.test.ts (rows, guide ignored, feeds and headers, fallback once and not stored,
  header check, the playlist sliding and looping); play.test.ts (Continue watching, Recents route).
Choices made:
- The bar spans up to the live point, not the whole window: the last part of the window (the
  hold-back) is where the player waits for new segments; seeking into it only rebuffers.
- "Go live" shows past 10 s behind (about one segment): closer than that, the place moves in
  segment steps anyway.
- Rows, square tiles and skipping guide rows were already done in Session 5; unchanged.
Left: not run on a device yet (Session 8: watch channel 1 live, pause past 10 s and Go live,
channel 2 switching feeds, channel 3's error card, Recents → plays live, the D-pad reaching Go
live on TV). The mock's segments come from test-streams.mux.dev; if that goes, any HLS VOD with
even segments will do.
Next: Session 7 (TV).

**2026-11-26: Session 7 done (TV). Native API level 31.** Built:
- S10 phone → TV: the LAN page the TV's SMB sign-in already served (`smb/PhoneSignIn.kt`, QR by
  zxing, already a dependency) now takes a `Form`: the SMB login or one addon link. New
  `GlideNative.servePhoneLink`/`stopPhoneLink` and the `GlidePhoneLink` event; JS
  `servePhoneLink()` in `src/native/GlideNative.ts` (null on an older APK, so no QR there). On TV
  the Add addon sheet shows the QR and the address above the link field while it is open; a link
  sent from the phone fills the field and is checked, and Install stays on the TV. The phone's
  page says the link travels unencrypted on the home Wi-Fi, like the SMB one. On TV the "needs
  setup" steps say to use the phone when the TV has no browser and to send the new link by QR.
  Gradle test: a 6 KB link arrives whole.
- S9: `Sheet` has a `side` option: on TV a full-height panel at the right edge, sliding in from the
  right (phones: the bottom sheet as before). The episode source sheet uses it; the Last used
  source still takes the focus, Back closes it. The TV title page: the backdrop in the right 62%,
  faded into the page on its left and bottom, the details in a column on the left (55%), the
  episodes under them. Channels keep their logo layout, in the same left column.
- S8: Discover on TV shows the focused poster's name, year · type · genres · rating and two lines
  of its description above the rows (fixed height, so the rows don't move; it keeps the last
  poster while focus is on a chip or button). `PosterRow`/`PosterCard` gained `onFocusItem`.
- Focus: `Button` stays focusable on TV while `disabled` or `loading` and ignores OK instead (dimmed
  when disabled). Before, the title page's Play, which loads while sources come in, couldn't take
  the first focus, and the Add sheet's Check link dropped the focus while checking. Phones
  unchanged. The other addon screens were read through for D-pad stops: no other change needed.
Choices made:
- One page server for both forms instead of a second one (9.3 planned a new one): same code,
  same look, one thing to test.
- The address keeps the 8-letter code (about 40 bits) instead of the planned 128-bit one: it can
  be typed off the screen when the camera won't scan. A guessed code can only fill the TV's field;
  nothing is added without OK on the TV, and nothing listens once the sheet closes.
- The server runs while the sheet is open (not "one link or 5 minutes"), so a wrong link can be
  sent again; the page's "Send another" opens the form again. Posts up to 16 KB (was 4 KB) for
  links with settings built in.
- S10 is the Add sheet on TV, not a separate `TvAddAddonScreen`: the sheet already had the field,
  preview and Install.
Left: not run on a TV yet (Session 8: QR from the phone on the Mi TV, a long AIOStreams-style link,
the side panel's focus and Back, the TV title page with and without a backdrop, Discover's
details line while moving through rows).
Next: Session 8 (device session). Skipped by the owner 2026-12-01; see the entries below.

Live playback fixes (2026-12-01), after comparing with YouTube, Twitch, TiviMate and media3:
- Channels open at the live point, stay at 1x and reconnect at the live edge after a drop
  (1/2/4/8 s backoff, 15 s stall watchdog); a .ts or RTSP feed that "ends" reopens.
- Channels fail in 10 s, not 60; a failed feed walks all the channel's other feeds once each.
- The seek bar shows only with 30 s or more to go back in, and reads time behind live; no hold
  for 2x, no speed chip, no clock-time jump readout on live.
Later: channel up/down on TV (no public spec; needs the row's channel list).

**2026-12-01: Session 9 done (paperwork), Session 8 skipped (owner).** Written:
- `docs/privacy.html`: Addons row (search words, opened title, IMDb id + file name + size for
  subtitles on local/share/Telegram videos, links kept encrypted, nothing to Glide's server),
  "Send a link to your TV" row (LAN only), a choice line and a "no addons built in" line.
- Store listing (`glide-play-screenshots/store-listing.txt`, old text kept as
  `store-listing-3.2.txt`): an Addons paragraph, neutral words only. Owner pastes it.
- README section 9; `release-notes/4.0.0.txt` (draft, 367 chars; owner approves).

Owner, Play Console (not done by the agent; behind the owner's sign-in):
- **Data safety** → add: App activity → *In-app search history* and *Other actions* (titles
  opened): collected, not shared, processed ephemerally, required
  only if addons are used → "users can choose", purpose **App functionality**. Encrypted in
  transit and deletion: keep the current answers (an addon may use plain http).
- **Content rating**: re-run the questionnaire with open question 2's answers (section 11):
  app's own content none; unrestricted internet / users can find content **Yes**; users interact
  **No**; adult addons off by default behind a switch with an 18+ confirm.
- **Screenshots**: none taken (no device on adb). Keep the current ones; if adding one, use
  `scripts/mock-addon.js` with Blender films only, no real posters or channel names.
- Before tagging: the 3.3.0 notes, and the timing against the production re-application
  (`docs/play-launch-backlog.md`, re-apply ≥ 2026-12-10).

**2026-12-01: safest way to ship addons on Play (research; sources in the session's report, key
ones below).** Plan:
1. Production access first. Every build before it (fix updates for the re-application) is built
   with `ADDONS_ENABLED = false`. Addons ship only in a later full Play release, never turned on
   by OTA (Device and Network Abuse: OTA JS "must not allow potential violations"). OTA may only
   turn things off.
2. One review for everything: turn on Managed publishing; change listing, Data safety, content
   rating, privacy policy and upload the build, then "Send for review" once; publish after
   approval with a staged rollout. A rejection keeps the old version live and isn't a strike;
   a removal is (answer/9899234).
3. Listing: "bring your own sources" wording, no Stremio/live TV/IPTV/channels/free; a disclaimer
   like TiviMate/Kodi/Nuvio: "Glide does not host or provide any content. Sources you add are run
   by third parties not affiliated with Glide. Only use sources you have the right to watch."
   Screenshots: Blender films only, credited.
4. In the app: a one-time notice with that text when adding the first addon (accept to go on);
   a Terms of use page; a copyright contact (email) in the app and on the privacy page.
5. Remote off switch (and a host blocklist) for addons, checked at start, so a takedown can be
   answered in hours without a release.
6. Biggest real risk is rights-holder complaints, not Play's review: 36 IPTV players were pulled
   from Play in India in March 2026 (JioStar court order). Live TV is the riskiest part; owner
   decides whether it ships later.
Sources: support.google.com/googleplay/android-developer answers 9888072 (IP), 9888379 (Device
and Network Abuse), 9859654 (Managed publishing), 9859655 (content rating), 10787469 (Data
safety), 9899234 (enforcement), 14151465 (production access); blog.stremio.com/were-back-on-google-play/.

**Owner decisions on that plan (2026-12-01):**
- Nothing goes to Play until production access is approved (it was: owner, 2026-12-22). Then addons ship with the bug fixes
  in one full release (4.0.0). No OTA switching-on.
- Live TV ships in that release. If Play rejects the update over it, take live TV out of the
  Play build and send it again.
- In-app notice: no pop-up. A subtle line under the Settings › Addons card: "Addons are made by
  other people, not by Glide, and Glide doesn't host any content. Only add ones you trust, and
  only watch what you have the right to." (done 2026-12-01).
- Terms of use page: not needed.

**Play release checklist for the addons release (owner + agent, on the day):**
1. Agent: copyright contact (glidemediaplayer@gmail.com) in Settings › About and on
   `docs/privacy.html`; push the privacy page. (2026-12-22: the address is under Contact on
   `docs/privacy.html`; in Settings › About since 2026-12-23.)
2. Owner, Play Console: turn on Managed publishing first.
3. Owner: store listing from `glide-play-screenshots/store-listing.txt` (on the owner's Desktop, with the disclaimer
   paragraph and the copyright email); screenshots Blender films only.
4. Owner: Data safety and content rating, answers in the Session 9 status entry above.
5. Upload the build (tag), then "Send for review" once for all of it.
6. After approval: publish with a staged rollout starting at 20%.
- If a copyright complaint or Play warning comes in: no server switch (decided 2026-12-01). Set
  `ADDONS_ENABLED = false` (or block the addon's host) on the release branch and send it with
  `scripts/ota.sh`; phones pick it up on next start (~30 min). Then answer Google/the sender.

---

## 14. Sources (2026-11-23)

- Addon format: github.com/Stremio/stremio-addon-sdk `docs/protocol.md`, `docs/api/responses/`
  (`manifest.md`, `meta.md`, `meta.links.md`, `stream.md`, `subtitles.md`, `content.types.md`),
  `docs/api/requests/` (`defineCatalogHandler.md`, `defineMetaHandler.md`,
  `defineStreamHandler.md`, `defineSubtitlesHandler.md`), `docs/deep-links.md`, `docs/advanced.md`.
- Live manifests fetched: v3-cinemeta.strem.io, opensubtitles-v3.strem.io, watchhub.strem.io,
  v3-channels.strem.io, torrentio.strem.fun, comet.elfhosted.com, mediafusion.elfhosted.com,
  jackettio.elfhosted.com, the TMDB, Streaming Catalogs, Trakt, MDBList, StreamBridge addons
  (baby-beamup.club), anime-kitsu.strem.fun, plexio.stream, an AIOStreams instance. USA TV /
  StremVerse did not answer (unverified).
- Torrentio behaviour: github.com/TheBeastLT/torrentio-scraper (`addon/crates/addon/src/http/
  server.rs`, `providers/static_videos.rs`, `infrastructure/ratelimit.rs`).
- Stremio terms: stremio.com/tos (effective 2020-08-30), clauses 5.3, 5.4.1, 7.10.
- Stremio on Play: en.wikipedia.org/wiki/Stremio; troypoint.com articles on the Jan 2026 removal
  and return (19 days).
- Other clients: nuvio.tv/faq; docs.elfhosted.com/nuvio; github.com/tapframe/NuvioMobile.
- Google Play: support.google.com/googleplay/android-developer/answer/9888072 (IP),
  /9898842 (metadata), /10787469 (Data safety), /9898843 and /9859655 (content ratings),
  /9899234 (enforcement), /9888379 (device and network abuse); support.google.com/legal/answer/3110420.
