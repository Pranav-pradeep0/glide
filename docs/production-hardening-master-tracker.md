# Glide hardening lessons

What this is: the decisions, measurements and mistakes from the production hardening work that
still apply to the Media3 app. It is not a task list; only "Still open" at the end is.

- The full tracker, including the LibVLC, FFmpegKit, iOS and self-updater work (all gone), is in
  git history: `git show 7e10216:docs/production-hardening-master-tracker.md`.
- Current work is in `docs/status.md`.
- Section numbers are the old ones, because code and docs cite them.

## 3. Keys and the proxy

- The proxy has no client authentication, and its URL is packaged in the APK, so it is
  extractable exactly as the Groq key was. A shared app token would be equally extractable; do
  not mistake one for authentication. The per-IP and global rate-limit bindings are per-colo
  burst gates, not a budget, so the binding cost ceiling must be a spending limit set in the Groq
  console.
- 1.8.1 shipped the Groq key inside the APK (`react-native-config` does not encrypt packaged
  values). The key was revoked and usage reviewed; the owner attested both on 2026-09-04. The
  Groq, SubDL and OMDb keys now live in the Worker (`proxy/`). Only `AI_PROXY_URL` reaches
  JavaScript. Telegram and Stallion values do ship in the APK.
- The Worker logs route and status only. Release builds strip `console.*` except `error` and
  `warn` (`babel.config.js`). Never log audio, dialogue, authorization headers or raw provider
  errors that may contain request content. The `error` and `warn` lines that stay, and native
  `Log.*`, must not carry media links, titles, device content or credentials. What leaves the
  device is listed in `docs/privacy.html`.

## 5. Permissions

- Dependencies inject permissions Glide never declared. 1.8.1 shipped `READ_PHONE_STATE` (a
  dangerous runtime permission) and an unbounded `WRITE_EXTERNAL_STORAGE`, both visible on the
  permission list. The manifest now removes the first and caps the second at API 28. Diff the
  merged manifest after dependency upgrades; reading Glide's own manifest does not catch an
  injected permission.
- `POST_NOTIFICATIONS` is asked for only when saving a Telegram film (`TelegramService.ts`). Don't ask
  for it for playback: media-session notifications are exempt.
- Don't strip a permission a library declares without proving it unused: that risks a
  `SecurityException` in code this project doesn't control. `ACCESS_NETWORK_STATE` was kept for this
  reason.
- Don't ask for image or location access: Glide needs video and audio files only.

## 6. Network and external input

### 6.1 Cleartext

- Glide intentionally plays user `http://` and `rtsp://` streams, so
  `network_security_config.xml` permits cleartext in `base-config` and forbids it per domain for
  app-owned APIs.
- Stallion's bundle CDN (`cloudfront.net`) is deliberately **not** pinned. Pinning all of
  CloudFront would also block a user stream hosted there, which is exactly the case `base-config`
  exists to permit. The control plane on `stalliontech.io` is pinned.
- The proxy URL needs no config entry: `constants.ts` already refuses any `AI_PROXY_URL` not
  starting with `https://`, and static XML cannot know a custom proxy domain chosen at build
  time. `workers.dev` covers the default Workers domain.
- Never add "accept invalid certificate" for app APIs.

### 6.2 External intents

- `VideoPlayerActivity` is exported, so any installed app can start it with an explicit intent
  and bypass every manifest filter. `checkedUri` checks the scheme, the length, and that the path
  is not inside Glide's own storage. `onNewIntent` goes through the same check.
- **No MIME assertion on ACTION_VIEW.** The implicit VIEW filters require a video, HLS or DASH
  type, except extension-matched http(s) links, and an explicit intent can declare `video/mp4`
  for anything. So the check buys nothing against an attacker while rejecting file managers that
  send `application/octet-stream` for a real video. ACTION_SEND keeps its MIME check, where the
  sender chooses the type and the stream extra carries no scheme guarantee of its own.
- A `content://` URI with no read grant is still accepted and fails later as a decode error.
  Rejecting on a missing `FLAG_GRANT_READ_URI_PERMISSION` would also reject world-readable
  exported providers that need no grant, so it needs a device matrix first (`ponytail:` comment
  in `VideoPlayerActivity.kt`).

## 8. Player behaviour

### 8.2 Lifecycle

- Pause and resume on `onStop`/`onStart`, not `onPause`: `onPause` fires both for backgrounding
  and for entering PiP. An 800 ms grace timer existed only because the wrong callback was used.

### 8.3 How to tell faults apart before reading a trace

