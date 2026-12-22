# Play launch backlog

Written for: the next agent session. Source: full audit on 2026-10-19 (Play policy, Media3 engine,
RN layer, competitor gap). Line numbers are from that date; re-check before editing.

**Decisions already made — do not reopen:**
- Distribution: Google Play only for installs. Each tag still makes a GitHub Release in this repo
  (renamed `glide-public` → `glide` 2026-10-21), carrying the changelog plus the **Play-signed universal APK**
  downloaded from Play. One key: Google-generated app signing key + a new upload key in GitHub secrets.
- Self-updater: removed (`c68a856`). No flavor split in the code today; a second GitHub flavor was
  decided 2026-11-25, not yet built (`docs/after-addons.md` §1).
- v2.5.0 testers (old `glide-key`) uninstall once. Owner deleted the old `glide-ai-proxy` Worker
  2026-10-20, so their Recap is offline. The Worker is now `glide-proxy`
  (`https://glide-proxy.glidemediaplayer.workers.dev`, repo variable `AI_PROXY_URL` set).
- Play developer account: created on owner's personal Google account, in verification.
- Done: `3da5cef` screens 4.30.0 (fixes reanimated #10734 SIGSEGV; reanimated 4.7.1 now unblocked).

## RESUME HERE (state at 2026-12-10)

> **Old state.** Production access has since been granted (owner, 2026-12-22). Current state:
> `docs/status.md`.

- 3.3.0 tagged 2026-12-10 with `ADDONS_ENABLED = false` (main switched back on right after).
  The AAB is the tag run's workflow artifact; the owner uploads it to Closed testing from the
  phone with `release-notes/3.3.0.txt`. Production access not applied for yet: let testers use
  3.3.0 (approved on Closed testing 2026-12-11, within ~1 h); owner applies 2026-12-12 with the
  drafted answers (dates, tester count, real feedback; no addons).

## Earlier plan (state at 2026-12-01)

> **History.** Current work: `docs/status.md`.

Order of next tasks (owner agreed 2026-12-01):
1. **Tester feedback (from 2026-12-02).** Owner asks testers what is broken or annoying; agent
   fixes what they report.
2. **1-2 fix updates before 2026-12-10**, built with `ADDONS_ENABLED = false`
   (`src/utils/constants.ts`): no addons reach Play before production access. Release notes name
   the tester-reported fixes. They also carry the Telegram "not an official app" line
   (`docs/after-addons.md` 2); owner pastes the new Telegram sentence into the Play listing, but
   **not** the Addons paragraph.
3. **Re-apply for production ≥ 2026-12-10**, naming those updates and fixes. Then promote
   (staged rollout) and set `PLAY_RELEASE_STATUS` back from `draft`.
4. **4.0.0 = addons + fixes**, only after production access: `ADDONS_ENABLED = true`, then the
   release-day checklist in `docs/addons.md` (13. Status, 2026-12-01 entries).
5. **Tips on Play**, then **the GitHub build** (`docs/after-addons.md` 3 and 4).

Done 2026-12-01: addons paperwork (privacy page, listing text, README rewrite, 4.0.0 notes draft,
Console answers), Play safety plan and owner decisions (`docs/addons.md`), Telegram line on the
sign-in screen. All on main, not pushed.

## State at 2026-11-25

> **History.** Current work: `docs/status.md`.

- **2026-11-26: production access refused** ("testers not engaged", "act on feedback through
  updates"). Likely cause: opt-ins 11-11 but no new build until 3.2.0/3.2.1 on 11-22/23.
  New 14 days from 11-26 → re-apply **≥ 2026-12-10**. Meanwhile: testers open Glide every few
  days; collect written feedback (Play private feedback or a form); ship 2-3 spaced updates
  (~12-01, ~12-05, ~12-09) whose notes name tester-reported fixes; answer the application
  questions with dates, counts and those fixes. Then promote (staged rollout) and set
  `PLAY_RELEASE_STATUS` back from `draft`.
- Addons work (`docs/addons.md`) is on main, unpushed, unreleased (as of 2026-12-01: still).
- **After addons: `docs/after-addons.md`** (Telegram "unofficial" wording, Play tips, a GitHub
  build with donations and P2P sources). It reverses "Play only, no flavor split" above.

## State at 2026-11-13

> **History.** Current work: `docs/status.md`.

- 3.1.1 is in Closed testing: 12 testers opted in since 2026-11-11; apply for production
  ~2026-11-25 (owner adds 2-3 spare testers so one drop-out doesn't reset the 14 days).
- Done: Data safety uploaded, privacy page has the Telegram section, store screenshots uploaded,
  old keys revoked, TV pass (Telegram + shares) all working.
- Owner, Console: App content → Foreground service permissions → declare `dataSync`
  (`TelegramSaveService`, text in docs/telegram.md "Other Console forms") with a short video.
- 3.1.2 fixes committed on main, not pushed (2026-11-13): library refresh on Android ≤10
  (952b0d2), 0:00 save (39cccde), pause while buffering (7d8b2c9), view/sort remembered
  (cfa9f60). Panel Back was already fixed in ef45193. `release-notes/3.1.2.txt` drafted,
  awaiting owner's wording; then bump version, tag. Untested on a device: the library fix
  (TV has the Play build; a debug install would wipe its data) and the UI changes.

## State at end of 2026-10-23

> **History.** Current work: `docs/status.md`.

- v2.6.0: version bumped, pushed, tagged. CI keeps the AAB as a workflow artifact (no
  `PLAY_SERVICE_ACCOUNT_JSON` yet): upload it to Closed testing by hand. `PLAY_RELEASE_STATUS=draft` set.
- Store listing done: 7 captioned screenshots, feature graphic, 512 icon, text (owner's Desktop
  `glide-play-screenshots`). Closed test: all countries; needs 12+ testers opted in for 14 days.
- Folders sort by Newest (e0bad70); Music action bar fits (bdfd85a).
- ~~**Bug, not fixed:** library does not refresh after a folder rename or outside copy~~ Root
  cause (2026-11-13, adb on the Mi TV, Android 9): the observer is registered and fires, and
  lists reload live; but Android ≤10's MediaScanner never reindexes a renamed folder or an
  unscanned copy (scanning a folder doesn't recurse), so MediaStore keeps the old path.
  Fixed in 952b0d2: on each resume Glide scans gone and new video files one by one.
  Android 11+ keeps MediaStore in step itself; not re-checked on the phone (not connected).
- Old keys revoked (owner, confirmed 2026-11-13). Still open: Console forms (Data safety, permissions).

## State at end of 2026-10-22

> **History.** Its push and tag tasks are done (`v3.3.0` is tagged).

**Not pushed:** ~30 local commits (2026-10-22 work below + another session's haptics commits).
Push only on the owner's go-ahead.

Done 2026-10-22:
- Subtitle auto-sync (f716436 585a69d db3da6f 745629b) reviewed: math fine; cb61aae fixes the
  ratio carrying to another subtitle and a subtitle loaded mid-run never syncing. Still open
  (minor): no cancel of sync work on player close (`SubtitleSyncModule.kt:515`); late second
  window can fall past the audio at 23.976/25 (`SubtitleAutoSync.ts:102`); Hangul missing and
  non-ASCII digits counted as speech (`SubtitleAutoSync.ts:51,66`).
- Audio track across Next/Previous: `usePlayerCore` dropped the track language (3316027), so
  every carry matched by position; 55295fc stops an untagged position landing on a tagged file
  (Anora's first track is a commentary). Verified on device with Anora, Blast, Bethlehem.
- 0da0e4e stray-text error in `ListRow` icon rows; 59150dc Previous slides in from the left;
  555a3fc Recap line says "contain spoilers". `.gitignore` JVM crash dumps (f20974a).
- OTA tooling: `scripts/ota.sh` + Settings Version shows `· OTA <hash>` (3e55ebc, 9a9d0d4,
  8b87dc5). Proven end to end on the phone: published, released to 2.5.0, applied on 2nd open,
  then rolled back (that rollback hadn't stuck; redone 2026-10-22 for `1e523d67…`). `update-release`
  needs the full 64-char hash, not Settings' 7-char one. **A new release starts at 0% rollout** (`update-release --rollout-percent`).
  `STALLION_CI_TOKEN` is in the Desktop secrets backup; project id in `.env`. The owner allowed
  `npx stallion release-bundle *` / `update-release *` in Claude permissions (run them as a
  plain command, no pipes, or the rule doesn't match).
- Phone now has a debug-signed release build of main (2.5.0). Debug builds: start Metro with
  `CI=true npx react-native start` (its file watcher times out on this repo), `adb reverse
  tcp:8081 tcp:8081`. Release builds strip Log.d and console.log; use the debug build to trace.
- `C:\glide-promo`: Remotion 4.0.537 + Remotion skills for a store promo video (open Claude there).

Next: push (owner OK); owner Play Console tasks (below); store screenshots (hide own videos
with `.nomedia` + rescan, use Blender open movies); first tag needs `release-notes/X.Y.Z.txt`.

## State at end of 2026-10-21

> **History.** Its push and release tasks under "Next" are done (`v3.3.0` is tagged).

Pushed to origin/main 2026-10-21 on the owner's go-ahead. Done that day:
- D4 finished: navigation 7.5 (69f1fa7), safe-area 5.10.1, flash-list 2.3.3, Kotlin 2.4.21 +
  ACRA 5.14.2 (74af186; Gradle Metaspace raised to 1 GB for the Kotlin 2.4 plugin).
- applicationId is now `com.glide.player` (8b0dfda); namespace stays `com.glide.app`.
- 17919f1: release resource shrinking had stripped Stallion's project ID, token and signing key
  (read by name via getIdentifier), so OTA never worked in release APKs. Fixed with
  `res/raw/keep_stallion.xml` (not `keep.xml`: RN's plugin writes its own and overwrote ours).
  Server side checked: scratchpad `stallion-check.js` replays the launch call; real creds → 200.
- c264b75: crash dialog uses the system dialog theme (ACRA defaulted to Android 1.0 Theme.Dialog).
  Test a crash with `adb shell am crash <pid>`; `am crash <package>` also kills the `:acra` dialog.

Later on 2026-10-21: upload key + 4 ANDROID_* secrets, `npx stallion login`, Stallion keys backed
up, privacy page live (https://pranav-pradeep0.github.io/glide/privacy), repo renamed `glide`,
crash dialog icon dropped, release notes now hand-written (e41180a, see AGENTS.md "Release Notes").

Next:
1. Owner: revoke old Groq key + spending limit; Play Console app com.glide.player (once verified);
   service account JSON → `PLAY_SERVICE_ACCOUNT_JSON`; `PLAY_RELEASE_STATUS=draft`; 12 testers;
   Console forms (Data safety must match docs/privacy.html).
2. Phone checks still unconfirmed by owner: edge-swipe Back + seek, library Back → background,
   skipped-song toast, largest font, background play.
3. ~~Build the OTA tooling~~ (done 2026-10-22), then first tag (needs `release-notes/X.Y.Z.txt`).
4. ~~Review subtitle auto-sync; stray crash logs~~ (done 2026-10-22).

## OTA plan (agreed 2026-10-21)

- OTA = the live Play version's code + one cherry-picked JS fix. Never build from main: main's JS
  may call native code the live app lacks.
- Fix on main first; `release/X.Y` branch from tag `vX.Y.Z`; cherry-pick the fix.
- JS-only guard: `git diff --name-only vX.Y.Z..release/X.Y -- android libs package.json
  package-lock.json app.json react-native.config.js` must be empty. `.env` changes are native too (baked into BuildConfig).
- Release only to the current Play version (`release-bundle --app-version X.Y.Z`), small rollout,
  then 100%. Older versions update through Play. Stallion drops a bundle on any versionName change
  (`validateAppVersion` → `fallbackProd`). Auto-rollback only covers crashes before mount; later
  crashes need `update-release --is-rolled-back true`.
- Tag each OTA `ota/X.Y.Z.N` (not `v…`: CI treats `v` tags as Play releases).
- Built 2026-10-22: `scripts/ota.sh "note"` in a worktree of `release/X.Y` (guard, `npm ci`,
  tsc/jest, signed `publish-bundle`, tag `ota/X.Y.Z.N`), then the printed `release-bundle` and
  `update-release --rollout-percent` commands. The app applies a bundle on its second launch.

> **History** from here to the end of this section (the OTA plan above is current).

Done 2026-10-20 outside the code: Worker `glide-proxy` live (old glide-ai-proxy deleted),
new Groq/SubDL/OMDb keys, SubDL key stripped from download links. Stallion moved to a new
account (glidemediaplayer@gmail.com): GitHub secrets STALLION_PROJECT_ID / STALLION_APP_TOKEN
and .env updated; bundle path glide-media-player/glide-media-player/glide-media-player-bucket.
OTA bundles must be signed (public key in res/values/stallion.xml). Secrets backup:
C:\Users\Pranav\Desktop\Glide-secrets-backup.txt.

Done 2026-10-21: upload key `Desktop\Glide-secrets\glide-upload.p12` (alias `upload`) + 4 ANDROID_*
secrets; `npx stallion login`; Stallion key pair backed up in `Desktop\Glide-secrets\stallion-keys`
(checked against stallion.xml).

Owner to-dos: revoke the old Groq key and set a Groq spending limit; Play Console app with package **com.glide.player**; service
account JSON; `PLAY_RELEASE_STATUS=draft`; 12 testers; Console forms (Data
safety adds Crash logs, Diagnostics, Email address — optional).

## A. Play blockers (code)

> **History.** Done.

All done 2026-10-19. Not yet run for real: the tag job (no tag cut since), the Play upload (no
`PLAY_SERVICE_ACCOUNT_JSON` yet), and the Worker changes (not deployed). Follow-ups:
- **Worker deploy: done 2026-10-20** (new keys set, KV `glide-proxy-reports`, smoke 10/10 PASS). Was: needs `wrangler secret put GROQ_API_KEY` / `SUBDL_API_KEY` / `OMDB_API_KEY
  --name glide-proxy` first (new keys, E4), then `npm run deploy` in `proxy/` (creates the Worker
  and the `REPORTS` KV namespace), then `BASE_URL=… npm run smoke`. Until deployed, recap,
  subtitle search and OMDb fail in every build. The SubDL/OMDb keys
  in the local `.env` were rejected by both APIs when tested through `wrangler dev`.
- **Until the app's first Play rollout**, set repo variable `PLAY_RELEASE_STATUS=draft`.
- Play "What's new" is sent as `en-US`; change it if the listing's default language differs.
- Reports: `npx wrangler kv key list --binding REPORTS --remote` in `proxy/`.
- Privacy link points at `https://pranav-pradeep0.github.io/glide/privacy` (E5).

- [x] **A1 CI → AAB.** Tag job builds the AAB (kept as a workflow artifact), checks FFmpeg +
      16 KB (ELF and zipalign) on a bundletool universal APK, uploads to the internal track
      with "What's new", downloads Play's universal APK onto the GitHub Release. `splits.abi`
      and `useLegacyPackaging` gone; `ndk.abiFilters` keeps the FFmpeg AAR's x86 out.
- [x] **A2** SubDL + OMDb via Worker `/v1/subdl`, `/v1/omdb` (allowlisted params, key added
      server-side). `JS_ENV` now holds only `AI_PROXY_URL`. API_LEVEL 15.
- [x] **A3** Onboarding reworded; Settings > About > Privacy policy. `autoDownloadSubtitles` was
      dead (nothing read it) — deleted. The automatic SubDL call is the haptics SDH lookup.
- [x] **A4** Disclosure line + "Report this recap" → Worker `/v1/report` → KV (180 days).
- [x] **A5** TV launcher, leanback and banner removed. Auto metadata kept; just don't opt in.
- [x] **A6** HapticsLabModule in `src/debug`, registered by reflection in debug only; route and
      Version taps behind `__DEV__`; permission in the debug manifest. API_LEVEL 14.
- [x] **A7** FFmpeg commit `b37bf81a7a97`; Atkinson Hyperlegible Next (OFL) listed.
- [x] **A8** Comments fixed.

## B. Bugs — playback engine (`android/.../player/GlidePlayerView.kt` unless noted)

> **History.** Audit of 2026-10-19, fixed 2026-10-20.

Done 2026-10-20 (B4 in-app half only; ALAC still pending): B4 0db6de7, B5 69b2a64 (+manifest MIME filter),
B6 f8e1078, B8 e92c6e2, B9 d72ec9b, B10 99d0818 (own prefs file), API_LEVEL 17 a91fec3. All need a device check.
B1 04fda3f, B2 dc973ea (5 s tick in background), B3 5ada6c7 (video decoder off in background play). B7 measured:
no difference on this phone (p95 staleness 10 ms either way), not changed. Haptic clock never used the tick.

- [x] **B1** `stopPlayer` (~810) doesn't cancel the IO retry `postDelayed({ player?.prepare() })`
      (~1179) or clear `playWhenReady` → old video can restart after exit/Next.
- [x] **B2** `progressTick` (~241) runs every 250 ms forever, also paused/backgrounded. Start/stop
      from `onIsPlayingChanged`; slow when host stopped.
- [x] **B3** Background play keeps decoding video: `setTrackTypeDisabled(TRACK_TYPE_VIDEO, true)` in
      `onActivityStopped` (~221) when playing on and not PiP; re-enable on start.
- [x] **B4** ALAC not in FFmpeg `ENABLED_DECODERS` (private
      decoder repo); tracks with no supported audio play silently with no error →
      treat as error in `onTracksChanged` (music: `MusicPlayback.kt`).
- [x] **B5** HTTP redirects http→https fail (default `DefaultHttpDataSource`,
      `allowCrossProtocolRedirects`); extensionless HLS fails (intent MIME type dropped in
      `VideoPlayerActivity`; set `MediaItem.Builder.setMimeType`).
- [x] **B6** PiP `sourceRectHint` uses whole view rect, not video aspect
      (`GlidePipController.java:~432`).
- [x] **B7** Media3 #3286: 1.11.x positions up to 200 ms stale (dynamic scheduling). Try
      `experimentalSetDynamicSchedulingEnabled(false)` for video only; may explain haptic offset.
      Unverified on device.
- [x] **B8** PiP auto-enter disarmed while buffering (`GlidePipController.java:361`, use `!showPlay`).
- [x] **B9** `onPlaybackResumption(isForPlayback=false)` switches session to music
      (`GlidePlayerService.kt:~398`).
- [x] **B10** `MusicPlayback.save` rewrites whole queue on every event (`MusicPlayback.kt:54-63`).
- [x] **B11** Credits detection runs a second decoder during playback (`Credits.kt`) — measure first.

## C. Bugs — RN layer

> **History.** Audit of 2026-10-19, fixed 2026-10-20.

Done 2026-10-20: C1 7e2f5b7, C2 c8e0a56 ("Share details"), C3 de2f05f, C4 0ebe120, C5 2bf5f75, C6 92e0d8c,
C7 3553d6d, C8 db356fb. Left: Recents `isHydrated` loader branch and `LyricsService.clearCache` are dead too.

- [x] **C1** Thumbnails flash previous video in recycled rows (`src/hooks/useThumbnails.ts:20`).
- [x] **C2** ErrorBoundary "Report Error" only console.logs then says "reported"
      (`ErrorBoundary.tsx:112-117`); fallback hardcoded light colours; "Try again" loops.
- [x] **C3** Lyrics cache unbounded, never cleared, copies embedded lyrics
      (`LyricsService.ts:9,179,198,219,366`).
- [x] **C4** `useAudioController.ts:287` uncleared 300 ms guard timer.
- [x] **C5** `VideoPlayerRoot.tsx` spinner never ends if no `videoUri` / `resolveRoute` throws.
- [x] **C6** Dead code: `storage.clearCache`, `persistRaf` (`videoHistoryStore.ts`), no-op
      `hydrateFromStorage`, duplicate `SystemBars.setStyle` in `App.tsx`, `@glide/vlc-player` in
      `jest.config.js`, unused `RECAP_AVAILABLE` import in `VideoPlayerScreen.tsx`.
- [x] **C7** `SubtitleOverlay.tsx:123-175` rebuilds gestures every cue → `useMemo`.
- [x] **C8** Recents re-renders under the player on every history save (`RecentsScreen.tsx:56`).

## D. Before launch

> **History.** Done.

Done 2026-10-20: D1 b7c086b (ACRA mail+dialog, opt-in toggle; report address is the git email — swap for a support address), D2 65f9742 891df14
(player GlyphButtons still 40 dp: tools row needs a rework), D3 4c48d49 (PiP + library Back fixes). B11 measured: once per file,
3–12 s, ~0.8 core, ≤3 late frames — no change. Also 7403b4d (B4 Retry), 669bd82 (error card z-order), 0b97274 (Recents dup).

- [x] **D1 Crash reporting** (none today): Sentry SDK → self-hosted GlitchTip, or ACRA; opt-in.
- [x] **D2 Accessibility:** `IconButton` real 48 dp box (hitSlop isn't measured); default
      `accessibilityRole="button"` in `Touchable`; `maxFontSizeMultiplier` on player chrome.
- [x] **D3 Predictive back** on Android 16 / targetSdk 36: device-check player, sheets, PiP.
- [x] **D4 Dependency bumps:** RN 0.88, reanimated 4.7.1 + worklets 0.13, gesture-handler 3.4,
      navigation 7.5, safe-area 5.10.1, flash-list 2.3.3. Skip feather icons 14 (unreviewed major).

## E. Owner tasks (not code)

> **History.** The boxes were not kept up to date. Current work: `docs/status.md`.

- [ ] Play account verification → create app (Google-generated signing key), choose store name
      (shortlist: Sonder, Velvet; "Glide" collides with Glide video messenger).
- [ ] New upload key (`keytool … -alias upload`, PKCS12, one password) → password manager +
      `gh secret set ANDROID_KEYSTORE_BASE64/…PASSWORD/ANDROID_KEY_PASSWORD/ANDROID_KEY_ALIAS`.
- [ ] Play service account JSON → GitHub secret.
- [ ] Rotate keys: Cloudflare login recovery, new Groq key (`wrangler secret put GROQ_API_KEY`),
      new OMDb + SubDL keys; Stallion bundle signing.
- [x] Privacy policy page: https://pranav-pradeep0.github.io/glide/privacy (docs/privacy.html, Pages from main /docs, live 2026-10-21).
- [ ] 12 testers for the 14-day closed test.
- [ ] Console forms: Data safety, READ_MEDIA_VIDEO declaration, FGS mediaPlayback (video),
      content rating, listing, screenshots (no copyrighted posters).

Data safety inventory: SubDL (title, raw filename, IMDb id), OMDb (title/year), LRCLIB (artist,
track, album, duration — automatic), Worker→Groq (≤5000 chars subtitle dialogue + title, on
Recap tap), Stallion (ANDROID_ID, device/OS/locale/timezone, events, crash traces). No location,
contacts, accounts, or media upload.

## F. After launch — features

> **Wish list of 2026-10-20.** Since built: the Android TV version and SMB shares.

Later (owner, 2026-10-20): player tools row rework so GlyphButtons reach 48 dp (D2 follow-up); Android TV version —
plan in depth before starting (needs D-pad player, focus on every list, TV manifest back, SMB/USB sources).

Parity: Open URL sheet (S), SMB/WebDAV (L), full ASS via `io.github.peerless2012:ass-media` (M–L),
subtitle charset detection with `android.icu.text.CharsetDetector` (S), music playlists + m3u (M),
scrubbing-mode exact seek preview (S), seek-bar thumbnails (M), ±10 s notification buttons via
`setMediaButtonPreferences` (S), Chromecast via media3-cast (L), hidden folders/.nomedia (M),
ReplayGain (M), theme "follow system" (S), i18n (~350 strings, L), large-screen layouts (M).

Differentiators: on-device subtitle translation (ML Kit, M) then generation (whisper.cpp, L);
dual subtitles (M); haptics as headline + music haptics (M); audio-fingerprint intro detection (L);
TMDB artwork library (L); colour-enhancement before/after (S).
