# Current status

Written for: the owner and agent sessions. This is the one list of what is open and what comes next.
Last updated 2026-12-22, from the reports named below and a check against the code.

**Keeping it true:** when work is finished, remove its line here and write the result in the feature's own
doc. Check `git log` before answering "what's next": work may be newer than this file.

## Where we are

- Last tag: v3.3.0 (2026-12-10), with addons switched off. `main` has them on. The next release is
  4.0.0, the addons release (`release-notes/4.0.0.txt`).
- Production access on Google Play: **granted** (owner, 2026-12-22). Whether a version is live in
  production yet is not recorded.
- Done since: the TV version of React Native (2026-12-18), native focus looks (2026-12-18), link checking
  and Recommended rebuilt natively (2026-12-19).

## Next, in order

1. **Owner's try-out of the 2026-12-22 build** (Settings > Version: API level 39), TV and phone: title page, player,
   Discover rows and dots, sheets. Numbers: `reports/focus-session-2026-12-18.md`, "2026-12-22". A softer corner
   shade for the Discover wheel (`DiscoverHero.tsx`) is still uncommitted: the owner's own edit.
2. **Player start and pause:** JS still stalls 0.8-1.2 s at start on TV. The controls now show in ~0.2 s, but the pause
   itself waits ~0.6 s for the redraw: do it natively first.
3. **Glide TV polish** (board linked in the same report, "2026-12-22 evening"): the slanted Discover picture and the type
   bar are built. The film page's buttons and the source filters wait for the owner's answer. Light theme not seen on TV.
4. **Focus rebuild,** steps 3–12 of `reports/focus-map-2026-12-18.md` §4 (step 1 done; step 2 built, waiting for the
   owner). The owner tries each step on the TV; a second Opus review comes before step 12.
5. **Telegram chat list and playback** (`reports/plan-2026-12-17.md` §E): not built.
6. **MKV skip hardening, The Odyssey that can't skip, Discover wheel padding** (same plan, part 6), and
   view managers kept from the first React context (`LazyViewManagers.kt`), stale after a reload.
7. **Profile every other page** and agree the fixes with the owner (same plan, part 9).
8. **Remove the temporary diagnostics** before the final commit: `src/utils/zzCommits.ts` and its import in
   `index.js`, the profile receiver in `GlideNativeModule.kt`, the "TEMP" block in `TvRemoteModule.kt`.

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
- "Color" and "Colour" both appear in the app; pick one.
- Brightness and volume sliders in the player's Playback panel (`docs/ux-overhaul.md`, Session 6).
- Dim sources that didn't play, and test a link before recommending it (Session 3).

## Bigger, not started

- Subtitles and audio: remembered choices per show, a second audio language, forced-only subtitles.
- Profiles, PIN, kids, and private play (the owner calls it "Incognito mode").
- Moving titles and the frame-stats script (Session 6b), source presets (Session 3), one-screen
  onboarding (Session 10), and Phase 3 in `docs/ux-overhaul.md`.
- Sync from device (phone to TV, one-time copy), after 4.0.0: `docs/after-addons.md` §9. Mockup approved.
- Android TV home-screen Watch Next row, random episode, next-episode sources during the credits.
- The GitHub build with tips and torrents: `docs/after-addons.md`. Desktop and web:
  `docs/desktop-and-web.md` (local file, not in git yet).
