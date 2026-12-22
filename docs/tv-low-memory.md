# Low-memory TVs (1 GB): lag, and the source app dying during "Open with"

> **What is current:** §5 (the rules; built, `LowMemory.kt`) and §6.1-§6.4 (the tools, with the notes there). The rest is the 2026-12-03 investigation and the §7 log. Current work: `docs/status.md`.

Written for: the agent sessions that do Phase 0 of `docs/ux-overhaul.md` §9, and the owner.
Investigated 2026-12-03 at `2b6eeba` (code read only; nothing was run on any device).

The owner's TV: Mi TV AXSO0, Amlogic, Android 9 (API 28), 1 GB RAM, 2 GB storage, 1280×720 UI
(`docs/android-tv.md` Testing). Nova Player and Stremio run smoothly on it; Glide lags. When
Stremio hands a video to Glide ("Open with"), after a while Android kills Stremio and playback
stops.

---

## 1. Already done (don't redo)

> Written before the fix. The app now has a low-memory mode (`LowMemory.kt`, §5).

- `e444c4d` volume leveler gain curve every 8 samples, true-peak filter skipped when it can't
  limit (dropped frames 3.1% → 0.007% on this TV); seek bar and clock stand still while the
  controls are hidden; Quick Settings sleep countdown ticks only while open.
- `85f7c5f` read-ahead buffer = a quarter of the app heap: `GlidePlayerView.kt:1095-1108`
  (`memoryClass` 80 MB on this TV → 20 MB, was up to 131 MB / 50 s).
- `28b87c9` Bluetooth crash loop on Android 9–11 (no media-session queue for videos).
- `e9a30c2` no haptics or SDH search on TV. `1c0ca5f` month-old thumbnails cleared.
- TV hides colour enhancement and display modes (`docs/android-tv.md`, "Display modes"): no GL
  video path on TV.
- Still open elsewhere: `production-hardening-master-tracker.md` §9.1 (`pss=488MB rss=627MB`
  on a phone video process before a kill: "worth watching memory").

Nothing in the app checks `isLowRamDevice()`, total RAM or `onTrimMemory` (grep: only
`GlidePlayerView.kt:1100` reads `memoryClass`). No `largeHeap` (keep it that way: a bigger heap
means more pressure on the other apps).

## 2. Why Stremio gets killed

> Written before the fix. Now: a gone source app shows "{App} closed", and low-memory mode clears the image cache and shrinks the loopback buffer.

How the hand-off works:
- Stremio sends a `http://127.0.0.1:11470/...` link to `VideoPlayerActivity`
  (`AndroidManifest.xml:134-213`, http + `video/*` at :175), MX/VLC contract
  (`VideoPlayerActivity.kt:29-32`). Stop point is returned as the result at every report
  (`:140-152`); leaving the screen finishes it so the result reaches the caller (`:167-173`).
- `VideoPlayerActivity` runs **in Glide's one process with the whole React Native runtime**:
  `index.js` registers both roots on one `ReactHost` (`MainApplication.kt:19-41`). If the
  library (`MainActivity`) was opened earlier it stays alive in that process, with its views and
  image cache, while the video plays.
- Stremio's streaming server lives in Stremio's own process. With Glide in front, Stremio is the
  "previous app" (oom adj 700 on Android 9). The low-memory killer takes cached apps first, then
  the previous app, then the launcher. So **Stremio dies when the sum of Glide + system leaves
  too little free RAM** — then the server is gone, the local link refuses connections.

What Glide does today when that happens:
- Media3 retries, then `onPlayerError` retries 3× at 1.5 s (`GlidePlayerView.kt:1499-1503`,
  `PlayerErrorPolicy.kt:17-18`), then shows "Can't reach the video — Check your connection and
  try again" (`playerErrors.ts:21-22`). Wrong for a local server: the network is fine, the app
  that sent it stopped.
- Up to 20 MB already buffered keeps the picture going 20–50 s after the death, which is why it
  looks like "after a while".

Glide's own memory while playing someone else's stream (all in one process):
- React Native + Hermes + Fabric baseline, both React roots if the library was opened.
- Image memory cache (Fresco, RN default: a quarter of the heap ≈ 20 MB). RN clears it only when
  the last activity is destroyed (`node_modules/react-native/.../fresco/FrescoModule.kt:108-115`);
  nothing clears it on memory pressure or when the player opens.
- Read-ahead 20 MB (`GlidePlayerView.kt:1100`). For a local server it duplicates what the
  server already caches. Google's TV guide allows 40–60 MB for a minute of 1080p on 1 GB
  devices, so 20 MB is not the cause on its own; it is an easy cut for loopback links.