- Force-stop the app and clear logcat before capturing. State (focus registrations did this)
  leaks into the process, so a capture from an app that has already played something can show the
  symptom whether or not a fix works.
- Before reading a capture, name the line that would have appeared had the behaviour still been
  broken. One section was reopened three times by a trace read as evidence when it could not
  distinguish the two outcomes.
- Check the mechanism, not the comment. A wrong diagnosis (VLC events on its own thread,
  seventeen `volatile` fields added) came from trusting a comment in the file instead of reading
  the library.
- **Audio focus: three investigations began with `AUDIO_FOCUS: change=-1`, and two of them
  produced confident wrong explanations before a capture existed that could tell them apart.**
  The first blamed a second `AudioFocusRequest` around the same listener and was disproved by the
  very `held=` field it predicted would read `true`; the second blamed the abandonment guard,
  which was a real leak worth fixing but accounted for only part of the symptom. What settled it
  was one identity field and a force-stopped process. Record the discriminating observation
  before the mechanism, and prefer a field that can falsify a hypothesis over a fix that merely
  makes the line go away. (Media3 now handles audio focus: `handleAudioFocus = true`.)
- Controls must not look usable before they are. Measured: source opened to duration known was
  about 430 ms, and the seek bar showed an empty track and `00:00 / 00:00`, read as "missing".
  The gesture guard already refused the tap; the fault was presentation, not a missing guard.

### 8.5 Fixture and device set

`GeometryTest.kt` checks the resize modes against these shapes.

- Fixtures: 16:9, 2.39:1, portrait, rotated metadata, SAR != 1, MKV with three audio tracks,
  embedded and external subtitles, AC3, EAC3, HEVC, short file, long file, HTTP, HTTPS and RTSP
  streams.
- Actions: every resize mode, rotate, rapid seeks, switch audio tracks ten times, change delay,
  toggle enhancement, enter/resize/exit PiP, lock screen, receive a call, disconnect Bluetooth,
  background and foreground, swipe the task away, force-stop, unplug headphones, use the
  notification's controls, reopen the app from it.
- With notifications denied on Android 13+, media controls must still appear.
- Run both the `MainActivity` and the external-open `VideoPlayerActivity` paths.
- After native or player changes also check: Android 8/9 manual PiP, Android 12+ auto-enter,
  Android 15/16, HTTP/HTTPS/RTSP, audio focus, calls, screen lock, process pressure.

### 8.7 Progress must not re-render the screen

- Measured: idle playback re-rendered `VideoPlayerScreen` about twice a second because progress
  was copied into React state every 500 ms. Keep playback time in refs and shared values.

## 9. Background playback

- `GlidePlayerService` is a Media3 `MediaLibraryService` over the real ExoPlayer; Media3 owns the
  notification and media buttons. The session is registered in `onCreate` with `addSession`,
  because Glide's UI drives the players directly and no `MediaController` ever connects.
- The old notification's clock kept running after pause because the playback speed published was
  the rate setting (1.0), never 0. Deriving session state from the player removes that class of
  bug; do not add hand-written publish calls.
- Device check for the notification: close PiP while playing, lose audio focus to a call, unplug
  headphones. It must show paused in all three, and play from it must resume. A "session created"
  trace line alone doesn't prove it. Lock screen, Home, task dismissal, process pressure, Bluetooth
  disconnect, calls, notification controls and reopening the app must all keep what the user chose.
- A video is shown to the session without a queue (Android 9 to 11 Bluetooth crash; see the
  comment on `showVideo`).
- Turning background play on still shows "experimental" in its message (`usePlayerSettings.ts`). The
  decision behind it was to keep that label until the
  notification states had been verified on devices.

### 9.1 Foreground service crash loop (found on device, 2026-08-27)

- `ForegroundServiceDidNotStartInTimeException` on the player service, twice in 23 seconds
  across two PIDs. The loop: the process dies for any reason, the platform restarts the service
  sticky, the restart finds no host, it stops without going foreground, and the platform kills
  the process for it.
- The first death was not in the captured log. `ApplicationExitInfo` reported `pss=488MB
  rss=627MB`, so a low-memory kill of a large video process is the likely entry. Worth watching
  memory.
- The manifest must declare `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_MEDIA_PLAYBACK`
  itself. They once came in by manifest merge from a module that was deleted, and the app crashed
  about 30 s into playback.

## 10. Toolchain

- Move React Native, AGP, Kotlin and SDK together, using the RN template diff as the source of
  truth. Media3 1.11 needed `compileSdk 36` and Kotlin 2.x, which coupled it to that move.
