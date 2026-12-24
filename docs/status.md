# Current status

Written for: the owner and agent sessions. This is the one list of what is open and what comes next.
Last updated 2026-12-24, from the reports named below and a check against the code.

**Keeping it true:** when work is finished, remove its line here and write the result in the feature's own
doc. Check `git log` before answering "what's next": work may be newer than this file.

## Where we are

- Last tag: v3.3.0 (2026-12-10), with addons switched off. `main` has them on. The next release is
  4.0.0, the addons release (`release-notes/4.0.0.txt`).
- Production access on Google Play: **granted** (owner, 2026-12-22). Whether a version is live in
  production yet is not recorded.
- Done since: the TV version of React Native (2026-12-18), native focus looks (2026-12-18), link checking
  and Recommended rebuilt natively (2026-12-19), the first-run screens as one film of moving dots
  (2026-12-23: `qrdots/Film*.kt`, `OnboardingScreen.tsx`; not checked: TalkBack, large text, landscape,
  tablets, reduced motion).

## Next, in order

1. **Source picks on a slow line** (committed, built, not installed on the TV): install, then check that testing doesn't sit
   idle and that a slow film offers a lighter 1080p or 720p, not 480p. Then the rest of "Still open" in
   `reports/focus-session-2026-12-18.md`, "2026-12-22 night".
2. **Phone check:** nothing from 2026-12-22 has been tried on a phone. The list is in the same report, "Try on the phone".
3. **The Discover wheel's softer corner shade**, the owner's own edit: committed for 4.0.0 (2026-12-23).
4. **Focus rebuild,** steps 3–12 of `reports/focus-map-2026-12-18.md` §4 (step 1 done; step 2 built, waiting for the
   owner). The owner tries each step on the TV; a second Opus review comes before step 12.
5. **Telegram playback** (`reports/plan-2026-12-17.md` §E): built; the chat list works on the TV, a film is not tried.
6. **View managers kept from the first React context** (`LazyViewManagers.kt`), stale after a reload.
7. **Profile every other page** and agree the fixes with the owner (same plan, part 9).

## Needs the TV, with the owner present

- Discover's big picture: the crop that keeps the top part, and the Android 9 start-up crash fix for WebP
  pictures. Both built 2026-12-11; no record of a check on the TV.
- Slow-server switch and the cut for a link that only trickles: built, not seen.
- The rest of the owner's check list: `reports/plan-2026-12-17.md`, "Owner's TV checks still to do".
- Remote media keys, sofa readability, Back from an album: `docs/android-tv.md`, Known gaps and checklist.
- Downloaded Telegram films syncing subtitles (f9b33d2) and download Pause/Resume (9c1f50f): no record
  of a check, phone or TV.
- The full device check and its measurements: `docs/ux-overhaul.md`, Session 5 and §10.
- Frame targets are missed (last recorded: 22% late frames, target 5%): `docs/tv-low-memory.md` §7.

## Needs the owner

- The wording list on the design board (page 5) is approved (owner, 2026-12-22), but the owner is still
  unsure about a few entries. Which ones is not recorded: ask before 4.0.0.
- Is 3.3.0 promoted to production? It was the next step in `docs/play-launch-backlog.md`: staged rollout,
  then `PLAY_RELEASE_STATUS` back from `draft`.
- Approve the 4.0.0 release notes.
- Paste the Telegram line into the Play listing (`docs/after-addons.md` §6), if not done yet.
- Two things the 2026-12-17 plan waits for: the full flixnest addon link, and a screenshot of the player
  overlay's padding.
- "The child already has a parent" crash: needs the steps, or a crash on the test build.
- TV start logo: a still icon on Android 9 is recommended.
- Search mockups await approval; recent searches, typo tolerance and a better "Nothing found" wait for them.
- Phone check after the move to the TV version of React Native was skipped on 2026-12-18.
- Open picks: `reports/whats-next-2026-12-09.md`, "Needs the owner".

## For the 4.0.0 release

