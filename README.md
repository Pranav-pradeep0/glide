# Glide

A video and music player for Android phones and Android TV. Glide plays the files on your device,
videos on your home network, videos shared in your Telegram chats, and sources you add yourself
with addons. It has no ads and no Glide account.

Glide is on Google Play.

## What it does

**Playback**
- Plays almost any format, including AV1 and the common audio codecs (FFmpeg decoders built in).
- Resumes where you left off; Recents and Continue watching; bookmarks for scenes.
- Audio track, audio delay, speed, sleep timer, volume leveler for quiet dialogue.
- Skips intros and recaps marked as chapters; Up Next with auto-play for the next episode.
- Colour enhancement (Subtle, Natural, Vivid).
- Phones: gestures for seek, volume, brightness and zoom; Picture-in-Picture; shake controls.

**Subtitles**
- Embedded tracks, your own files, or online search.
- Automatic sync to the audio for files on your device.
- Size, position and timing controls; up to 4 lines; right letters for non-Latin files.
- Recap: an AI summary of recent dialogue when you come back to a film.

**Haptics (phones, experimental)**
- Vibrations that follow loud scenes and deep sounds, driven by sound-effect captions and the
  audio itself.

**Network shares**
- Finds SMB shares on your Wi-Fi and streams from them. Passwords are encrypted on the device.

**Telegram**
- Sign in to browse and play the videos in your chats, groups and Saved Messages, or download them.
- Glide is an unofficial app that uses the Telegram API. It isn't made by or affiliated with
  Telegram.

**Addons**
- Paste an addon link to browse its catalogues, search, and play its sources, including episodes
  and live streams. Glide comes with no addons and no list of them.
- Subtitles from your addons also work for local, network share and Telegram videos.
- Plays direct web links only (http, HLS, DASH).
- Addon links are encrypted on the device and never sent to Glide's server.

**Music (phones)**
- Tracks, albums, artists, folders and favourites; queue, shuffle, repeat.
- Synced lyrics, a 10-band equaliser, background play and Android Auto.

**Android TV**
- The same app, built for the remote: every screen works with the D-pad.
- Send an addon link from your phone to the TV with a QR code.

## Privacy

Your media never leaves your device. The online features, and exactly what each one sends, are
listed in the [privacy policy](docs/privacy.html).

## Building

Needs Node 22, JDK 17 and the Android SDK (compile SDK 37, min SDK 26).

```bash
npm install
copy .env.example .env    # fill in the values you need, see below
npm start                 # Metro
npm run android           # build and install a debug build
npm test                  # Jest
```

`.env` holds:
- `AI_PROXY_URL`: Glide's Cloudflare Worker (in `proxy/`) for Recap, subtitle search and movie
  details. Its API keys are Worker secrets, never in the app.
- `STALLION_PROJECT_ID`, `STALLION_APP_TOKEN`: in-app updates.
- `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`: from my.telegram.org. Leave them empty to hide Telegram.

Prebuilt native libraries (FFmpeg and AV1 decoders, TDLib for Telegram) are in
`android/app/libs`, each with a SHA-256 checksum that CI checks.

## Project layout

- `src/screens`, `src/components`: screens and UI; `src/components/ui` holds the shared,
  TV-ready building blocks.
- `src/hooks/video-player`: the player's logic.
- `src/services`: subtitles, haptics, recap, Telegram, network shares, addons
  (`src/services/addons`).
- `src/store`: app state (Zustand, saved with MMKV).
- `android/app/src/main/java`: native modules (player, SMB, Telegram, addons networking).
- `proxy/`: the Cloudflare Worker.
- `docs/`: plans and decisions for each feature (start with `docs/addons.md`, `docs/android-tv.md`).
- `__tests__/`: Jest tests.

## Releasing

Commit messages follow [AGENTS.md](AGENTS.md). To release `vX.Y.Z`, add
`release-notes/X.Y.Z.txt` (500 characters at most) and push the tag; CI builds the bundle,
uploads it to Google Play's internal track and makes a GitHub Release. JS-only fixes for the live
version go out as in-app updates with `scripts/ota.sh`.

## Licence

All rights reserved. The source is public to read; no licence is granted to reuse it.
Third-party licences are in `licences/`.
