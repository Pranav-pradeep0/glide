# Sync from device: how it works, and the device check

The idea and the approved look: `docs/after-addons.md` section 9. This file: what was decided while
building it, what must happen before release, and the check list for a phone and a TV together.

## How it works

1. The TV shows a QR code: `https://glide.glidemediaplayer.workers.dev/sync#1.<address, port, key>`.
   The key is random, made for this one code. Browsers never send what follows `#`.
2. The phone's camera opens that link in Glide (a verified Android App Link). Without Glide, or with an
   older one, the page in `site/` opens instead: a button for Glide and a Google Play link.
3. The phone asks the TV its name, the user ticks what to copy, and the phone sends it once.
4. The TV checks every entry, saves all of it or none, and only then answers. The phone says "Sent" on
   that answer.

- Everything sent is sealed with the key (AES-GCM). The code ends after one use, 5 minutes, or leaving
  the screen. A wrong key is refused and does not use the code up.
- Joining rules and their reasons: `src/services/sync/merge.ts`. Checks: `payload.ts`. Saving and undo:
  `SyncService.ts`. Native part: `android/.../sync`.
- Passwords of network shares are never sent.
- Known limit: Android killing Glide in the few milliseconds of saving can leave only some parts saved.
  Nothing is lost, and sending again completes it.

## Before release

- The address, the owner's choice (2026-12-22), is in `SyncCode.kt` (`PREFIX`), `AndroidManifest.xml` and `site/`.
- The Play signing fingerprint is in `site/public/.well-known/assetlinks.json` (2026-12-23), read from the Play
  copy of 3.3.0 on the owner's phone, matched with Play Console by the owner, and online. Never add the test build:
  its signing key is public. Left: a scan opening Glide itself, which needs 4.0.0 installed from Play.
- Open, 2026-12-23: Google's checker still answers 404 for that file, half an hour after it went online, though it answers
  200 and JSON to every request from here (any user agent, HTTP or HTTPS, a host ending in a dot). Cause not known; an
  answer remembered from before it was online is the likeliest. Android needs this check to pass, so ask again before release:
  `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://glide.glidemediaplayer.workers.dev&relation=delegate_permission/common.handle_all_urls`
- Ask the owner, then deploy the page: `npx wrangler deploy` from `site/`.

## Device check

Needs a build with the hook-up commit on both. The page need not be online. On the phone (Android 12 or
later), once, to let the test build open the link:
`adb shell pm set-app-links --package com.glide.player.test 2 glide.glidemediaplayer.workers.dev`

Without changing that setting, adb can open the link in the test build, with the text read from the TV's code (tried
2026-12-23, it reaches "Send to TV"). This tests everything but the camera's own hand-over:
`adb shell am start -a android.intent.action.VIEW -d '<link>' -n com.glide.player.test/com.glide.app.MainActivity`

TV, with the remote:

- [x] Settings > Sync sits between Subtitles and Storage; the row takes focus and opens the sheet.
- [ ] The code scans from the sofa, in light and dark.
- [ ] Back and Cancel close the sheet, and focus returns to the row.
- [ ] With the network off, it says "Not connected to a network".
- [ ] After 5 minutes a new code replaces the old one.

Copy, phone and TV on the same Wi-Fi:

- [ ] Scanning opens Glide at "Send to TV" with the TV's name, both with Glide closed and already open.
- [x] Settings are not ticked at first; counts match what the phone has.
- [x] Send everything: the phone says "Sent", the TV lists what was added, and Done closes it.
- [ ] The TV's own addons, places, saved titles and shares are all still there.
- [ ] A film half watched on the phone resumes at that place on the TV.
- [ ] A copied addon finds links; one turned off on the phone is off on the TV.
- [ ] A copied share asks for its password when opened, then works.
- [x] Restart Glide on the TV: everything copied is still there.
- [x] Send again: 0 added, nothing doubled.

When it can't:

- [x] Scan a used code, or one whose sheet was closed: "Couldn't reach the TV".
- [ ] Phone on another network: the same message, within about 10 seconds.
- [ ] Phone on mobile data and on Wi-Fi without internet: still finds the TV.
- [x] Leave the sheet while the phone is choosing, then send: nothing on the TV changes.
- [x] Open Glide from Recents after a copy: the old link does not open again.

First real copy, 2026-12-23 (API level 45 on both, link opened over adb, Settings not ticked): the phone offered 10
addons and 23 films and episodes; the TV said 4 addons added, 20 updated, and the phone "Sent to TV". The used code then gave
"Couldn't reach the TV". Before it the TV had 7 addons and 18 rows in Recents. After it and a
restart: all 7 addons plus the 4 new ones, and all 18 rows among 37. A film can show twice in Recents when it was played
from two files or addons; the copy matches the exact source. Second copy (API level 46): 0 added, 0 updated. The code
closed on the TV while the phone was choosing: "Couldn't reach the TV" after 6 s, nothing sent. "Send everything" was tried
without Settings and with no share on the phone. Unchecked too: Cancel (Back is right), and the TV's own places and shares.
Found: reopened from recent apps after Android had closed it, Glide opened the old link again, as a restored activity gets
its first intent without the history flag. Fixed for sync links, shared addon links and opened songs (API level 47,
`MainActivity.onCreate`), and seen on the phone: Home opens, and a new link still works.

After the page is online, with the Play build: a phone with an older Glide, and one without Glide, both
get the page; its button and its Google Play link work.