- Not a factor for Stremio links: credits frame-reading is local-only
  (`GlidePlayerView.kt:1662`), haptics off on TV, auto-sync only on request, no second player,
  no preloading, SurfaceView (`:93`, `:1139`) not TextureView, no tunnelling (keep it off: the
  leveler and delay processors need the normal audio path). FFmpeg audio and dav1d AV1 load
  only when a track needs them (`:1047-1061`, `EXTENSION_RENDERER_MODE_ON`).
- Not measured yet: Glide's PSS on the TV. Session 0.1 measures it first.

What Glide cannot do (honest):
- It cannot raise another app's priority. Stremio's server survives reliably only if Stremio
  runs it in a foreground service; that's Stremio's code. Binding to a Stremio service to pin it
  is a workaround that depends on Stremio's internals — rejected.
- It can only use less memory, so the killer reaches Stremio later or never, and say clearly
  what happened when it does.
- The alternative explanation (Stremio stopping its own server in the background, see its
  changelog "Fix server in background") is ruled in or out by the kill log in §6.4 (a kill line
  names the process and adj; no kill line + process alive = Stremio stopped it itself).

## 3. Why the UI lags on 1 GB

Most likely, in order:

1. **Whole-app memory pressure.** No mode for small devices: every cache and pool sizes itself
   for phones. On a 1 GB TV the kernel reclaims directly in allocating threads (Google's TV
   memory guide: "direct reclaim" pauses the UI and codec threads). React Native's baseline
   alone is a large share of the ~200 MB Google recommends for a foreground app on 1 GB.
2. **Thumbnail decoding while browsing.** `ThumbnailService.ts:18` runs 4 workers; the native
   side decodes 2 at a time (`libs/react-native-simple-thumbnail/.../SimpleThumbnailModule.kt:323-330`),
   each a full media3 `FrameExtractor` = a player + hardware decoder + GL pipeline
   (`:197-216`), whose player reports on the main looper (comment at `:210`). On this TV that
   is two hardware decoders and two GL contexts on a 4-core box while you scroll. Cached on disk
   after the first time, so the first browse of a folder is the worst.
3. **Credits detection during local playback.** At load, a local film > 10 min gets up to 240
   keyframe decodes of its last 20 min (`Credits.kt:37-44`, `:97-117`, walk `:150-162`) through
   `MediaMetadataRetriever`. Its thread is MIN_PRIORITY (`:136`) but the decoding happens in
   the system media process, at its priority, beside playback. Once per file (cached), so the
   first play of each film stutters or lags most.
4. **Blur and springs.** Recents draws the hero thumbnail with `blurRadius={40}` (CPU blur,
   `VideoRow.tsx:345`, used at `RecentsScreen.tsx:238`). TV focus grows every card 1.05 with a
   timing animation plus a React state change (`ui/index.tsx:108-126`); the rail springs its
   width (`RootNavigator.tsx:114-118`). Small each; they add up on a weak GPU/CPU.
5. **JS on a weak CPU.** The player screen (2,013 lines) is excluded from the React Compiler
   (`babel.config.js`), so it re-renders broadly; `e444c4d` already stopped the per-frame clock.

Checked and fine: Hermes + new architecture on (`gradle.properties`), R8 full mode,
`minifyEnabled`/`shrinkResources` (`build.gradle:129-130`), Metro `inlineRequires` (RN default),
FlashList everywhere that scrolls far, tabs `lazy` + `freezeOnBlur` (`RootNavigator.tsx:331`),
lazy screens via `getComponent`, startup is small (`App.tsx:48-63`: a dir, SMB logins if shares
exist; library scan after onboarding), TDLib starts only when Telegram is opened
(`Td.kt:73-78`, `TelegramModule.kt:122-123`) — but then never stops. Thumbnails are 320 px wide
(`ThumbnailService.ts:233-239`), posters use `resizeMethod="resize"`. JS bundle 4.4 MB
(memory-mapped). No Watch Next or background jobs yet.

## 4. Nova Player and Stremio (short)

- Nova: a native Android app (views, its own native player); no JavaScript runtime, nothing like
  a second UI runtime per screen. Its baseline is a fraction of an RN app's.
- Stremio TV: the UI and player in its own app; the streaming server inside the app. Playing in
  its own player, Stremio is the foreground app, so its server is never the one killed.
- Glide can't drop React Native. It can cut everything around it, which is the plan.

## 5. Decisions

