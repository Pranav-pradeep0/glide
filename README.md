# Glide

Glide is a video and music player for Android phones and Android TV. It plays videos and music
stored on your device, videos from shared folders on your home network, videos from your Telegram
chats, and videos from addons you add yourself.

Glide contains no ads, and you don't need an account to use it.

Get it on Google Play.

## Features

### Watching videos
- Plays most video and audio formats, including AV1.
- Picks up where you left off. Recently watched videos are listed in Recents.
- Bookmark scenes in a video and jump back to them later.
- Change the audio track, audio delay and playback speed, or set a sleep timer.
- Turn on the volume leveler to make quiet dialogue easier to hear when action gets loud.
- Skip intros and recaps when the video has them marked as chapters.
- When an episode ends, the next one can start on its own.
- Make colours look richer with Colour enhancement (Subtle, Natural or Vivid).
- On phones, swipe to seek and change volume or brightness, pinch to zoom, use
  Picture-in-Picture, and shake the phone to pause, skip or seek.

### Subtitles
- Use the subtitles inside the video, add your own subtitle file, or search for one online.
- Glide can line subtitles up with the video's speech for you, for videos stored on your device.
- Change the size, position and timing of subtitles.
- Recap: when you come back to a film, get a short AI summary of what was said so far.

### Haptics (phones, experimental)
- Feel the film: your phone vibrates with loud scenes and deep sounds. Choose a style and
  strength.

### Videos on your home network
- Glide finds shared folders (SMB) on your Wi-Fi and plays videos straight from them.
- Share passwords are stored encrypted on your device.

### Telegram
- Sign in to watch or download the videos in your chats, groups and Saved Messages.
- Glide isn't an official Telegram app. It only shows the videos in your chats. You can't send
  messages or share media from it.

### Addons
- Add an addon by pasting its link. Then browse and search what it offers and play it in Glide,
  including series and live streams.
- Subtitles from your addons also work for videos on your device, your network and Telegram.
- Glide comes with no addons and doesn't suggest any. You choose every one.
- Addon links are stored encrypted on your device and never sent to us.

### Music (phones)
- Browse by track, album, artist, folder or favourites.
- Build a queue, shuffle or repeat, and keep music playing in the background.
- Follow along with synced lyrics, tune the sound with a 10-band equaliser, and play through
  Android Auto.

### Android TV
- The same app, made for the remote: every screen works with the arrow keys.
- To add an addon on the TV, scan a QR code with your phone and send the link from there.

## Privacy

Your videos and music never leave your device. A few features go online. The
[privacy policy](docs/privacy.html) lists each one and exactly what it sends.

## Building from source

You need Node 22, JDK 17 and the Android SDK.

```bash
npm install
copy .env.example .env
npm start            # starts Metro
npm run android      # builds and installs a debug version
npm test             # runs the tests
```

Fill in `.env` for the features you want:
- `AI_PROXY_URL`: our Cloudflare Worker (the `proxy/` folder), used for Recap, subtitle search
  and film details. Its API keys live on the Worker, never in the app.
- `STALLION_PROJECT_ID` and `STALLION_APP_TOKEN`: in-app updates.
- `TELEGRAM_API_ID` and `TELEGRAM_API_HASH`: from my.telegram.org. Leave them empty and Telegram
  is hidden.

The video decoders (FFmpeg, AV1) and Telegram's library come prebuilt in `android/app/libs`.

## Where things are

- `src/screens` and `src/components`: the screens and their parts.
- `src/hooks/video-player`: how the player behaves.
- `src/services`: subtitles, haptics, Recap, Telegram, network shares and addons.
- `src/store`: saved app state.
- `android/app/src/main/java`: the Android side (player, network shares, Telegram).
- `proxy/`: the Cloudflare Worker.
- `docs/`: the plan and decisions behind each feature.
- `__tests__/`: tests.

## Releasing

See [AGENTS.md](AGENTS.md) for commit messages. To release version `X.Y.Z`, write
`release-notes/X.Y.Z.txt` (500 characters at most) and push the tag `vX.Y.Z`. CI then builds the
app, uploads it to Google Play and creates a GitHub release. Small fixes that only touch the
JavaScript can go out as in-app updates with `scripts/ota.sh`.

## Licence

All rights reserved. You're welcome to read the code, but you may not reuse it. Licences for the
libraries Glide uses are in `licences/`.
