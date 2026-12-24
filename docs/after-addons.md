# After addons: Telegram wording, tips on Play, and the GitHub build

Written for: the agent session that starts **after `docs/addons.md` is finished** (its Sessions
6b–9), and the owner. Planned 2026-11-25. Research was done that day (sources in section 8);
**unverified** marks what wasn't checked on an official page. Plan each session before coding;
re-check versions and policy text before relying on them.

> **Status 2026-12-22.** The Telegram wording (section 2) is done. Tips (section 3) are built on their
> own branch and wait for a real test purchase (3.4). Everything else is an unbuilt plan: re-check versions before use.

---

## 1. Decisions (owner, 2026-11-25) — reopen only with the owner

1. **Glide stays free on Play.** No price, ever (a free Play app can't become paid; closed-test
   testers would have to buy it).
2. **Telegram sponsored messages: not needed.** Glide never shows channels
   (`telegram/TelegramModule.kt` `listable()`; `docs/telegram.md`, the "Scope of the first release" bullet). Telegram API Terms 3.3
   only covers apps that show channel content. **If channels are ever added, sponsored messages
   come with them**: TDLib in `android/app/libs/glide-tdlib-release.aar` already has
   `getChatSponsoredMessages`, `getVideoMessageAdvertisements`, `view/click/report…` (checked
   2026-11-25). The owner prefers a card between videos over anything on the player.
3. **Play build earns through optional tips** (Play Billing, consumable one-time products). No
   feature is locked. No links to other ways to pay inside the Play build.
4. **A second build for GitHub** (reverses "Play only, no flavor split" in
   `docs/play-launch-backlog.md`). It has **donation links** and **torrent sources for addons**
   (reverses `docs/addons.md` decision 2 for the GitHub build only). The Play build never gets
   torrent code and **never mentions or links to the GitHub build**.

---

## 2. Telegram wording (do first; text only)

> **Done** in the app (`TelegramScreen.tsx`) and README, with the owner's wording (below). Left: the 3.2 money line once tips ship.

Telegram API Terms (https://core.telegram.org/api/terms): 2.2 an unofficial app must say so
prominently in its store description and any in-app intro; 2.3/2.4 no "Telegram" in the app's
title, no official Telegram logo; 3.2 list every way the app makes money in all store descriptions.
If Telegram finds a breach it gives 10 days to fix, then cuts the API key (every install loses
Telegram).

- **Store listing** (`C:\Users\Pranav\Desktop\glide-play-screenshots\store-listing.txt`, then the
  owner pastes it into Play Console): add to the full description, near the Telegram paragraph:
  "Glide is an unofficial app that uses the Telegram API. It isn't made by or affiliated with
  Telegram."
- **In-app intro** = the sign-in screen (`src/screens/TelegramScreen.tsx`, the heading block around
  `title = 'Sign in to Telegram'`). Add the same line as a small secondary text under the lead,
  every sign-in step, phone and TV.
- **README** (GitHub): the same line.
- 2.3/2.4: already fine. App title is "Glide"; the Telegram row uses Feather's generic `send` icon,
  not Telegram's logo. Keep it that way.
- 3.2: once tips ship, add to every store description (Play listing and README): "Glide has no ads.
  You can support it with optional in-app purchases; nothing is locked behind them." (GitHub
  README: "…with donations (GitHub Sponsors, UPI)".)

---