**Plan (owner, 2026-12-22), in this order.** It comes before the focus rebuild's remaining steps, unless the owner says otherwise.
Parts 1, 2, 3 and 5 are built and their code is reviewed (part 5's web page is online). The first TV check is under part 4.
1. Leftovers: the repeated stall on a slow line, the wheel's grey tiles (both in `docs/improvements.md`). "Colour" is
   already the one spelling in the app's text (searched 2026-12-22).
2. Search: recent searches, typo tolerance, a better "Nothing found". Built as the owner approved (`docs/ux-overhaul.md`,
   "Search mockups on the board").
3. Safe clean-up only: unused code and exact duplicates from `docs/ponytail-audit.md`. The player's gestures and HUD
   (batch 5) and the stores' saving (batch 6) wait until after 4.0.0.
4. One full check on the phone and the TV. A phone check of the build before these parts (2026-12-22) found no crash and
   seven faults. Six are fixed; the seventh (the keyboard over folder search's "no match") should be gone with the new
   search: look. Look too: closing the Resumed card or Skip intro with its X on TV goes straight to Play (it flashed
   Audio first); light theme on Discover, a film page and a video page: white clock over the picture, dark after scrolling.
   Phone, 2026-12-23 (API level 41, sound off during a call), no crash: search, light theme, names, subtitle sample,
   Settings › Sync, playback, the speed buttons, the music controls and queue, and Music's new A–Z strip (205 songs,
   1 janky frame in 200) are right. Second phone check the same day (API levels 44 and 45, muted): volume keys and swipe, a
   film's own English subtitles, no data track among a video's subtitles, and the page's Google Play button are right.
   Found and fixed (45): a video's Details left out the subtitles inside an MKV. Found, not fixed: the strip in a library
   of thousands (`docs/improvements.md`). Left on the phone: sound itself, and Telegram's QR page (the phone is signed in,
   and signing out deletes its Telegram downloads).
   TV, 2026-12-23 (API level 44), no crash. Right: the four QR screens and their dots (30 frames a second, none late on
   the 1 GB TV), every button, field and the keyboard on them, a link sent to Add addon, its error, setup and Install
   pages; the wheel's posters on row changes (no grey); recent searches, a typo and "Nothing found". Found and fixed there:
   "Use phone number instead" came back to the QR code; a page slower than a few seconds left the remote on the rail's
   Search; a recent search left the cursor at its start; a guest sign-in Windows refuses showed a raw code.
   The Sync, Add addon and Network codes, read from a picture of the TV, open the right page on the phone (2026-12-23), and
   Sync's opens "Send to TV" with the TV found. Nothing was sent.
   Left on the TV, with the owner: scanning those three codes with the phone's camera, a slow film, and
   closing the Resumed card or Skip intro with its X. Music's A–Z column needs no TV check: Music isn't on the TV.
   Reported by the owner 2026-12-23: pictures in a focused TV row were shown in negative, as the row's colours are flipped
   natively. Fixed at that flip (API level 46: `KEEP_COLOURS` and `KEEP_HUE` in `src/utils/tv.ts`). Seen on the TV: Recents,
   Home's folders, a folder's list, Telegram's chats, Addons, a video's menu with its red Delete, Settings, and the light
   theme. Left: the player's playlist and chapters, which need a video playing.
   Moving dots, 2026-12-23 (API level 48): every shape fills the same square, level with the code, with the page's 48 dp
   margin (`DotsMath.layout`). Seen on the TV's Sync, Add addon and Network pages; the plane's nose passes the margin by
   under 10 dp as it flies. Not seen: Telegram's code page (signed in) and the pages after a send or sign-in. The web page
   got the same sizes and its own room above the heading: seen on the phone from a local copy, published 2026-12-23.
   Played by the owner on the TV, 2026-12-23: a streamed film froze a minute after each long pause (13 s and 36 s), as the
   server had dropped the unread connection and the read waited out its 60 s. Fixed in `AddonSource.RangeGuard` (API level
   49): a connection idle for 30 s is reopened. Left: pause a film 10 minutes on the TV, then watch 2 minutes.