- `android.builtInKotlin=false` and `android.newDsl=false` in `gradle.properties` are AGP 9
  opt-outs. Remove both when moving to AGP 10.
- After a toolchain move, go through Android's behaviour changes again: predictive back,
  edge-to-edge, exported components, foreground service, permissions and 16 KB pages.
- `prettier` stays the only formatter. Upgrade it as its own formatting decision, not inside other
  dependency work.

## 11. Native media and HDR

### 11.0 16 KB pages

Measured on the 2.0.0 release APK (2026-09-11), by reading `PT_LOAD` `p_align` from the ELF
program headers of every packaged `arm64-v8a` library:

| library | p_align | |
|---|---|---|
| `libffmpegJNI.so` (Media3 decoder) | 16384 | OK |
| `libavcodec/avformat/avutil/swresample/swscale.so` | 16384 | OK |
| every React Native, Hermes, Reanimated, MMKV, Stallion library | 16384 | OK |
| `libffmpegkit.so` | 4096 | blocked 16 KB devices |
| `libffmpegkit_abidetect.so` | 4096 | blocked 16 KB devices |

32 of 34 passed. FFmpegKit has since been removed, and the CI release job fails on any arm64
library or APK offset below 16 KB.

To check by hand, parse the ELF rather than trusting the build plugin; it needs no NDK on PATH,
only `od`:

    e_phoff @0x20 (u64), e_phentsize @0x36 (u16), e_phnum @0x38 (u16);
    per entry: p_type @+0 (u32, PT_LOAD == 1), p_align @+48 (u64)

### 11.5 How the washed-out HDR was found (2026-09-06)

- HDR10 played flat on LibVLC 3.x; VLC's own app played the same file correctly (Nothing AIN065,
  Android 16, `supportedHdrTypes=[2,3,4]`, `mMaxLuminance=420`).
- **It was chased through four wrong explanations before the mechanism was established.** Each
  was plausible, each was disproved by a device capture, and the pattern every time was reasoning
  from what was *present* in the build rather than what actually *ran*. VLC was silent because no
  log listener was set and verbosity defaulted to 0; verbose logging should have been the first
  move, not the fifth.
- Enhancement on that engine silently fell back to software 4K decode. That path left with
  LibVLC. Enhancement now runs as Media3 GPU effects (`docs/colour-enhancement.md`) and is
  hidden on TV.
- What Android needs for HDR (platform HDR guide): a `SurfaceView`, and a `MediaCodec` configured
  against it with the HDR profile. The system does the tone mapping; the app makes no dataspace call.
- One cheap experiment settled the engine question: a debug screen with only ExoPlayer and a
  `SurfaceView` played the file correctly (`colorSpace=6 colorTransfer=6`, BT.2020 PQ). Prove the
  engine before migrating to it.

### 11.6 Codec, subtitle and format findings

- **This phone has no Dolby decoder.** `/vendor/etc/media_codecs*.xml` lists 3gpp, alac, amr-wb,
  amr-wb-plus, dsd, evrc, flac, g711, gsm, mp4a-latm, mpeg, opus, qcelp, raw, vorbis, x-ape,
  x-ms-wma. No `ac3`, `eac3`, `ac4`, `dts` or `truehd`.
- **Without the FFmpeg decoder those files are silent with no error.** Confirmed on a dual
  E-AC-3 file: both tracks `SUPPORTED=false SELECTED=false`, ExoPlayer picked no audio and played
  on. A release APK built without the AAR once shipped with no `libffmpegJNI.so`. The AAR
  (`ac3 eac3 dca mlp truehd mp3 alac`) is a release dependency and CI checks it is in the build.
  It must never go back to `debugImplementation`.
- ExoPlayer parses embedded subtitles natively (seven tracks came back at once). FFmpegKit
  extraction took 1.5 to 3.0 s per track.
- Atmos is not a regression: E-AC-3 JOC is a 5.1 core plus proprietary object metadata. FFmpeg
  decodes the core, as VLC did, so nothing here rendered true Atmos before either.
- Test files: the 2160p `The Boys` file (3840x1600) is the HDR one. `Frankenstein...DD
  5.1.Atmos.mkv` is **SDR** 1080p (`colorSpace=-1 colorTransfer=-1`); do not use it for HDR.
- Formats lost with LibVLC, checked against Media3's extractors: **WMV/ASF** (no extractor, and
  the FFmpeg extension is audio-only) and **RTMP**. `rtsp://` works through
  `media3-exoplayer-rtsp`. **AVI is not lost**: `AviExtractor` exists, though the published
  format list omits it.