**Done 2026-12-01** (owner's wording): "Glide isn't an official Telegram app. It only shows the
videos in your chats. You can't send messages or share media from it." On the sign-in screen
(every step, phone and TV), the README and the store listing file. Left: the 3.2 money line once
tips ship.

## 3. Tips on the Play build

### 3.1 Rules (checked 2026-11-25)

- Play Payments policy (answer/9858738) §2: payments for "app functionality, digital content or
  goods" must use Play billing. §3 exempts only "peer-to-peer payments, online auctions, and tax
  exempt donations"; a personal developer isn't tax-exempt, so tips go through Play Billing. §4:
  apps "may not lead users to a payment method other than Google Play's billing system" → no
  GitHub Sponsors / UPI / Ko-fi links or text in the Play build.
- Developer Distribution Agreement §4.5: don't use Play to facilitate distribution outside Play →
  no "get the GitHub version" anywhere in the Play build or listing.
- Play Billing Library: **9.2.1** (2026-12-08; checked 2026-12-23). Accepted by Play until 2028-08-31
  (v8 until 2027-08-31).
- Consumables: acknowledge/consume each purchase (`consumeAsync`) or it's refunded after 3 days;
  consuming lets the same person tip again.
- Fee: 15% on the first $1M a year (15% tier; owner confirms enrolment in Console). Google's new
  structure (10% + 5% for Play Billing on the first $1M) reaches every country by 2027-09-30.
- Owner needs a **payments profile** (legal name, real address, no PO box) and **PAN** under
  Payments profile › Settings › India tax info (0.1% withholding with PAN, 5% without). GST only
  if GST-registered (unverified).

### 3.2 What to build

- Products (Console, by the owner): `tip_small` ₹49, `tip_medium` ₹149, `tip_large` ₹399, one-time,
  consumable. Prices in other countries: Play's automatic conversion.
- Built without a flavor, so in `src/main`: 3.3 says what moves when section 4.1 adds one.
- Native module: `products()` (formatted local prices from
  `queryProductDetailsAsync`), `buy(id)`, consume on success, and on every app start finish any
  pending/unconsumed purchase (`queryPurchasesAsync`). Emits `purchased` / `cancelled` / `error`.
  No server: tips unlock nothing, so no verification backend is needed.
- JS: Settings › About › **"Support Glide"** row → a screen with one short line ("Glide is free
  and has no ads. If you enjoy it, you can buy the developer a coffee."), three buttons with Play's
  prices, a thank-you state after a purchase. Remember "has supported" only to show a small
  thanks; nothing else changes. Hidden when Billing is unavailable (no Play Store, some TVs).
  D-pad reachable with focus states (AGENTS.md "Android TV").
- No supporter perk for now (alternate icons etc.: later, if asked).
- Test with license testers (Play Console › Settings › License testing) on the internal track.
- Data safety: check whether Console asks about purchase history for Play Billing (unverified);
  privacy page: one line "Tips are processed by Google Play; Glide never sees your payment details."

### 3.3 What is built (2026-12-23)

- `android/…/tips/Tips.kt`: every decision, without Android or Play types. `PlayTips.kt`: Google Play,
  what is saved on the device, and the app-start hook. `TipsModule.kt`: the bridge.
  `src/native/TipsNative.ts`: the bridge's other side and what the page shows for each state (no words).
- `src/components/SupportSheet.tsx`: the page (a bottom sheet; on TV the side panel) and its words. The row is the
  first in Settings › About. Design and words approved by the owner 2026-12-23, icons coffee, pizza, cake:
  https://claude.ai/artifact/DLieY96ZqKNht8VqS9e8R5
- The test build can't show the row (Play knows no products for its app id), so how the page looks on a real phone and
  TV is first seen in 3.4 step 9.
- **Flavors**: none added. When section 4.1 adds `play` and `github`, move `PlayTips.kt`, its test and
  the `billing` dependency (`playImplementation`) to `play`. `TipsModule.kt` and two lines in
  `MainApplication.kt` name it, so they move too or `github` gets an empty `PlayTips`. Without the
  module, `watchTips` never reports and Settings shows no row.
- A paid tip is thanked for as soon as Play says it is paid, then consumed, tried again (2 s to 15 min
  apart) while the app runs and at every start or return. Known limit: if a slow payment completes while
  Glide is closed and it isn't opened within 3 days, Google refunds that tip. Closing the gap needs a
  server or a background job; not worth it for tips.
- The Settings row shows only once Play has returned at least one product, and goes away when Play says that
  billing or the products aren't there. A device that has shown it keeps it while offline. Nothing billing does
  happens during the app's start: Play is first asked 3 seconds after it.
- Saved: `glide_tips` preferences (row shown, thank-you due, has supported, hashes of the last 20
  payments). No tokens or order ids, there or in the trace log (answer codes only, area `tips`).

**Only a real purchase can prove** what 3.4 step 9 lists: the test build is `com.glide.player.test`, so Play
returns no products for it. Google's pages don't say whether one-time purchases work on Android TV: if
Play says no there, the row stays hidden, and a TV can be tried in the same round.

### 3.4 Owner's steps, in order (checked on Google's pages 2026-12-23)

Do the money and identity parts yourself; no agent needs those details.

**Where it stands (2026-12-24).** Steps 1 to 9 are done: all ten cases pass on the owner's phone with 3.9.0 from Play, test
cards only. India's prices are ₹49, ₹149 and ₹399: set them with the pencil on India's own row, as the bulk edit rounds them
to ₹50, ₹150 and ₹400 ("Price Charming"). Glide's page can show old prices for a while after a change; Play's screen is right at once.
- Case 6: open Glide within 3 minutes of the approval. The first try was opened too late, so Google refunded that test order.
- Case 9: the page is right, but a tip pressed without a network opened Play's screen, which says "Loading..." for good and
  reports nothing. Fixed after 3.9.0 (API level 53): Glide checks for a network first and says so itself.
- Also changed after 3.9.0: Done clears the navigation bar, the message's icon is level with its text, and "You pay through Google
  Play." is gone. These and the network check are not seen on a device yet: the next Play build shows them. A TV is not tried.

Open: BillDesk's video KYC (Mon to Sat 9:30 to 18:00). Google's help says that only sales outside India wait for it, so it doesn't
hold 4.0.0; if it isn't done by then, offer the tips in India only. The profile's name is approved. The terms for the 15% fee: not confirmed.

3.9.0 was built without a tag or a push: `package.json` set to 3.9.0 (not committed), `./gradlew bundleRelease
-PallowDebugSigning=true` with the local `.env` (same values as the 3.3.0 bundle), the debug signature removed from the bundle, then the
owner signed it with `jarsigner` and `glide-upload.p12`. Its certificate is the one 3.3.0 was signed with. Addons are on in it: never promote it.

1. Play Console: finish the **payments profile** (name, bank account), and PAN under its India tax info. Google
   asks for the profile before anything can be sold.
2. After the tips branch is merged into `main`: a version with tips goes to **Internal testing**. The usual tag
   builds the signed bundle, and the owner uploads it by hand, as for every release so far: there is no
   `PLAY_SERVICE_ACCOUNT_JSON` secret, so the job skips Play (the bundle is the run's `Glide-vX.Y.Z-aab` artifact). Use a number **below 4.0.0** and above 3.3.0, such as
   `3.9.0`: Play never takes the same number twice, so 4.0.0 stays free if a test finds a fault. A tag also makes
   a public GitHub Release. Google shows the products pages only after a version with billing is on a track.
3. **Monetize with Play › Products › One-time products › Create one-time product**, three times:
   | Product ID (can never be changed) | Name | Price in India |
   |---|---|---|
   | `tip_small` | Small tip | ₹49 |
   | `tip_medium` | Medium tip | ₹149 |
   | `tip_large` | Large tip | ₹399 |
   Description, for all three: "An optional tip for Glide's developer. It doesn't unlock anything." Then the tax page.
4. In each, add one purchase option: ID `buy`, type **Buy**, not Rent, with "Quantities and limits" left off. Available
   in all countries, the India price above, Google's conversion for the rest. "Consumable" is not a setting: the app does it.
5. Press **Activate** on each. A product that isn't active is not returned to the app.
6. **Manage account › Play apps settings › Monetization settings › License testing**: add the tester's Google account by
   email list, save. The account that owns Play Console always counts as one.
7. **Internal testing › Testers**: add the same account, open the join link with it and accept. A new link can take
   several hours; a new version takes minutes.
8. Install Glide **from Google Play** on the phone with that account. Don't start if the buy screen doesn't show
   "Test instrument": it would be a real payment.
9. Try, in this order. Between steps nothing should be bought by itself.

| # | Do | Should happen |
|---|---|---|
| 1 | Open Settings › About, with the network on | "Support Glide" is there, with Play's prices inside |
| 2 | Medium tip, press Back on Play's screen | "Payment cancelled." The tip can be pressed again |
| 3 | Medium tip, "Test instrument, always declines" | A "didn't go through" line, no thank-you |
| 4 | Medium tip, "Test instrument, always approves" | One thank-you |
| 5 | Medium tip again, the same way | Play sells it again, one more thank-you |
| 6 | Small tip, "Slow test card, approves after a few minutes" | "Payment pending", no thank-you; that tip can't be pressed. Close Glide fully, wait until Google's email, open Support Glide: one thank-you |
| 7 | Small tip, "Slow test card, declines after a few minutes" | Pending, later gone; no thank-you |
| 8 | Large tip, approve, and close Glide from Recents while Play's screen is still open | Open Glide again and Support Glide: one thank-you if Google took the payment, none if not |
| 9 | Airplane mode, then open Support Glide | "Couldn't load prices" or the earlier prices; no crash |
| 10 | 10 minutes later: Play Console › Order management | The approved orders are **not** refunded or cancelled. Test orders the app did not finish are refunded after 3 minutes, so this proves that it finishes them |

10. Before 4.0.0 goes to production: the texts in 3.5, and the store description's money line (section 2, "3.2").

A second way to test, without a new upload: Google lets a licence tester install a build from a computer if its app id
is the Play one, whatever its signature. It has to replace the Play install and its data, so use a spare device.

### 3.5 Words for the privacy page and Data safety

- `docs/privacy.html`, one row in the table (approved by the owner and added 2026-12-23; live once `main` is pushed): **Tips** · "Which tip you choose. You pay on Google Play's own screen, and
  Glide never sees your card or payment details." · "Google Play, directly" · "Only if you leave a tip".
- **Data safety: nothing to add.** Google's help (answer/10787469) says that an app using Google Play's billing system
  doesn't declare what that service collects, and data that stays on the device isn't declared either. Glide sends
  nothing about tips anywhere: "Purchase history" and "User payment info" stay unticked.

---

## 4. The GitHub build

### 4.1 Build setup

- **Product flavors** in `android/app/build.gradle`, dimension `store`: `play` and `github`.
  Play-only code and dependencies in `src/play/`, GitHub-only in `src/github/`. A class with the
  same name in both (e.g. `com.glide.app.Store`) gives main code one entry point:
  `Store.torrentSource(): DataSource?` (null on Play), `Store.billing…`. No reflection.
- **`github` applicationId: `com.glide.player.github`**, launcher label "Glide". Both builds can be
  installed side by side; data isn't shared. Settings › Version says "GitHub build".
- **Signing:** a new owner-held key just for this build (`glide-github.p12`, alias `github`),
  secrets `GITHUB_BUILD_KEYSTORE_BASE64/_PASSWORD/_KEY_PASSWORD/_KEY_ALIAS`, backed up in
  `Desktop\Glide-secrets`. If it's ever lost, GitHub users reinstall once; Play is unaffected.
- **JS knows which build it is:** add `store: BuildConfig.FLAVOR` to
  `GlideNativeModule.getConstants()` → `STORE` in `src/native/GlideNative.ts`. Bump `API_LEVEL`.
  The JS bundle is shared; GitHub-only screens show only when `STORE === 'github'` **and** their
  native module exists.
- **OTA (Stallion) is Play-only.** The `github` flavor gets empty Stallion keys (no OTA). Its users
  update from GitHub Releases.
- **Update check (GitHub build only):** once a day, `GET
  https://api.github.com/repos/Pranav-pradeep0/glide/releases/latest`; if its tag is newer, a row
  in Settings "Glide X.Y.Z is out" → opens the release page in the browser. No in-app installer, no
  `REQUEST_INSTALL_PACKAGES`. (Obtainium users need nothing.)
- **CI** (`.github/workflows/android-ci.yml`): the tag job also runs `assembleGithubRelease` with
  ABI splits for that flavor only → `Glide-vX.Y.Z-github-arm64-v8a.apk`, `…-armeabi-v7a.apk`,
  `…-universal.apk`, attached to the GitHub Release. Same FFmpeg/16 KB checks as the Play APK.
  The Play-signed universal APK stays on the release too, named `Glide-vX.Y.Z-play.apk`. The
  release text says which is which in one line each. Play's job (`bundlePlayRelease`) is unchanged
  apart from the task name.
- Telegram, recap, ACRA, addons: same in both builds. Telegram's terms apply to the GitHub build
  too (section 2).

### 4.2 Donations in the GitHub build

- Settings › About › **"Support Glide"** (the same row as Play; different screen content by `STORE`):
  - **GitHub Sponsors**: India is a supported region; payouts via Stripe Connect to an Indian
    bank account; W-8BEN. Owner sets it up; the button opens the Sponsors page.
  - **UPI** (Indian donors): button opens `upi://pay?pa=<VPA>&pn=Glide&tn=Support%20Glide&cu=INR`
    with no `am`, so the donor types the amount; if no UPI app answers, show the VPA with Copy. On
    TV: a QR of the same link (the addon S10 QR encoder, `docs/addons.md` 9.3). NPCI ended P2P
    *collect* requests in Oct 2025; a pay link the donor opens isn't a collect request.
    Whether a personal VPA may take donations is unverified; owner checks with their bank.
  - Optional third: Liberapay (India via PayPal only) or Ko-fi (PayPal; unverified). Default: skip.
  - The VPA and Sponsors URL are build constants (`.env` → `JS_ENV`, github flavor only), never in
    the Play build.
- README and `docs/privacy.html` (website) may show the Sponsors link and UPI for everyone; that's
  outside the Play app.

### 4.3 Torrent sources for addons

**What the user sees.** In the GitHub build, the addon source list (`SourceSheet.tsx`, title page
list) also shows sources that are shared peer to peer, tagged **"P2P"**. Picking one plays it in
Glide's player while it downloads. Copy stays plain: "P2P", "people sharing this", never
"torrent" in the main UI (the Settings section may say "P2P (BitTorrent)").

**Engine: libtorrent4j `2.1.0-39`** (latest, 2026-02-07; `org.libtorrent4j:libtorrent4j` +
`libtorrent4j-android-arm64` / `-arm` / `-x86_64`, `githubImplementation` only). It needs
Android 9 (API 28), so the **`github` flavor sets `minSdk 28`** (owner, 2026-11-25: Android 8
doesn't matter); the Play flavor keeps 26 (raise it too only if Play's stats show no Android 8).
MIT, wraps libtorrent 2.1 (BSD-3), BitTorrent v2 included; LibreTorrent runs on it.
arm64/x86_64 libs are 16 KB aligned. Adds ~6 MB per ABI APK. R8: keep
`org.libtorrent4j.swig.libtorrent_jni`. Re-check Maven Central for a newer build before adding.

Alternatives checked 2026-11-25:
- **librqbit 9.1.0** (Rust, Apache-2.0, very active, built-in streaming that blocks until pieces
  arrive and prioritises them): the best fallback. Costs a JNI layer + `cargo-ndk` build in a
  private repo like `glide-tdlib`, and its streaming duplicates what `StreamWindow` already does.
  Switch to it if libtorrent4j (one maintainer, quiet since 2026-02) breaks on a new Android/NDK.
- Webtor "Torrent Player" engine (Rust, MPL-2.0): not published as a library; we'd vendor source.
- anacrolix/torrent (Go, MPL-2.0): gomobile + Go runtime; no gain over the above.
- TorrServer (GPL-3: can't ship in a closed app), TorrentStream-Android (archived 2023).

**Reuse the Telegram streaming design.** `telegram/TgWindow.kt` already does "wait at the edge of
what's downloaded, pull the download ahead of the reader, give up when nothing arrives" behind a
two-method interface free of TDLib types (`prefixAt(pos)`, `download(offset, limit)`). Session G2
moves it to `player/StreamWindow.kt` (rename only, tests kept) and the torrent side implements
that interface:

- `prefixAt(pos)` → bytes from `pos` up to the first piece we don't have (`havePiece`), within the
  chosen file.
- `download(offset, limit)` → `resetPieceDeadline` on the old window; `setPieceDeadline` on the
  pieces of `[offset, offset+limit)` with rising deadlines (`i * 50 ms`). Not plain sequential
  mode: libtorrent's streaming notes say it stalls on slow peers.

`TorrentDataSource` (github flavor) mirrors `TelegramDataSource`: URI `bt://<infoHash>/<fileIdx>`,
reads the file from disk through `RandomAccessFile` once `StreamWindow.await` says the bytes are
there. `SmbAwareDataSource` routes the `bt` scheme to `Store.torrentSource()`; on Play that's null
→ "file not found" (never reached: JS drops those sources). Trackers ride along out of band (a
map in `TorrentEngine` keyed by info hash, filled by `TorrentModule.prepare(infoHash, fileIdx,
trackers)` before playback), not in the URI.

**`TorrentEngine`** (github flavor, one `SessionManager` per process):

- Started on first use, stopped 2 minutes after the last torrent closes (so Next episode reuses
  it). Lives as long as the player, including background play under `GlidePlayerService`.
- Add: magnet from the info hash + the addon's `sources` (`tracker:` entries; `dht:` means DHT is
  enough). All files priority 0 except `fileIdx` (if the addon gave none: the largest video file).
- On open, short deadlines first for the file's first pieces **and its last ~2 MB** (MP4 `moov`,
  MKV `Cues` live there and the player reads them before starting).
- Low-RAM settings: `connections_limit` 60, `active_downloads` 1, small `max_queued_disk_bytes`
  and `send_buffer_watermark`; armv7: try POSIX disk I/O instead of mmap (measure on the Mi TV).
- Upload: on while watching (peers need it), capped at 200 KB/s; **no seeding after** the player
  closes: the torrent is removed.
- Storage: `cacheDir/torrents`, capped at min(4 GB, 25% of free space); oldest removed first;
  everything deleted on "Clear cache". No storage permission.
- No metadata after 60 s, or no peers for 60 s → error `p2p_no_peers` → "No one is sharing this
  right now" + "Choose another source" (existing addon error card path).
- Progress for the buffering overlay: peers, download speed, % of the read-ahead window, emitted
  every second while buffering ("Connecting to 14 people · 2.1 MB/s").

**JS changes**

- `services/addons/streams.ts` `buildSources`: keep `infoHash` streams when `P2P_AVAILABLE`
  (`STORE === 'github'` + `TorrentModule` present + the user's switch on), with tag "P2P". Usenet,
  archives, YouTube stay dropped in every build. Play behaviour unchanged (decision 2 there).
- Playing one: `TorrentModule.prepare(...)`, then the player route with `videoPath:
  bt://hash/idx` and the usual `addon` context (history keys stay `addon://…`, so resume
  re-fetches sources: `docs/addons.md` 8.4).
- `NavigationService.isNetworkStream` / player checks treat `bt://` as a stream (no haptics,
  no frame thumbnails), like `tg://`.
- Settings › **P2P (BitTorrent)** section, GitHub build only:
  - "Use P2P sources" (on by default)
  - "Only on Wi-Fi" (on by default; on mobile data the sources show greyed with "Wi-Fi only")
  - "Space used: 1.2 GB · Clear"
- First P2P play shows a one-time sheet: "P2P sources download from other people and share the
  parts you've downloaded while you watch. Others can see your IP address. Only play what you have
  the right to watch." OK / Cancel.
- `LicencesSheet`: GitHub build adds libtorrent4j (MIT), libtorrent (BSD-3), Boost (BSL-1.0),
  OpenSSL (Apache-2.0), libdatachannel (MPL-2.0, with a link to its source); texts bundled in
  `src/github/assets`. Don't use libtorrent's author's name to promote Glide.

**Copyright stance (GitHub build too).** Still no preinstalled addons, no addon list, no
suggestions (`docs/addons.md` decisions 1–4). GitHub's Acceptable Use has no rule against P2P
clients; it bans infringing content. The repo and README never name or link torrent addons or
show copyrighted titles. Screenshots: Blender films via `scripts/mock-addon.js` with a torrent
variant (add it in Session G2: a public-domain film's real info hash, e.g. Sintel's).

---

## 5. Sessions

Each ends with `npx tsc --noEmit`, `npx jest`, and `./gradlew assemblePlayDebug assembleGithubDebug`
when native changed. Commit on `main` per AGENTS.md (no Claude trailer). Device checks batched.

- [x] **T — Telegram wording** (section 2). Can be done any time, ideally before the production
  listing goes live. Owner pastes the listing text. (Done in app and README; whether the owner has
  pasted the listing text into Play Console is unknown.)
- [ ] **G1 — Flavors + Play tips.** Flavors, `Store` class, `store` constant, `API_LEVEL` bump; CI
  task renames; Billing 9.1.0 module + Support screen (Play); license-tester run on the internal
  track. Check: the Play AAB has no `org/libtorrent4j` and no GitHub URLs (`unzip`/`grep` in CI).
- [ ] **G2 — GitHub build + donations.** Signing, CI GitHub APKs, update check, Support screen
  (GitHub), README. `TgWindow` → `StreamWindow` rename (tests green before going further).
- [ ] **G3 — Torrent engine (native).** `TorrentEngine`, `TorrentDataSource`, `TorrentModule`,
  scheme routing, errors, progress events. JVM tests for the piece maths (byte range → pieces,
  `prefixAt` across piece holes, tail-first plan) with a fake engine, like `TgWindow`'s tests.
- [ ] **G4 — Torrent UI (JS).** Sources "P2P", Settings section, first-use sheet, Wi-Fi rule,
  buffering overlay text, licences. Jest for `buildSources` per build.
- [ ] **G5 — Device session** (phone + Mi TV, GitHub build): mock torrent source, a real
  public-domain torrent, seek near the end, MKV and MP4, Next episode, background play, airplane
  mode mid-play (error, not endless buffering), cache cap, TV RAM (`dumpsys meminfo`). Script it;
  read results from logcat `[P2P]` lines.
- [ ] **G6 — Paperwork.** Store descriptions (3.2 monetization line), privacy page (tips, P2P IP
  note on the GitHub build), release notes, Data safety for Billing if asked.

## 6. Owner to-do

- [ ] Paste the Telegram line into the Play listing (Session T).
- [ ] Payments profile + PAN in Play Console; create the three tip products; add license testers.
- [ ] GitHub Sponsors profile (India, bank, W-8BEN). Choose the UPI VPA (check with your bank).
- [ ] Make the GitHub signing key and add the 4 secrets (commands given in Session G2).

## 7. Risks

- **Play account**: the GitHub build is separate, but Google could connect it to the developer.
  Keep the Play build, listing and in-app text free of any pointer to it; keep the repo free of
  piracy pointers. Not legal advice.
- **IP exposure** for P2P users: told plainly once (4.3); no VPN advice in the app.
- **libtorrent4j maintenance**: one maintainer, quiet 9 months; pinned version, librqbit fallback (4.3).
- **Versions**: always the latest stable of every new dependency (owner, 2026-11-25); check Maven
  Central / release notes at the start of each session, not this doc's numbers.
- **TV storage/RAM**: cache cap and connection limits; measured in G5.

## 8. Sources (2026-11-25)

Telegram: core.telegram.org/api/terms, /api/sponsored-messages, TDLib class pages
(`getVideoMessageAdvertisements`, `getChatSponsoredMessages`); classes found in the bundled AAR.
Play: support.google.com/googleplay/android-developer/answer/9858738 (Payments), /9888379
(Device and network abuse), /112622 (service fee), /7161426 (payments profile), /9384608 (India
tax); play.google/developer-distribution-agreement.html §4.5;
developer.android.com/google/play/billing/release-notes and /deprecation-faq.
Donations: docs.github.com/en/sponsors (regions, payouts), liberapay.com/about/global,
developers.google.com/pay/india/api/android/in-app-payments (UPI link params), news of NPCI's
Oct 2025 P2P-collect end (circular itself not read).
Torrent: github.com/aldenml/libtorrent4j, repo1.maven.org/maven2/org/libtorrent4j (jars checked
for API level and alignment), LibreTorrent's `libs.versions.toml`, libtorrent.org/streaming.html,
/upgrade_to_2.0-ref.html, github.com/ikatson/rqbit, github.com/anacrolix/torrent, TorrServer and
TorrentStream-Android repos. GitHub Acceptable Use Policies.

## 9. Sync from device: phone to TV (after 4.0.0)

> **Status 2026-12-22.** The owner asked for it and approved the mockup. Nothing is built. Moved into 4.0.0 as its last
> part the same day; 4.0.0 ships without it if it isn't solid.
> Mockup (build exactly this): https://claude.ai/artifact/6iZ2wPwwbgyR377LHqZgps (private to the owner).

A one-time copy from Glide on the phone to Glide on the TV, over home Wi-Fi, with no account.
Automatic two-way sync is not part of this.

**Flow.** TV: Settings › Sync › Sync from device shows a QR code. The phone's camera scans it and opens
Glide on "Send to TV". The user ticks what to copy and presses Send. The TV shows what was added.

| Copied | Rule on the TV |
|---|---|
| Addons, with their links and order | added after the TV's own; one already there stays as it is |
| Continue watching (addon, network share and Telegram entries) | the entry watched last wins |
| Saved films and shows | added |
| Network shares | address and user name; the password is entered again on the TV |
| Settings (subtitle style, audio language) | replaces the TV's; starts unticked |

- Nothing on the TV is deleted.
- Not copied: video files, progress on files stored on the phone, the Telegram sign-in, music favourites
  (the TV has no music), phone-only settings (haptics, shake, brightness), play records and speeds.
- A Telegram entry only opens if the TV is signed in to an account that has that chat.
- Adult addons: the TV's own "Allow adult addons" switch still decides.

**Build notes**
- Reuse the TV's LAN page and QR code (`smb/PhoneSignIn.kt`, `servePhoneLink()`), but not its plain http for
  the data: addon links can hold keys. The QR carries a random one-time key; the phone encrypts with it
  (AES-GCM). The code ends after one use, 5 minutes, or leaving the screen.
- The TV checks everything it receives (size limit, version number, each entry's shape) before saving, and
  saves all of it or none.
- To settle first: how the camera opens Glide. Idea: a verified https app link on a domain we control, with
  the TV's address and key after `#`, so they never reach a server. Without Glide, that page says to install it.
- Tests: the merge rules, and an encrypted round trip with a wrong key and an expired code.
- Native changes, so raise `API_LEVEL`. An older Glide on either side must get a clear message.