5. Phone to TV copy (`docs/after-addons.md` §9), with its own check. If it isn't solid, 4.0.0 ships without it. First real
   copy worked on 2026-12-23 and lost nothing on the TV; what is left to check is in `docs/sync-from-device.md`.
6. The 4.0.0 release. The temporary diagnostics are out (API level 51).
   "Contact" is in Settings › About (owner, 2026-12-23). The web page's app link file is online. Left: measure how fast the TV's
   subtitle panel opens on this clean build (1.26 s on 2026-12-23, with the diagnostics in). Tips ("Support Glide")
   go into 4.0.0, and 4.0.0 is not released until they work (owner, 2026-12-23): the payments profile's name and
   bank account verified, the products made, and a real test purchase passed. Reviewed and merged into `main` 2026-12-23 (API level 52); next: `docs/after-addons.md` 3.4. Their row still hides
   when Play returns no products.
   Tested 2026-12-24: all 10 purchase cases pass on the phone (`docs/after-addons.md` 3.4), so tips no longer hold up 4.0.0.
   Also in 4.0.0, 2026-12-24 (API level 53): the moving dots on the phone's empty Discover, Telegram
   sign-in, first Network visit and Send to TV, darker in the light theme; changing a sort no longer scrolls the list
   (`STAY_PUT`); sources played before are marked in the sources list (`playedKey`, kept from this build on). Seen on the
   phone; on the TV still to see: the played mark with the remote. The dots were blank on the owner's TV (shader over the
   Mali-400's 512 instructions); fixed in API level 54 and seen there on Telegram, Add addon and Sync. Not rechecked on a phone.
   Store page, 2026-12-24: approved by the owner, not uploaded. In `Desktop/glide-play-screenshots`: `posters-4.0` (8 phone
   images, banner; `tv/` has 6 and a banner), `store-listing-4.0-new.txt`, `short-description-4.0.txt`.
   "What's new" approved 2026-12-24: `release-notes/4.0.0.txt`.

The release checklist is at the end of `docs/addons.md` §13. Still missing: the copyright contact in
Settings › About. Production access, which this release waited for, is granted.

## Smaller, buildable

- `docs/improvements.md` (rough edges) and `docs/ponytail-audit.md` batches 5–9 (simpler code).
- React Compiler: device test, then the player (`docs/review-tracker.md`, RC-4 to RC-6).
- Player hardening gaps: end of `docs/production-hardening-master-tracker.md`.
- Haptics: tune strengths on the phone; explosions without captions are still missed.
- "Matches this video" and Original/Dubbed labels; no image fade-in on low-memory devices.
- Film start (~0.7 s): preload the chosen link. The next episode's pick still reads all labels in one go
  (`autoPick` in `AddonService.ts`). Media3 1.12.0 once stable.
- Brightness and volume sliders in the player's Playback panel (`docs/ux-overhaul.md`, Session 6).
- Dim sources that didn't play, and test a link before recommending it (Session 3).

## Bigger, not started

- Subtitles and audio: remembered choices per show, a second audio language, forced-only subtitles.
- Profiles: 4.1 (owner, 2026-12-23). First a name, a picture, and history and Saved per person; then PIN and kids.
- Incognito mode (private play): designed, then set aside by the owner (2026-12-23). Not in 4.0.0.
- Remembered devices for Sync (owner's idea, 2026-12-23; suggested for 4.1, not agreed). Today the TV listens only while its
  code is on screen and each code works once. Needed: a lasting key per pair made at the first scan, the TV announcing
  itself on the home network while Glide is open (`smb/Discovery.kt` already finds shares that way), a list with Send and
  Remove. Then auto sync of Continue watching while both have Glide open; removals and two-way changes need rules first.
- Moving titles and the frame-stats script (Session 6b), source presets (Session 3), and Phase 3 in `docs/ux-overhaul.md`.
- Android TV home-screen Watch Next row, random episode, next-episode sources during the credits.
- The GitHub build with tips and torrents: `docs/after-addons.md`. Desktop and web:
  `docs/desktop-and-web.md` (local file, not in git yet).