### 11.7 Colour enhancement crushed HDR blacks

- It was a defect, and not the one assumed. Media3's own shaders ran at fp16 on the device and
  zeroed everything under 0.61 nits whenever any effect was on. Fixed 2026-09-25 with `highp`
  overrides in `res/raw`, alongside the ICtCp shader that replaced the HDR matrix. Both verified
  on device. Keep the overrides when upgrading Media3.

### 11.8 Subtitle display (decision)

- Text subtitles are drawn from a cue list, not `onCues`: extracted for local files, read natively for
  streams (`onCues` draws only until that list arrives). This is for the features that need the whole
  cue list upfront: haptics, negative subtitle delay and the sync panel. Revisit only if none of
  them need it.

## 13. Stallion OTA

- OTA changes JavaScript and assets only. Native code, permissions, Gradle, React Native and
  codec changes need a Play release; `scripts/ota.sh` refuses them.
- Bundles must be signed; the app drops any it cannot verify.
- Target the exact native version, start with a small rollout, and never use OTA to get around
  the version and release process.

## 15. Tests

- Test non-obvious logic, not implementation trivia. No snapshot suite for static styling.
- Pull the decision out of the Android class so it can run on the JVM (`computeGeometry`), and
  check the test earns its keep: put the wrong rule back and see it fail.
- Changed code is not finished work: an item is done when its automated and device checks pass.
- Before a release, by hand: a clean install, and an upgrade over the latest public version with app
  data intact; first-run permission grant, deny and retry; airplane mode, slow network, timeout and
  cancel; both `MainActivity` and the external-open activity; no secret readable in the APK.

## 18. Do not

- Do not put a Groq, SubDL or OMDb key in the APK, and do not treat CI secret storage as mobile
  secret storage.
- Do not publish from an ordinary `main` push; releases come from tags.
- Do not rebuild a public version in place; bump the patch version.
- Do not remove the native PiP bounds override without testing PiP (the reason is in the
  `ponytail:` comment in `GlidePipController.java`).
- Do not call event-driven AppState reconciliation "polling", or replace ten-line relays with a
  larger registry without a bug.
- Do not delete `createCoalescedRequest` while its concurrent consumers remain untested.
- Do not replace the thumbnail queue's backpressure without a measured scroll benchmark.
- Do not update every dependency to latest independently.
- Do not mix React Native, background-service, geometry and FFmpeg migrations in one commit.
- Do not add a second state framework beside `zustand`.
- Do not drop a request's timeout, cancellation, HTTP-status check, response size or shape check, or
  its user-safe error when simplifying networking.
- Never do these without being asked: revoke a key, cancel a CI run, publish or delete a release,
  promote or roll back a Stallion bundle.
- Do not split large files merely to improve line counts.
- Do not claim iOS support; there is no iOS project.

## Still open

- `VideoPlayerScreen.tsx` is one very large component (about 2,500 lines). Position, playing
  state and tracks are held in more than one place; a per-screen controller is the real fix.
- No test for `GlidePlayerHolder` start/clear/attach order. Robolectric is now a test dependency.
- No Baseline Profile or Macrobenchmark module; generating a profile needs a device.
- Lint warnings do not fail CI (`npx eslint .` has no `--max-warnings`).
- External intents are only partly tested (`externalOpen.test.ts`, `openWithAudio.test.ts`,
  `PrivatePathTest.kt`): not the manifest, `checkedUri` or missing grants.
- The decoder AARs (FFmpeg, AV1) and the TDLib AAR are committed to the repo.
- `npm audit --omit=dev` has not been triaged. At the audit (August 2026): 23 advisories, 1 critical and 19
  high. Sort them by what the running app can reach, not by count, and record why any is accepted.
- No record of a run on a 16 KB ARM64 image with compatibility mode off; CI checks alignment only.
- No record of the notification device check in §9, or of a release passing the hand checks in §15.
- `DeepLinkService.VIDEO_EXTENSIONS` still lists `.wmv` and `.asf`, which Media3 cannot open.

## Unknown (cannot be confirmed from the code)

- Whether bitmap (PGS/VobSub) subtitles have been drawn on a device. No test content existed. On
  a Blu-ray remux, check the native `text track N codec=... lang=...` lines match the JS list.
- The spending limit set in the Groq console.
- Whether `gh attestation verify` passes on a published release asset.
- Who owns releases, keys and provider abuse, OTA rollback and privacy (no release runbook).
- Where the temperature settles with HDR enhancement on: the 10-minute run
  (`docs/colour-enhancement.md`, Known limits). Dimming and GPU cost are measured there.