1. **Low-memory mode, automatic, no setting.** On when `ActivityManager.isLowRamDevice()` or
   `MemoryInfo.totalMem <= 1.5 GiB` (a "2 GB" device reports ~1.8 GiB, a "1 GB" one ~0.9 GiB).
   Decided once per process in native code; phones with ≥ 2 GB behave exactly as now. It is not
   a TV branch: a 1 GB phone gets it too. Shown in Settings › Version as `· low-memory mode`
   so the owner can confirm it without adb.
2. **What it changes:**
   - Player: loopback links (`127.*`, `localhost`, `::1`) get an 8 MB read-ahead and 15 s / 30 s
     min/max buffer (media3 play 2.5 s, rebuffer 5 s kept). Other links keep the quarter-heap
     rule.
   - Credits: no frame reading (chapter names still used). Up next falls back to the end.
   - Thumbnails: native executor 1 thread, `ThumbnailService` 1 worker. (Holding new work while the
     player is open was dropped: the player's own panels need thumbnails, see §7.)
   - Images: image memory cache cleared when the player opens and on `onTrimMemory`
     ≥ `TRIM_MEMORY_RUNNING_LOW` or `TRIM_MEMORY_UI_HIDDEN` (this one on every device: it's
     the platform's ask).
   - Motion: `useLessMotion()` (§12.3.5 of `docs/ux-overhaul.md`, built here early) returns true:
     buttons don't grow on focus (pictures still do), rail opens without the spring, stack/tab `animation: 'none'`,
     no Recents blur backdrop. Image `fadeDuration={0}` on low memory is not built (Discover's
     pictures have it on every device). Session 6b later adds the user switch
     to the same hook.
   - Telegram: TDLib closed (`TdApi.Close`) when the Telegram tab is left with no save or stream
     running; reopening starts it again.
3. **External playback, every device:** when a loopback source refuses connections after
   retries, the error card says **"{App} stopped"** / **"Open it again to keep watching."**
   (`{App}` = the sender's label, else "The app that sent this video"). Buttons: Close
   (primary; finishing hands the stop point back as today, `VideoPlayerActivity.kt:140-152`) and
   Retry. No "check your connection". Glide keeps no history of loopback links
   (`videoHistoryStore.ts:76-80`, `VideoPlayerScreen.tsx:286-289`); the sender keeps the place.
4. **Targets** (release bench build `com.glide.player.test`, measured on the real TV with the owner present, not the §6.1 emulator,
   `dumpsys meminfo` TOTAL PSS). Google's TV memory guide for 1 GB low-RAM devices: an app must
   stay ≤ 280 MB total and should stay ≤ 200 MB anon + graphics. Glide must leave room for the
   sender too, so it aims lower:
   - idle on Videos after launch: **≤ 150 MB**
   - browsing peak (folders, Recents, Discover, 60 s of D-pad): **≤ 200 MB**
   - playing a loopback 1080p stream, library opened earlier: **≤ 170 MB**, flat over 10 min
     (± 10 MB: no growth)
   - frames: janky ≤ 5%, 90th percentile ≤ 16 ms (same bar as `ux-overhaul.md` §12.5).
   If the Session 0.1 baseline shows RN alone is above a target, record it and set that target to
   baseline + the smallest step measured; don't chase it past the session.

## 6. Sessions (Phase 0 — before Phase 1 of `docs/ux-overhaul.md`)

Rules as `ux-overhaul.md` §2. Each ends with the checks in AGENTS.md. Never on the owner's TV unless the owner asks in that session.

### Session 0.1 — Measure, and the switch

- Build the 1 GB emulator (§6.1) and `scripts/mem-profile.sh` (§6.2). Record baseline numbers
  (idle, browsing, local play, loopback play) in §7 below **before** changing code.
- `android/.../LowMemory.kt`: `object LowMemory { val on: Boolean }` from a pure
  `fun decide(isLowRam: Boolean, totalMem: Long) = isLowRam || totalMem <= 1.5 GiB`; one JVM
  test for it. Log once: `GlideMemory low=… totalMem=… memoryClass=…`.
- Expose it: `GlideNativeModule.kt:40-45` constant `lowMemory`; `src/native/GlideNative.ts`
  next to `NATIVE_API_LEVEL` (`:46`) export `LOW_MEMORY`; Settings Version row
  (`SettingsScreen.tsx:673-678`) appends `· low-memory mode`.
- `MainApplication.kt`: override `onTrimMemory(level)` → at `TRIM_MEMORY_RUNNING_LOW` and above,
  or `TRIM_MEMORY_UI_HIDDEN`, `Fresco.getImagePipeline().clearMemoryCaches()` if
  `FrescoModule.hasBeenInitialized()`. (No custom Fresco config: clearing is enough until
  measurement says the cap matters.)
- Owner-gated, only with the owner present: run §6.4 on the TV to see who kills Stremio.

### Session 0.2 — External playback

- `GlidePlayerView.kt:1095-1108`: `isLoopback(uri)` (pure, JVM test: `127.0.0.1`, `127.1.2.3`,
  `localhost`, `[::1]` yes; `192.168.*`, `10.*`, hostname no). Low-memory + loopback →
  `setTargetBufferBytes(8 shl 20)`, `setBufferDurationsMs(15_000, 30_000, 2_500, 5_000)`.
- `onPlayerError` (`:1447`): at the final emit (`:1514-1526`), loopback + an IO network code
  (2001/2002) → error `SOURCE_APP_STOPPED`. Retries unchanged (a server that comes back still
  recovers).
- `VideoPlayerActivity.kt:262-268`: add `sourceApp` to launch extras — label of
  `callingActivity?.packageName ?: referrer?.host` via `PackageManager` (the caller is visible
  to us on Android 11+ because it started our activity). Also in `onNewIntent` (`:270-289`).
- `playerErrors.ts`: `SOURCE_APP_STOPPED` → `{ title: `${app ?? 'The app that sent this
  video'} stopped`, body: 'Open it again to keep watching.' }`; jest case.
  `PlayerErrorCard.tsx:24-45`: for this code, Close is primary, then Retry.
- Low-memory: `findCredits` (`GlidePlayerView.kt:1654-1665`) returns after the chapter check.
  `ThumbnailService.hold(on)`: the player screen holds on mount, releases on unmount;
  `processNext` (`ThumbnailService.ts:208`) returns while held.
- Low-memory: player open → `clearMemoryCaches()` (native, in `openMedia`, `:1034`).
- Verify (§6.3): loopback stream from a host server, 10 min: PSS ≤ 170 MB and flat; stop the
  server → card text "stopped" in `uiautomator dump` within 15 s; the result intent still
  carries `position` (`adb logcat -s VideoPlayerActivity` or a test caller via `am start -W`
  then `dumpsys activity activities`).

### Session 0.3 — Browsing on low memory

- Thumbnails: `SimpleThumbnailModule.kt:323` pool = `if (lowMemory) 1 else 2` (the lib reads a
  static set from `MainApplication`, like `dataSourceFactory` at `MainApplication.kt:61-62`);
  `ThumbnailService.ts:18` workers = `LOW_MEMORY ? 1 : 4`.
- `useLessMotion()` in `src/hooks/` = `useReducedMotion() || LOW_MEMORY`; use it in
  `Touchable` grow (`ui/index.tsx:121`), rail spring (`RootNavigator.tsx:114-115`, set
  `expanded.value` directly), navigator `animation` (`RootNavigator.tsx:331`, `:518…`), image
  `fadeDuration`, and `AmbientBackdrop` (`VideoRow.tsx:339-354`: return null). Replace the
  direct `useReducedMotion()` calls listed in `ux-overhaul.md` §12.3.5.
- TDLib: `Td.close()` sending `TdApi.Close()` and nulling `client` on `authorizationStateClosed`;
  called from the Telegram screen's blur when `LOW_MEMORY`, no save running
  (`Td.saving.isEmpty()`) and no Telegram stream open.
- Verify: browsing peak ≤ 200 MB; frame stats (§6.3) on Videos grid and Discover row with the
  targets in §5.4; idle ≤ 150 MB; after leaving Telegram, `dumpsys meminfo` Native Heap drops.

### 6.1 The 1 GB emulator (stand-in for the TV)

> **Ruled out by the owner (2026-12-03):** no emulator; test on the real TV, with the owner present.

```sh
sdkmanager "emulator" "platform-tools" "system-images;android-28;android-tv;x86"
avdmanager create avd -n glide-tv-1g -k "system-images;android-28;android-tv;x86" -d tv_720p -c 512M
# then in %USERPROFILE%\.android\avd\glide-tv-1g.avd\config.ini set:
#   hw.ramSize=1024   vm.heapSize=80   disk.dataPartition.size=2G
emulator -avd glide-tv-1g -memory 1024 -cores 4 -no-snapshot -prop ro.config.low_ram=true
adb shell getprop ro.config.low_ram        # if not "true", the ≤1.5 GiB rule still turns the mode on
adb shell cat /proc/meminfo | head -1      # MemTotal ≈ 1 GB
```

- `avdmanager` has no RAM flag (`-c` is the SD card); RAM is `hw.ramSize` + `-memory`.
  `vm.heapSize=80` matches the TV's `memoryClass` (80 MB, from `85f7c5f`).
- Build x86 for it: the usual test build (`docs/android-tv.md` Testing, bench variant) with
  `-PreactNativeArchitectures=x86`. TDLib has no x86 library (`android/app/libs`): build without
  the Telegram API ID so Telegram is hidden, or never open it there.
- Memory numbers transfer; frame times don't (the host CPU is faster). Frame targets are
  checked on the TV only with the owner present.

### 6.2 `scripts/mem-profile.sh <package> <label> [seconds=60]`

> `reports/mem-profile.csv` is written only when the script runs; it is not in the repo.

Samples `adb shell dumpsys meminfo <package>` every 2 s; prints max and last TOTAL PSS, and the
last App Summary rows (Java Heap, Native Heap, Code, Graphics). Appends one line to
`reports/mem-profile.csv`: date, commit, label, max PSS, last PSS, Java, Native, Graphics. Also
prints `adb shell dumpsys meminfo | grep -E "Free RAM|Used RAM|Lost RAM"`.

### 6.3 Scenarios (scripted, emulator)

```sh
P=com.glide.player.test
adb shell am force-stop $P; adb shell monkey -p $P -c android.intent.category.LEANBACK_LAUNCHER 1
sleep 15; scripts/mem-profile.sh $P idle 30
# browsing: 40× DPAD_RIGHT at 150 ms + 10× DPAD_DOWN, rail to Recents, back (input keyevent)
scripts/mem-profile.sh $P browse 60 &  ...keyevents...; wait
# loopback stream, Stremio's shape
adb reverse tcp:11470 tcp:11470; npx http-server <dir-with-test.mkv> -p 11470   # host; Range works
adb logcat -b events -c
adb shell am start -W -a android.intent.action.VIEW -t video/x-matroska \
  -d http://127.0.0.1:11470/test.mkv -n $P/com.glide.app.VideoPlayerActivity
scripts/mem-profile.sh $P play-loopback 600
adb logcat -b events -d | grep -E "am_kill|am_proc_died"    # who got killed while playing
# source gone: stop http-server, then
sleep 15; adb shell uiautomator dump /data/local/tmp/ui.xml && adb shell cat /data/local/tmp/ui.xml | grep -o 'text="[^"]*stopped[^"]*"'
# frames
adb shell dumpsys gfxinfo $P reset; ...keyevents...; adb shell dumpsys gfxinfo $P | grep -E "Janky|90th|95th"
```

### 6.4 Who kills Stremio (owner's TV, owner present, read-only logs)

While the owner plays a Stremio video in Glide until it stops:
```sh
S=$(adb shell pm list packages | grep -i stremio | cut -d: -f2 | tr -d '\r')
adb logcat -c; adb logcat -b events -c
# ... owner plays until it stops ...
adb logcat -b events -d | grep -E "am_kill|am_proc_died" | grep $S
adb logcat -d | grep -iE "lowmemorykiller|lmkd" | grep $S
adb shell dumpsys activity processes | grep -E "$S|com.glide.player"   # adj/state while playing
adb shell dumpsys activity services $S | grep -E "isForeground|ServiceRecord"
adb shell dumpsys meminfo com.glide.player | grep "TOTAL"
```
A kill line with adj 700 = memory (this plan). Process alive and no kill line = Stremio stopped
its own server (tell the owner; not fixable in Glide). A foreground service in the last
`dumpsys` = Stremio is protected and something else is wrong.

## 7. Results

> **Log.** "NOT committed" items are committed now (`15967c6`), and darkening is now drawn natively (`d0e66ea`).

(Session 0.1 writes the baseline here; each session adds its numbers.)

**2026-12-03, Session 0.1 part 1 (`API_LEVEL` 32):** switch, Settings label and `onTrimMemory`
done. Emulator, AVD and hypervisor driver package downloaded but not set up: the driver needs an
admin install (`C:\Android\sdk\extras\google\Android_Emulator_Hypervisor_Driver\silent_install.bat`).
Baseline numbers and `scripts/mem-profile.sh` still to do.
**Session 0.2 part 1 (same `API_LEVEL` 32):** "{App} stopped" card done (loopback + 2001/2002
after retries; sender label from `callingActivity`/`referrer`; Close first). **Part 2:** low memory +
loopback → 8 MB / 15–30 s buffer; no credits frame reading; image cache cleared on `openMedia`.
`ThumbnailService.hold` skipped: the player's own panels (chapters, playlist, up next) request
thumbnails, so a hold blanks them; 0.3's single worker (LIFO, newest first) covers it. Left in 0.2:
the §6.3 checks, on the owner's TV (no emulator, owner's call 2026-12-03).
**Session 0.3 part 1:** thumbnails 1 native thread + 1 JS worker on low memory
(`SimpleThumbnailModule.decodeThreads`, executor now lazy); `useLessMotion()` (system reduced
motion or low memory) in `Touchable` grow, Skeleton, HUD, double-tap ripple; rail opens without
the spring, stack/tab animations `none`, Recents blur backdrop off (no thumbnail fetched) on low
memory. Left: image `fadeDuration` (many call sites; measure first), TDLib close, §6.3 checks on
the TV.

**2026-12-04, owner's TV (MiTV-AXSO0, now `192.168.1.42:5555`; `ro.config.low_ram=true`), release
bench build, `scripts/mem-profile.sh` (rows in `reports/mem-profile.csv`):**
- Settings › Version: `3.2.1 (32) · low-memory mode`, then `(33)` after this session's build.
- Idle on Home after launch: **81 MB** PSS (target ≤ 150). Browsing (Home, a folder, Recents, 60 s
  of D-pad; the TV holds one folder of 3 videos): peak **87 MB** (≤ 200). Frames: 90th 15 ms
  (≤ 16), janky **7.3%** (target ≤ 5%; 96 frames, small sample — re-check with a fuller library).
- Stremio 1080p x265 stream ("Open with" → Glide Test), volume leveler on, ~25 min: Glide peak
  **154 MB**, last 127 MB (≤ 170). Stremio 224 MB, `prev` (adj 700), trim level 80 (COMPLETE), **no
  foreground service**. The killer emptied the cached apps (cached PSS 3 MB, free RAM ~115–160 MB)
  but **did not kill Stremio** in 25 min. Who kills it: no kill seen today; everything points at the
  memory killer (Stremio unprotected, next in line), not Stremio stopping its own server.
- "Stopped" card: Stremio's process ended alone (`am kill`, what the killer does) → **"The app that
  sent this video stopped / Open it again to keep watching"**, Close focused, within ~1 min of
  buffering. (`am force-stop` instead closes Stremio's whole task, Glide's player with it: not a
  valid test.) Replayed from adb, so no sender name; "Stremio" shows when Stremio sends it.
- TDLib close (0.3): Telegram's pages call `idle(true)` on leaving, `idle(false)` on showing; on low
  memory TDLib closes 30 s later unless a film streams or saves (`Td.idle`), and Settings' cache
  size closes it again after counting. On the TV: sign-in page +10 threads / +7 MB native; 37 s
  after leaving, TDLib's worker threads gone (its one shared receive thread stays), native −4 MB.
- The bench build's "Open with" entry now reads "Play with Glide Test" (both said "Play with Glide").

**2026-12-04, second TV session (owner present; bench build, `API_LEVEL` 34 after this session's fixes):**
- What the TV can play (`VIDEO_CAPS`): not shown anywhere on the device (no log in release
  builds, not in Settings), so worked out from the TV's own decoder list
  (`/vendor/etc/media_codecs*.xml`, Amlogic T962X "txlx") with the same rule as `VideoCaps.kt`
  (hardware decoder, 16:9 at 24 fps): **H.264 2160, HEVC 2160, VP9 1080** (its limit is 1920×1088),
  **AV1 0, Dolby Vision no**, **HDR yes** (the 720p panel reports HDR10, max 500 nits).
  Matches the chip: 4K H.264/HEVC decode, no AV1, no Dolby Vision. `deviceProblem()` rules out
  Dolby-Vision-only copies and 4K AV1 (correct), keeps 1080p AV1 for dav1d (software, on a 1 GB
  TV: untested), and **allows 4K HEVC/H.264**: the decoder can, but the screen is 720p, so a 4K
  copy costs 4× the data for no gain. Quality comes first in the ranking, so 4K wins whenever it
  fits the connection. **Owner, same day: on a 720p screen or smaller, 1080p at most** (the best
  such a screen shows). `VideoCaps` now reports the panel's height (largest display mode, not the UI
  size), `deviceProblem()` rules out 1440p/4K as "Sharper than this screen shows"; `API_LEVEL` 35.
- Frames (`dumpsys gfxinfo`, D-pad injected at 200 ms): **Discover** 503 frames, janky **15.7%**,
  90th **18 ms**, 99th 26 ms. **Home** with a folder opened and closed 8 times: 894 frames, janky
  **13.8%**, 90th **21 ms**, 99th 109 ms. **Home focus moves only** (search, folder, sort, rail):
  398 frames, janky **22.1%**, 90th **23 ms** ("Slow UI thread" 63). All miss the target (≤ 5%,
  ≤ 16 ms), and are worse than the 7.3% of 96 frames before. Not fixed this session.
- Stremio killed (caught this time): Stremio 1080p x265 "Open with" → Glide Test, player opened
  17:11:00. Stremio was **343 MB** in the background (`prev`, adj 700; it grew 187 → 343 MB while in
  front finding the stream), Glide's player 79–110 MB. The system ran out of cached apps
  (`am_low_memory` 15, 17, 19 between 17:10:52 and 17:11:16; Glide's own main process, adj 700,
  died at 17:10:52 while Stremio was in front). **17:11:21: Stremio "exited due to signal (9)"**,
  `am_proc_died … com.stremio.one,700`, no `am_kill` line: the memory killer (lmkd), 21 s after the
  player opened, not Stremio stopping its own server (that ends without a SIGKILL). Its server was
  still answering range requests at 17:11:16. Last time (224 MB Stremio) it survived 25 min; this
  time a bigger Stremio and an emptier cache. Nothing in Glide can keep another app alive; the
  "stopped" card is what the viewer gets.
  On screen: it played on what was downloaded to 4:53, then **"Stremio stopped / Open it again to
  keep watching"** (with the sender's name this time), Close focused; the code `SOURCE_APP_STOPPED`
  shows on the card (wording pass, §12.7).

**2026-12-10 night, TV smoothness session part 1 (owner present; bench build at `79c6c91`):**
- Method: keys through the TV's own remote device (`sendevent /dev/input/event4`, Xiaomi RC: Up 103,
  Down 108, Left 105, Right 106; its Enter does not click, so OK still goes by `input dpad keyevent`),
  250 ms apart, each run from a fresh launch into Discover. `atrace` works (perfetto's service is off
  on Android 9). `debug.hwui.overdraw show` crashes every app's RenderThread on this TV (firmware
  bug): don't use it. Scripts and raw `gfxinfo` in `reports/trace/frames-2026-12-10/` (untracked).
- Repeat runs agree within ~1 ms. Discover today is much worse than 2026-12-04: full path 88–97%
  janky, median frame 22–25 ms, 90th 42–53 ms. Along a row (12 Right, 6 Left): median 22, 90th 34;
  between rows (6 Down, 6 Up): median 21, 90th 45. Nothing draws while idle.
- Trace: each frame = UI thread (median 7 ms, mostly waiting for the render thread) + render thread
  (median 15.6 ms, CPU-bound) back to back, so row glides run ~40 fps and uneven ("steppy").
  JS thread 36% CPU during browsing; the "High input latency" count is not trustworthy here.
- What costs (test builds, along a row / between rows, median and 90th ms):
  - rounded pictures instead of a rounded clip on each poster tile: 21/31 vs 22/34 (kept,
    uncommitted, phone not checked yet).
  - + no still top and no darkening: **14/20** and **13/19**, frames drawn 378 → 160.
  - + darkening back, still top off: 17/24 and 15/48. So the still top is the biggest cost (it also
    more than doubles the frames drawn per key), the darkening layers next (~3–4 ms a frame).
  - Not yet known: why the still top doubles the frame count (its picture does not reload: Android
    skips an equal source). Next: trace with and without it (`rowtrace.sh t-top` vs `t-notop`, the
    latter is recorded).

**2026-12-11, TV smoothness session part 2 (owner present; bench build at `3075ee3` + changes below):**
- The old scripts and traces were gone; rebuilt in `reports/trace/frames-2026-12-10/` (untracked):
  `fresh.sh`, `rowrun.sh LABEL`, `rowtrace.sh LABEL`, `hold.sh SECONDS KEYCODE`, `sum.py`, `tl.py`
  (per 0.5 s: frames and CPU per thread). Runs start with D D D from the chips (first poster row).
  After a TV restart the Xiaomi RC is not an input device until the remote is used (`getevent -pl`);
  then `input dpad keyevent` instead. The TV's address changed to `192.168.1.34`.
  `k.sh` keys arrive ~0.55 s apart, not 0.25 (sendevent is slow): close to a person's pace.
- The uncommitted "rounded picture, no tile clip" change made every poster invisible on the TV
  (its 21/31 gain was nothing drawn). Dropped.
- Baseline (this session): along a row 23/42 ms (median/90th), between rows 22/34.
- Still top, traced (18 keys): with it 435 frames drawn, Fresco helper threads 3.3 s CPU; words
  only, no picture: 291 frames, ~0 Fresco; no still top: 277. So the words cost nothing; the picture
  is the whole cost: after the 0.3 s rest every press loaded, decoded (100–500 ms each, 1280x720
  JPEG; `resizeMethod="scale"` only moves the work to the decoder) and faded in (~8 extra frames,
  each a full redraw at ~15 ms) a new backdrop.
- Measured fixes (row / between, median/90th ms):
  - Reanimated `ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS` (package.json `reanimated.staticFeatureFlags`;
    opacity/transform applied straight to views, not through a React Native commit): 20/30, 19/32.
    NOT committed: package.json is the owner's; and see the darkening bug below.
  - + still top rest 0.3 → 0.7 s (owner approved): 16/27, 15/26. Committed.
  - + rows draw ahead 400 dp instead of 960 (`DRAW_AHEAD`, Posters.tsx): 13/22, 15/25; views
    507 → 395. Not committed (back at 960) until the darkening bug is understood.
  - Darkening off (test only), with the flag: 17/28 vs 20/30. Its ~60 layers cost ~3 ms a frame.
    Opacity instead of a black layer is not identical (Home's cards sit over the hero picture; the
    grey tile and progress bars show through), so no identical cheaper way without native code.
- Bug seen: after a held Right then two taps, the poster just left and a newly shown one stay
  bright (not darkened). Seen with the flag on, with it off, and on the plain build (draw-ahead 960,
  no flag; 10 fast taps then 2): an old bug, not from this session. After a held key the focused poster ends at the
  right edge, not the centre (also not yet checked on the plain build).
- Render thread is now the limit: ~14 ms per frame (sync ~3.4, flush ~2.1, swap ~1.8, the rest is
  drawing). simpleperf is in the NDK (`ndk/28.2.13676358/simpleperf/bin/android/arm`) but needs a
  debuggable build on this Android 9 TV.
- Later the same day (owner present; TV now at `192.168.1.34`):
  - Darkening bug, root cause: Reanimated hands settled animated values back to React
    (`FORCE_REACT_RENDER_FOR_SETTLED_ANIMATIONS`); on fast keys a card's re-render put back a stale
    shade. Turning that flag off fixed it but doubled Reanimated's per-frame work (90th 61 ms). Fix:
    the shade is plain React state (a small store, `useSyncExternalStore`), its own memoized
    component; a move re-renders only the two shades that change; the fade is a Reanimated style
    transition. Every other touchable no longer runs a shade mapper. Verified on TV, phone unchanged.
  - With it + Reanimated `ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS` + draw-ahead 400: row 13/20 ms
    (22% janky), between rows 15/24; a held Right goes further than before. Staged, not committed:
    the flag lives in package.json (owner to decide).
  - Down on Discover's last row scrolled the page into its 300 dp bottom room (Android's own scroll,
    the key was passed on), hiding the row under the still top. Fixed in TvRemoteModule (9f80a30).
  - Still top picture now downloads on focus (Image.prefetch, disk only): shows ~1 s after a press.
  - Open: Android 9's WebP decoder crashed once at launch (SIGSEGV in WebPRescalerImport on a Fresco
    decode thread: the old libwebp's lazy init is not thread-safe). The still top shows the middle
    band of a 16:9 backdrop in a 330 px strip, so heads get cut: owner wants the top kept (mock first).
- 2026-12-11, part 3 (TV not available after the first minutes; nothing measured):
  - The darkening fix, draw-ahead 400 and the package.json flag went in with 15967c6.
  - Still top: the old picture fades out (0.15 s) as soon as the selection moves, so one title's
    words never sit over another's picture; owner checked it on the TV (46a2b2c).
  - Still top crop: owner approved board 3 "keep the top part" (TV Discover still top: which part
    of the picture). The picture is the whole-width 16:9 box from its top edge, the strip cutting
    its bottom. Built, types pass, NOT yet seen on the TV.
  - WebP launch crash: Android ≤ 9's system libwebp sets up its decoder/scaler parts on first use
    with no lock; Fresco's decode threads raced on it. Fix: at app start (before any image thread),
    on API ≤ 28, decode one tiny lossy and one lossless WebP at half size (MainApplication.warmWebp).
    Not yet run on the TV; the crash was seen once, so the check is: the app starts and Discover
    shows pictures; watch for it over the next launches.
  - Next: check both on the TV, then Home focus moves (last: 22% janky, 90th 23 ms), Continue
    watching / See all.

