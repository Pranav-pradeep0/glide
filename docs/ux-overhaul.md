# Ease of use, accessibility and source picking (the addon overhaul)

Written for: the agent sessions that start **2026-12-04**, and the owner. Planned 2026-12-03 from
two research reports (read them for evidence; this file is the plan):

- `reports/Addon streaming apps user research.md` — what Stremio/Nuvio users love, hate, miss.
- `reports/Glide UX and accessibility research.md` — HCI, accessibility, best-in-class apps, and
  every area of Glide marked Has / Partial / Missing (code at `2b6eeba`). **Its plan tables are
  the item list; this file adds the owner's decisions, the exact rules, and the order.**
- Notes behind them: `research_notes/Addon streaming apps user research/`,
  `research_notes/Glide UX and accessibility research/`, `research_notes/addon-product-research-2026-12-03.md`.

Addons are not released yet (`docs/addons.md` §13; planned for 4.0.0). Phase 1 below lands
before that release.

**How to read this file.** Rules that hold now: §1 (with its notes), §2, the lists rule in §9
(2026-12-08, as amended 2026-12-09), the §12 rule, the TV focus and wording rules in §12.8, and §12.10.
§9 is a dated log. Current work: `docs/status.md`. Link checking and Recommended are defined by
`reports/link-check-plan-2026-12-19.md`, then `reports/plan-2026-12-17.md`.

---

## 1. Decisions (owner, 2026-12-03) — reopen only with the owner

1. **No new look for its own sake.** The goal is to remove every moment where the viewer has to
   guess: where addons are, which source to pick, why something won't play, what is playing,
   whether progress was saved.
2. **Redesign guardrails** (Plex 2025 lesson). Remove nothing (every setting, gesture and button
   keeps working, or gets a signposted new home). Reset nothing (no lost preferences, no
   re-run onboarding after an update). The user's own media stays one press away (Home stays the
   user's folders). Never ship a screen the remote can't reach. Change one area per release.
3. **Sources list: a "Recommended" section on top, not tabs.** Tabs cost remote presses and hide
   the other list. Details in §3.
4. **Quality levels are the groups; everything else is a badge.** Blu-ray, Remux, WEB, IMAX,
   10-bit, HDR, DV, Atmos are badges on a card, never separate groups.
5. **Ranking is a fixed order of checks, not a hidden points score**, so the "why this one" line
   is always true. Details in §4.
6. **"Last used" is a bonus earned by a real success**, lost on one failure (since 2026-12-07
   failures aren't stored, see §5). Details in §5.
7. **Fallback is automatic before and at the start of playback; mid-film it asks.** Details in §6.
8. **Keep the first version small.** (The 10-second speed check now only logs.) Ranking + play record + fallback + the 10-second speed check
   + the "keeps buffering" prompt. **Deferred** until device testing shows slow links are common:
   speed-probing 2–3 links in parallel before play, and remembering each server's speed.
9. **Subtitle auto-sync on addon plays**: first align to the video's own embedded subtitle track
   when there is one (cheap, no audio); otherwise read the first minutes of streamed audio and
   reuse the existing aligner. Details in §7.
10. **Discover is visible from day one** with an empty state and an **Add addon** button, plus a
    Settings switch to hide the tab. This changes phones on purpose.
11. **Everything stays on the device.** No server, no account. The play record, speeds and
    preferences are local.
12. **Torrents (GitHub build only)**: same ranking; slow-torrent handling in §8. The Play build
    never gets torrent code and never mentions the GitHub build (`docs/after-addons.md` §1).

---

## 2. Rules every session follows

- AGENTS.md: every UI change works with a TV remote (D-pad reachable, visible focus; use
  `src/components/ui` primitives). Touch-only things hidden on TV with `IS_TV`. Never use
  screen size to tell a TV from a phone. Phones behave as before **except** where §1 or a session says so.
- Fix root causes, no workarounds. Verification by script, not by eye (logcat lines,
  `uiautomator dump`, jest). Don't open Glide or play video on the owner's TV over adb unless the
  owner asks in that session.
- Each session ends with the checks in AGENTS.md. Commit per session on `main`, AGENTS.md format, **no Claude trailer**, stage files
  explicitly (never `git add -A`; the owner keeps local edits like the `package.json` version).
- User-facing text: plain words, no jargon ("decoder", "manifest", "bitrate" never appear).
  British spelling is already used in places; pick one per string and keep it consistent
  ("Colour enhancement" vs "Color enhancement" today — fix to one).
- New rules from research: contrast ≥4.5:1 for text, ≥3:1 for icons/focus ring/seek track;
  pressables ≥48×48dp; every drag has a tap or D-pad alternative; waits under 1 s show nothing,
  waits that can pass 10 s show progress and Cancel.

---

## 3. The sources list (title page Play, `SourceSheet`, TV side panel)

> **Replaced** by `reports/link-check-plan-2026-12-19.md`, then `reports/plan-2026-12-17.md`. The list is now: Last played, Recommended (one row per quality), a filter chip row, one list. Kept for its reasons.

- **Recommended** (top): at most **3 cards, one per quality level** the device plays well (e.g.
  best 4K, best 1080p, best 720p), each the top-ranked source of that level (§4). Ordered by the
  user's preset (§4.4): the preset's level first. The **first card is what Play plays** and has
  focus on open, so one press plays it.
- Each Recommended card shows one **"why" line** built from the check that decided it, e.g.
  "Same as last episode · English · 8 GB" or "Best 1080p that fits your connection".
- **All sources** (below): today's list grouped by addon, plus **quality filter chips** (4K /
  1080p / 720p / SD) next to the existing per-addon chips. Sources excluded by §4.1 appear here,
  greyed, with the reason ("Not ready yet", "Too heavy for this device").
- **Skip the Recommended section when there are only 1–2 playable sources**; show the plain list
  (one source already plays at once).
- While addons answer: "3 of 5 addons answered"; after 10 s add **Cancel** (keeps what arrived).
- Title-page dead ends get buttons: "Couldn't load this title" → **Retry**; "No addon offers
  sources for this" → **Manage addons** (the sheet already has it).

## 4. Ranking (pure code, `src/services/addons/`, jest-tested)

> **Ranking order and fit replaced** by `reports/link-check-plan-2026-12-19.md`, then `reports/plan-2026-12-17.md`. §4.3 (parsing) still holds.

### 4.1 Step 1 — never auto-pick (still listed under All sources)

- **Device can't play it well**: resolution/codec beyond the device (query once natively: max
  hardware-decoded size per HEVC/AV1/H.264, Dolby Vision support/profiles, HDR support of the
  display). Phones may use dav1d for AV1 ≤1080p; never auto-pick software AV1 at 4K.
- **Not ready**: debrid files not yet cached. Read the common markers in name/description
  (e.g. `⚡`, `RD+`, `[RD+]`, `Cached`, `Instant` = ready; `⬇️`, `Download`, `Uncached` = not
  ready). No marker = unknown = allowed. Placeholder clips are already caught at play time.
- **Excluded by the user's rules** (§4.4), **CAM/TS/telesync** unless nothing else is left, 3D.

### 4.2 Step 2 — sort the rest within each quality level; each check only breaks ties

1. **Worked here before**: matches a source with a recorded success for this title (§5) — same
   addon + `bingeGroup`, else same addon + release group + quality.
2. **Language**: audio language matches the user's language (`ENG`/`English`/flag emoji, `Multi`,
   `Dual audio` count as a match).
3. **Source type**: Remux > Blu-ray > WEB-DL > WEBRip > HDTV > unknown.
4. **Size makes sense**: bitrate = size ÷ runtime (meta runtime, else episode runtime). Must be
   under the user's size cap and at most **100% of the usual connection speed** (`HEADROOM = 1`
   in `rank.ts`; the middle of the last plays' speeds, saved locally; none measured: 25 Mbps, 8 on mobile data). Among those,
   prefer the larger (better quality) one.
5. **HDR fit**: HDR/DV first if the display supports it, else SDR first.
6. **The addon's own order**, then the user's addon order (addons like Torrentio/AIOStreams
   already sort; respect it).

Missing or unreadable labels = **neutral**, never a penalty.

### 4.3 Parsing (extend `describe()` in `streams.ts`)

Add tags: `Remux`, `Blu-ray` (bluray/bdrip/brrip), `WEB-DL`, `WEBRip`, `HDTV`, `CAM` (cam/ts/
telesync/hdcam), `IMAX`, `10-bit`, `3D`, `HDR10+`; audio language; ready/not-ready marker;
release group (text after the last `-` before the extension in `filename`). Fixtures from real
Torrentio, Comet, MediaFusion and AIOStreams labels; one jest table test per tag.

### 4.4 Presets (Settings › Addons › "Picking a source")

> **Not built.** Only Data saver and Recommended language exist (Settings › Addons).

- **Best quality** (default) — highest level the device and connection handle.
- **Balanced** — up to 1080p, up to ~10 GB per film.
- **Data saver** — up to 720p.
- **Custom** (one level down): max quality, max size, preferred audio language, second audio
  language, hide Dolby Vision, hide HEVC, hide CAM (on).

## 5. The play record (local, small)

> **Changed 2026-12-07:** failures are not stored; a failed link is only skipped for 2 minutes. The rules below are corrected to match.

Per play, store with the history entry: addon id, `bingeGroup`, release group, quality, and the
outcome:

- **Worked**: played 1 minute from where it started.
- **Failed**: it did not start, or the user switched source within 2 minutes. Not stored.

Rules: the "worked before" bonus (§4.2 check 1) needs a **Worked** record (kept 30 days). A
**Failed** link is skipped for 2 minutes, then tested again before it can be picked. If the last source is gone
from the list, use the closest match (same addon + release group + quality), else rank normally.

## 6. Fallback and slow links

> **Partly replaced:** see the §9 log and `reports/link-check-plan-2026-12-19.md`, then `reports/plan-2026-12-17.md`. The error-card wording still holds.

- **Before / at start** (automatic): if a source errors, isn't ready, sends under 512 KB in its first
  **15 s** before the first frame (`GlidePlayerView.kt`; speed is only logged, it never switches), play
  the next ranked source, **keeping the position**. Show "That source didn't work (not ready yet).
  Trying the next one, 2 of 6" with **Cancel**. After 3 tries, stop and open the source list.
  Reuse the live-channel mechanism: `playerParams(..., fallback)` and `fallbackParams` in
  `play.ts`, the `fallingBack` path in `VideoPlayerScreen.tsx` (~L1165) — extend it to films and
  episodes with the ranked list, more than one hop, and the status line.
- **Mid-film** (never switches by itself — it can change audio/subtitles): after **2 buffering
  stalls within 5 minutes, or one over 10 s**, show a small non-blocking prompt "Keeps buffering.
  Switch to a faster source?" — one press switches and keeps the place; also offer a smaller copy
  of the same release when one exists.
- Speed comes from the player's own bandwidth reading (no extra work).
- **Player error card on addon plays**: "Choose another source" is the main button; Retry only
  where retrying can help; the error code moves behind **Details**; replace "decoder" wording
  with "This device can't play this video's format (4K HEVC). Choose another source."; make
  "Couldn't load" say why.
- Deferred (§1.8): parallel speed probes of the top 2–3 links (first few MB, ~1–2 s, sequential
  for hosts that allow one connection) and per-server speed memory.

## 7. Subtitle auto-sync on addon plays

**Built** (`41455b6`, `7e1772a`): auto-sync works on streams, addon plays and network shares too
(`docs/addons.md` §8.5; `SubtitleSyncModule.kt`, `useSubtitleAutoSync.ts`). The plan it came from:

1. **Embedded track first**: when the stream has an embedded text subtitle track, align the
   external (addon/online) subtitle to it by cue timing. No audio needed. Nuvio TV does this.
2. **Else streamed audio**: decode the first minutes of audio from the network stream (the
   player is already fetching it) and run the existing aligner. Cap data and time; show the
   same progress UI as local files. Nuvio Mobile added this on 2026-11-28.
3. Manual sync and "pick a line" stay as they are.

## 8. Slow torrents (GitHub build; with `docs/after-addons.md` §4.3)

- Rank by seeders within each quality level (Torrentio shows 👤 N); skip very low seeders. Seeder
  counts are stale — a first guess only.
- **One torrent at a time** first (weak boxes can't run several). Later, only on phones with
  enough RAM, start the top 2 and keep the faster after ~15 s, deleting the other.
- Download the start and end of the file first (§4.3's tail-first plan), not random pieces.
- Status in plain words: "Finding sharers… 14 found, 3.1 MB/s, need 2.5 MB/s". Below the needed
  speed after ~20 s → next torrent (same fallback status as §6).
- In that build, recommend debrid: a cached copy plays at full speed.

---

## 9. Sessions

> **History.** A dated log, except the lists rule under "Decided 2026-12-08"; "Next", "waiting" and "not yet" lines in it are old. Current work: `docs/status.md`.

**Link check rebuilt natively (2026-12-19, plan parts 3, 4 and D; reports/link-check-plan-2026-12-19.md).**
Native `LinkChecker.kt` (Media3 MetadataRetriever on the player's own path, decoder check on the exact
tracks) replaced the JS 64 KB test; checks go row by row and stop at a working link; the source list
never re-sorts; the device check is Media3's (the TV reads hdr=false, matching the owner). Owner on
the TV: faster, focus stays put, Up lands on "All". Open: title page still blocks 0.3-0.4 s per result
batch, player blocks up to 5 s after a start (profile next).

> **Replaced.** This 2026-12-04 plan and the 2026-12-07 plan under it are old. Current work: `docs/status.md`.

**Where we are and what's next (owner, 2026-12-04, end of the second TV session):**
- Done: Phase 0's work (numbers in `docs/tv-low-memory.md` §7), Session 1's engine, Session 2
  (fallback and errors) incl. its TV check below, and the 720p → 1080p cap (`deviceProblem()`).
- **Design first.** Everything that touches the UI is designed as mockups (Claude Design, at the
  TV's real size 960×540 dp with focus states, plus phone) and approved by the owner **before** any
  code. Reason: the TV review undid built work twice (Discover search moved three times, the
  switch notices redone twice). Mockups can't show lag or timing: those are judged on the TV after.
- **Design board approved (2026-12-04): §12.8.** Next: build it, in §12.8's order, one part per
  session, each checked on the TV and a phone against the board before the next part.
- **Part 1 built (2026-12-04, `27593eb`, `946a7ae`), checked on the TV; phone check and frame
  numbers still open.**
- **Part 2 (Sources) built (2026-12-04), reworked three times after the owner's checks** (see
  §12.8 part 2's notes; last commit `2cdad06`, bench APK on the owner's phone, TV not yet). **The
  board is the truth**: layouts and words come from it (page 5's list; frames win), never invented.
  **Owner's phone check 2026-12-04, fixed 2026-12-05** (see part 2's fourth note): fallback stays at
  the failed quality; Data saver shows where it applies (board-approved); later addons' sources
  rank fairly. Next: owner's phone check of these, the TV check, part 1's phone check, frame
  numbers, speed check; part 3 only after the owner signs off part 2.
- **Alongside, every session:** (a) check each build on a **phone** too, not only the TV (same
  app); (b) Home/Discover frame numbers on the TV after each build (target janky ≤ 5%, 90th ≤ 16 ms;
  now 14–22%, Session 0.3's work isn't enough); (c) finish the speed check: serve the "Keeps
  buffering" film from the PC, log `downloadBps` in a bench build, confirm the new reading, then
  reach the corner prompt.
- Design touches (later): Sessions 6b, 7, 8, 10, small parts of 9; Session 1's audio-language setting.

**Plan from 2026-12-07 (owner agreed), in this order:**
1. **Recommended redesign** (reworks part 2's picking): (a) research: how Stremio, Netflix, YouTube
   and others pick a copy and handle slow or expiring links, plus real numbers from
   `reports/trace/trace-2026-12-07-auto*.log` (how fast links go stale, tested vs real speed, start
   times); a short findings note. (b) Proposal: the picking rules (works, starts fast, plays
   smoothly at the connection's usual speed, suits the screen, played well before; data cost only
   with Data saver, see the decision in §12.8 part 2's notes) and mockups of any screen change;
   no code until approved. (c) Build: learn each connection's usual speed from real plays and drop
   the 1 MB speed test; re-check a link just before playing if its test is old; a copy that stalls
   mid-film is slow for the session; "smoother source" only when the speed is really low. With it:
   finish paused link tests after a video closes (720p/SD stuck on "loading"), keep seeks made
   during a reload ("seek ... DROPPED: length unknown"), open PixelDrain MKVs without fetching the
   start twice. (d) Driven test on the phone over adb, as on 2026-12-07.
2. Board parts 3, 5, 6, 7, 8, 9 in order (part 4 is built), each checked on the TV and a phone.
3. Short sessions between: the cleanup review (`reports/cleanup-review-2026-12-07.md`), the
   "child already has a parent" crash, and confirming the range guard in a log once Flix-Streams
   is back. Then release 4.0.0.

**Design topics raised 2026-12-07 (owner), to decide in a design session first:**
- Lists and selection across the app: the board's underlined text tabs and flat ✓ rows don't
  satisfy the owner. Covers source quality tabs, the player's subtitle/audio panels (part 9), and
  Settings' preferred-language lists (not on the board yet). Explore several directions as mockups
  side by side (phone and TV, real content) before choosing one rule for every list.
- Discover's poster rows (part 6): the owner suggested title + year inside the poster (fade, maybe
  a stroke). Claude's counter: posters without text, a featured title on a wide picture with the
  addon's title `logo` (already parsed), Continue watching as wide cards with logo + progress.
  Not decided.
- **Decided 2026-12-08 (owner):** Discover keeps clean posters with no text (as on board page 3).
  Lists and selection: board page "7 Lists and selection", row "Proposal from the research"
  (approved): every short set of tabs or filters is the pill bar (solid grey strip `#2A2A2E`,
  chosen = white pill, black words; same height and size on phone and TV: 40 px, 15 px words);
  over five options or large text, the same colours as a scrolling chip row. Quality filter with
  counts, a quality with no sources not shown. Lists (subtitles, audio, languages): language first,
  details on the grey line, Off first; chosen row = tick + bold + faint grey fill. TV: white only
  where the remote is; the bar chooses as the remote moves along it, then the chosen pill is grey
  `#4A4A50` with bold words; panels open on the ticked row. Sheets and panels use the app's own
  greys (player side panel `playerColors.card`, player sheet `cardElevated`, sources `#1C1C1F`).
  The app's `Segmented` track (`fill`, 8% white) nearly vanishes on black: use the solid grey.
  Research: `reports/Tabs and selection patterns.md`.

**Step 1 (a) findings, 2026-12-08 (third pass, cross-checked).** Three independent checks, each
scripted: a blind read of the whole phone log (`trace-2026-12-07-auto2.log`, 34 opens, 7 titles),
an attempt to disprove every claim of the second pass, and a read of the picking code; plus a
live 25-minute test of HdHub's links (2 titles, 35 links, re-tested at 0-25 min, scripts in the
session scratchpad). Corpus = `research_notes/corpus/` (PC + ffmpeg, so its start times run high:
extra request, 2 s of decode, 3 plays at once). Second-pass claims that were wrong are marked.

*Outside (sources in the second pass):* every addon and app sorts by quality first, then
cached/size; none tests speed up front. Players learn speed from real downloads (media3 median,
Plex per server); Kodi add-ons fetch the link at Play and walk down the list. PixelDrain refuses
with 403 + a reason code (concurrency, per-address limits, captcha); R2 links are valid exactly
until their signed expiry (up to 7 days).

*Links*
1. **An R2 link's own stamp says exactly when it dies** (`X-Amz-Date` + `X-Amz-Expires`):
   206 up to 5 s before, 403 `ExpiredRequest` from 5 s after (tested at the second); 25 min of
   re-tests never changed a link's answer. **Wrong before:** "links go stale ~6 min after a
   check". Only R2 carries a stamp; Google, PixelDrain and PenguPlay links don't.
2. **HdHub hands out expired R2 links** (Dune's were 2.7 h past expiry), from its own server's
   store: asking with the phone cache skipped returned the same 35/35 links at 5 min; at 25 min
   Dune's answer was replaced (new R2 links, ~4.8 h left, all play).
3. **The phone also keeps HdHub's and Flix-Streams Free's answers** (React Native's 10 MB web
   cache; HdHub sends `max-age=14400`, 4 h): repeat answers 19-70 ms vs 355-1 118 ms fresh.
   **Wrong before:** "the other addons send no cache time" (Flix-Streams Free is cached too).
4. **The 21:11 refusals:** the two R2 ones were most likely expiry (unprovable: the log cuts the
   link and doesn't keep the refusal's text); the PixelDrain one was not (same file plays today,
   and it recovered by 21:26). **Wrong before:** "PixelDrain was slow because of its daily
   cap" (0.87 GB read; the slow plays were below even the capped speed).
5. **Google links depend on the title:** HdHub's failed every time last night and today, but in
   the corpus 12 HdHub and 44 of 47 Flix-Streams Google links played.
6. Dead for good last night: HubCloud gateways (47/47 and 27/27 checks); Flix-Streams Free's
   own links answered 502 almost all evening (52 times; one played at 21:29). **Wrong before:**
   it was Flix-Streams *Free*, not Flix-Streams.

*Speed*
7. **The 1 MB test barely predicts real speed** (corpus, 61 files: agreement 0.19 of 1; 46 are
   PixelDrain; the real read came ~6.6 min after the test). Its "fits at 70%" rule is wrong on 14,
   "everything fits" on 15, "fits at 100%" on 11. **Wrong before:** 70% is the worst margin tested.
8. **A server's speed changes within minutes:** the same PixelDrain link read 107 Mbps, then
   1.9 Mbps after a reopen; starts of 4, 15 and 21 s within 25 s. A play's saved speed (55, 3.6,
   39.8, 2.2 Mbps on one mobile line) is server + line + opening requests; short reads reached
   119 Mbps, far above what servers delivered. Neither bursts nor one session's server speed
   is a safe basis on its own.

*Start*
9. **The link check doesn't predict the start:** real starts were 2-16× the check on the phone,
   and the same link's start swings 4→21 s. Test-start is only good as a pass/fail.

*Picking and playing (log + code)*
10. **Play and Recommended disagree:** Play plays `ranked[0]` (`bestSource`), often an untested
    copy, while Recommended shows only tested ones (`TitleScreen`, `play.ts`). The Play pick
    changed 3 times in 7 s on Dune's open and 6 times after the 21:11 re-ask.
11. **A failure is forgotten at once** (`forgetLinks` on a failed start; owner decision 2026-12-07
    "failures are not kept, free servers come back"): within 0.1-3 s of three 403s, Play re-picked
    the same three links; it re-picked a PixelDrain copy that had just failed as slow; a 5xx twice
    reads as "unknown", so Flix-Streams Free stayed tappable and was used as a fallback 4 times.
    **Wrong before:** "Play played a dead Google link and Flix-Streams Free": those were taps on
    the list (a row marked dead, rows marked unknown).
12. **Resume and Up next skip the checks and the ranking** (`autoPick`: last time's link, then
    group, then addon + quality, no test): the 21:41 resume picked a link checked DEAD 11 min
    earlier, its backup a host dead in 47/47 checks; it matched addon + quality, not the link
    actually played. Their backups are ranked with nothing tested and without the runtime.
13. **Fallback costs:** a 5.1 s pause before every next try; then three 403s in a row ended in
    the list, and something played 77 s after the tap. (The ~4 s of retries per 4xx was fixed
    after this test.)
14. **Refusal mid-film** (an expiring link, PixelDrain's limits) shows the error card: the
    "ask the addon again for the same file" path runs only before the picture starts.
15. **Speed bookkeeping:** the line speed is `max(usual, every 1 MB test)`, so one fast test
    lifts every untested copy (73.6 Mbps used right after a 2.2 Mbps play); a play's speed is
    saved under the network it ended on; "worked" fired 14-18 s after a resume open.
16. **Paused tests:** 60 checks paused by playback, 42 later re-checked, 18 never (**wrong
    before:** "never resume"); "still testing" in 98 of 142 list snapshots.
17. Also seen: a resume read an MKV from 0 linearly (197 MB, no seek, no watchdog); each title
    asked twice within 2-1 000 ms; `fresh()` passes no meta, so the re-ask finds nothing for
    addons reached through a Kitsu/TMDB bridge; a retried check can run during a video's start
    (abort listener added after abort). Already fixed after this test, to confirm next time:
    reopens counted as stalls, episodes' Play picking nothing, the 4xx retries.

**Step 1 (b) proposal, revised (waiting for the owner).** No screen change, so no mockups.
1. **Drop expired links by their stamp**, with no request (R2/S3 stamps; device clock checked
   against the addon answer's `Date`). If an addon's links are all expired, ask it again once
   after a minute.
2. **Fresh answers:** addon source requests send `Cache-Control: no-cache` (header, not fetch's
   `cache` option, which edits the address).
3. **A failure is skipped for 2 minutes, then tested again before it can be picked** (owner,
   2026-12-08; refines "failures are not kept"): a link that failed to play, or answered
   403/429/5xx twice in its check, ranks last for 2 min; after that it is checked again (one
   request, only while that title is open) and returns if it passes. Why 2 min: the instant
   re-pick (0.1-3 s) was the harm; replays 90 s apart gave the same result on 13/13 titles;
   PixelDrain's block lasted 15 s-15 min. The next driven test logs when failed servers recover.
4. **One pick:** Play plays Recommended's first row (tested), not `ranked[0]`; it changes only
   if a higher quality that fits appears or it fails. Resume and Up next use the same checks:
   last time's exact link first if not expired/failed, else the ranked list.
5. **Speed:** the usual speed per network kind = the **median** (not mean, not bursts) of the
   last 5 real plays' speeds; a copy fits if it needs ≤ that speed (100%: the best margin
   tested). A server that failed or stalled this session ranks below others; its speed is not
   used to promote it. The 1 MB test goes (no better than assuming everything fits).
6. **Start time** stays a pass/fail (started within 10 s in the check), no tie-break.
7. **Refusal reasons:** native passes the HTTP status and the body's start to JS and the log;
   PixelDrain's limit codes = that host's links skipped for 2 min (rule 3), no re-ask; others = ask again for the
   same file, **also mid-film** (keep the position), then the next copy.
8. **Faster fallback:** no 5.1 s pause before the next try when the failure was a refusal.
9. Smaller: save a play's speed under the network it played on; "worked" = 1 minute of
   playing, not of position; `fresh()` passes the meta; checks don't run during a video's start;
   the 18 never-resumed tests; one ask per title. Then the driven test on the phone.

**Step 1 (c) built, 2026-12-08** (jest 228 addon cases; `PlayerErrorPolicyTest`; not yet on a device):
1. Expiry: `expiresAt()`/`dead()` in `rank.ts` read `X-Amz-Date`+`X-Amz-Expires` and Google's
   `expire=`; an expired link ranks last, is never recommended, picked by resume/Up next, or
   tested. **Not built:** re-asking an addon whose links are all expired after a minute (HdHub's own
   store kept the same links at 5 min and changed them by 25: a re-ask at 1 min wouldn't help).
2. Addon source requests send `Cache-Control: no-cache` (`getJson` `fresh`).
3. `markFailed()` (`linkCheck.ts`): a failed play, and a check refused twice (403/429/5xx), read
   dead for `FAIL_MS` (2 min), then are dropped so the list tests them again. PixelDrain's limit
   codes (check: the 403's text; player: native `source_host_limited@host`) make every link on
   that host wait 2 min, untested.
4. One pick: `picks()` in `play.ts` feeds both the list and Play (`bestSource`): last time's link
   while it can play, else Recommended's first row; `holdPicks()` keeps a shown row until it fails
   (a better quality still comes first). The held map lives in `useSources` (shared by the title
   page and its list, cleared with each new ask). Resume and Up next (`AddonService.pick` →
   `autoPick`) skip dead links.
5. Speed: the 1 MB test (`measureSpeed`, `measureLinks`, `linksToMeasure`, `bps`) is gone; the
   usual speed is the median of the last 5 plays (`usualSpeed`); a copy fits at 100% of it
   (`HEADROOM` 1). No start-time tie-break (only "started within 10 s").
6. Player: a refusal asks the addon again for the same file mid-film too (the next player opens at
   the place); after a refusal the next source plays at once (no 5 s countdown); native logs the
   status, host and the refusal's text.
7. Smaller: speed saved only if the play stayed on the network it opened on; "worked" = a minute of
   position and of time; `fresh()` passes the title's details (IMDb bridge); a check retried while
   a video starts stays paused; one ask per title (the meta by reference); backups ranked with the
   film's real length.
**Left for later:** seeks dropped during a reload, a PixelDrain MKV reading its start twice (both
native), the "smoother source" card's 20 s rule, the 18 checks never re-run (not reproduced:
the log ended during a play). Next: step 1 (d), the driven test on the phone.

**Step 1 (d) driven test, 2026-12-08** (owner's phone, bench build, Wi-Fi, Dune: Part Two and From
S1 E1). Held: Dune's resume started in 3.4 s and counted as worked after a minute; each addon asked
once per title; R2 links showed their expiry; Recommended held its 1080p row (HdHub 3.67 GB) when an
equal PenguPlay copy tested; Flix-Streams Free (502 twice) was refused and re-tested 2 min later, on
time; PixelDrain's `max_concurrent_downloads` 403 (the reinstalled app's old connections) skipped the
host for 2 min and hopped at once, no countdown, to the same file on PenguPlay; the episode page's
Play picked its last-played copy. Fixed during the test:
- The log's Recommended line showed the unheld picks (it read as a flip; the screen had held).
- An app switch left the connection on "none": Android blocks a backgrounded app's network and
  says only `onBlockedStatusChanged` when it lets it back. Now heard; back to Wi-Fi on return.
- Backups ranked before the player knew the length used a 120 min guess (needs 10.4 instead of
  7.5 Mbps): the player's addon context now carries the title's runtime.
Seen, not changed: a last-played copy that outgrew the connection (From's 4K, needs 25 Mbps, usual
19.7) is still Play's pick and the resume (rule: last time's link while it plays); the smoother-source
card covers it. Not reached: a failed server coming back (reinstalls reset the 2 min skip).
Second pass, same day: a never-played film (Love Actually) has Play = Recommended's first row.
Fixed: a 33 GB Remux (needs 33 Mbps, usual 19.7) tested first and held the 1080p row over a 10 GB
copy that fits, and Play went 25 GB 4K → 33 GB → 10 GB in 3 s. Now a too-heavy copy waits while a
copy that fits at its quality is untried, a held pick gives way to one that fits, and rows whose
pick is too heavy sort after those that fit (`fitOf`). Data saver acts on mobile data only: there
the rows went to the smallest good copies (1080p 2.86 GB, not 10.28) at 3 checks at a time; Play
moved SD → 720p → 1080p over 23 s as each quality's test passed (rule 4 allows a higher quality
that fits). Ten PenguPlay links refused on From passed their re-test ~3 min later: the 2 min skip
lets a recovered server back. Code-read and tests only: an expired last-played link is never
played (test added); refusal mid-film hops at once (the check has no "started" condition);
backups' real length after an early failure (not reproduced live).

**Owner decisions, 2026-12-08 (after the test):**
- **Data saver works the same on Wi-Fi and mobile data, and starts off.** Built: `saveData` is the
  setting alone; it is stored as `saveData`, so the old `dataSaver` (on by default, mobile only)
  is dropped and everyone starts off. Caption and notice: "Choose the smallest file at each
  quality." (the "On mobile data," prefix dropped); the "In use now / Not in use on Wi-Fi" status
  line is gone. With it on, only Recommended and Play change (smallest good copy at each quality)
  and the full list keeps its addon groups and order. Every link is tested with it on too: testing
  only 3 (one per quality) left Love Actually's 1080p on a 10 GB copy when the one small copy tried
  took 7.6 s; 80 tests read ~5 MB. Flipping it re-picks (nothing held), and while it is on a smaller
  copy that starts in time replaces the one shown. On the phone over Wi-Fi: 1080p 10.28 GB off,
  2.86 GB on.
- **To design (board first, then build):** the heading "Recommended for this device" becomes
  **"Recommended"**. Recommended keeps fixed rows for the device's qualities (phone: 1080p, 720p,
  SD; 4K TV: 4K, 1080p, 720p), each waiting while its tests run; a quality with nothing working
  says **"No working source found"**. Play plays the first row that works and fits.
  Mocked up on the board, Sources page, row "Recommended v2" (phone while testing, phone with 1080p
  missing, 4K TV with 4K missing and focus on 1080p); waiting for approval before it is built.
- **Owner, 2026-12-08, to add to the mock-up:** hide Recommended while addons are still loading
  (rows waiting during "addons loading" read as unclear: what is loading?). Show it once the
  addons have answered, with its rows waiting only for link tests. Mock up the loading state
  (phone and TV) next to the v2 row before building.

**Recommended v2 built, 2026-12-08** (commits e306118, 75249a5; board row "Recommended v2" approved).
Heading "Recommended"; fixed rows per device (`ctx.rows`: phone/HD TV 1080p, 720p, SD; 4K TV 4K,
1080p, 720p); a row waits (grey bars) while addons answer or a copy at its quality is untried, else
"No working source found" (not focusable). **The owner changed their mind after testing: rows show from
the start, while addons load** (the board's loading frames were updated to match). Play = last played
while usable, else first row that works and fits, else first that works, else a tested copy outside
the rows, else top-ranked. Tested on the phone (The Holiday, Love Actually). TV not tested yet: only
with the owner there.

**Runtime sweep, 2026-12-08** (owner: "no room for errors"; three reviewers, every finding checked).
Fixed: HLS/DASH links without .m3u8/.mpd opened as files (test's `stream` → `Source.kind` →
`AddonPlayContext.kind` → native `source.stream`; native opens an untested addon link as HLS once on
UnrecognizedInputFormat); player sent Android's default User-Agent, test sent `Glide/<ver> (Android)`
(native now sends the same for addon links); an HLS first piece that is an error page passed; DV
profile 5 (no HDR10 base) tagged HDR, now `dvOnly` → DV tag; a 200 with no length and a non-text type
was read whole for 15 s; home-network servers ignoring Range marked "can't skip" though the player
allows them; refused-then-fresh-link loop (asked again per file, 10 min); backups known dead or on
a limited host used a try; "faster source" saw only the first addon's backups; a hop in the credits
saved the end (next player started at 0); a link failing after a minute counted as not worked; a live
channel's error read as the end; Next dead after a failed next-episode lookup; Play ignored tested
copies outside the rows; last played used though it can't skip / isn't ready; a held pick in another
language kept; TV focus asked twice (Recommended and addon group), now by section, frozen.
**Open, not fixed (owner to decide):** 10-bit decode support unknown (VideoCaps checks height only;
H.264 Hi10P is rarely hardware-decoded); HLS tested on its sharpest variant only; expiry formats other
than X-Amz/`expire=` and single-use links caught only when the player fails; ~30 tests on one slow
server keep rows waiting a minute+; ResumeFinder with a failed meta lookup saves under the series id;
Up next and a hop can both call replace (low); every test result re-ranks (TV perf).
**Gaps filled, 2026-12-08 (owner):** 10-bit check (VideoCaps `hevc10`/`avc10` from decoder profile
lists; a 10-bit or HDR copy above them is ruled out as "1080p HEVC 10-bit not supported": new dim
words following the existing pattern, not yet on the board's list); tests go row-first (each empty
row's best untried copy in turn, then the rest) and the waiting queue is re-ordered on every call,
so new results re-prioritise (The Holiday: rows filled 2-9 s after addons answered); Last played
shows in its quality's row when nothing else works there (owner agreed).
**Was asked:** the only working copy at a quality is Last played → its row says "No working
source found" (rule since 2026-12-06: last played never repeated in Recommended). Recommendation:
show it in its row too.
**Answered and built:** yes (209d121).
**Owner's phone check, later 2026-12-08: Recommended "refreshed" on back from the player.** Fixed:
- The played copy moved to Last played and left its row testing; now held picks may include last
  played, so its row keeps it until the page is opened again (08badfc).
- Results older than KEEP_MS (10 min) were deleted, so after a real watch every row went back to
  testing; now they stay, marked `stale`, while re-tested (dropped after 1 h); closing a series'
  list (`openSheet`/`closeSheet` changed `round`) asked every addon again; now only the player or
  Resume (sheet without `page`) starts a new round (8bf2f1f).
- A page left open never re-tested; now once a minute, while focused, stale results are re-queued
  (69e001f). Not yet seen on the phone: the owner should leave a film page open ~11 min.
Rule kept: a row's copy stays while it works (no jumping); a better copy found later shows on the
next visit. Next: owner's phone check of these three, approve the words "1080p HEVC 10-bit not
supported" (not on the board's list), the TV test of Recommended v2 (only with the owner there),
then step 2 of the plan above (board parts 3, 5-9; the two design topics first).

**Owner's phone checks, 2026-12-08 (evening), test build 3.2.992:**
- Back from the player: passed (rows kept, played copy in its row).
- Film page left open: passed (after ~10 min old results re-tested on their own, rows stayed).
  First try failed only because the phone slept (screen timeout 10 min).
- Reopening an episode's source list: **failed**, then fixed (9974b3b): `useSources` keeps each
  video's answers 10 min (`kept` in `SourceSheet.tsx`); reopening asks no addon (each ask hands out
  new, untested links). Retested on the phone: no ask, rows at once. An answer with a failed addon
  isn't kept.
- Cut copies (65d94f6): The Holiday's 1080p HdHub copy was a Hindi-only TV edit, 95:47 of 136 min.
  The link test now reads a file's length (MKV Segment Info, MP4 `mvhd`); a film copy under 80%
  (`CUT_SHARE`) of the page's runtime ranks after every whole one (films only; HLS length not
  read). A cut copy still fills its row when it is the only working one at that quality.
- 10-bit dim words (d1d4a13), owner's choice: "10-bit not supported by this device" (on the
  board's word list).
- Addon groups dropped (owner, 2026-12-08): grouping by addon splits the ranking (the best three
  could sit first in three groups). **Approved instead** (board page 7, last row): one list, best
  first, the addon at the start of each grey line. Only the quality bar stays as a filter row; a
  second chip row of addons looked too heavy. The addon choice is a small grey button in the
  header ("All addons ▾"); it opens a short list "Addons" (All addons first, counts, ✓ on the
  chosen one; an addon not answering: "Not responding", Retry). Chosen: the button shows its name
  in white bold and the quality counts become that addon's. Resets per title. TV: Up from the
  quality bar reaches it, OK opens the list on the ticked row. New words: "All addons".
**Next:** TV test of Recommended v2 (only with the owner there); build the approved lists and
selection rule and the addon button into the shared parts with the next board part; then board
parts 3, 5-9.

**Session 2026-12-09 (owner away for most of it).** TV test of Recommended v2 skipped (owner's
choice); still to do with the owner present.
- **Research and audit**: `reports/Design best practices 2026-12-09.md` (skip/up-next overlays,
  series pages, selection controls; sources linked) and `reports/selection-rule-audit-2026-12-09.md`
  (every place in `src/` the lists rule touches, file:line, plus nine open questions).
- **Board, updated (waiting for the owner's review):**
  - Page 1b Series: seasons drawn to the lists rule (pill bar; TV chosen grey bold). New frames: TV
    remote on the seasons (Season 2 white, its episodes show), TV/phone with many seasons, TV seasons
    list. **Proposal from the research**: more than eight seasons → a "Season 3 ▾" button like the
    addon button, opening a ticked list (Plex users find 20 seasons in a row unusable); six to eight
    stay a chip row.
  - Page 2b: **quieter prompts (proposal)**, after the owner's complaint that Skip intro / Up next
    cover too much: one 40-high see-through pill (black 55%, thin white edge); Skip intro fades to
    40% after 8 s and stays until the intro ends; Up next loses its picture card: one line "Next
    episode in 8 s · S1 E3 · Sintel" over Watch credits / Play now, the countdown a fill sweeping
    across Play now. TV: the pill has the remote (OK acts, Back hides it). No new words.
  - Page 7: a sticky with the audit's answers (proposed): which control each place gets; Settings
    cards keep wrapped chips; choose-as-you-move instant where nothing loads, 0.4 s wait where each
    choice loads (Discover types, Telegram folders); **no addon button on search** (results already
    come one row per addon; with no addon that can search, the empty state with Manage addons stays);
    "Not responding · Retry" everywhere an addon fails (replacing "Not answering" and "Couldn't load").
- **Built (b453540), the approved parts only:** tokens `strip` #2A2A2E, `stripChosen` #4A4A50,
  `chosenFill` 7% white (light theme: #E4E4E8, #C8C8CE, 5% black). `Segmented` = the pill bar (solid
  strip, 40 high, 15 words, optional counts `n`, `chooseOnFocus` for TV filters); `Chip` on the strip
  (optional `count`); `ListRow` chosen = tick + bold + `chosenFill`. These reach every screen using
  them (Settings, Recents, player panels, Discover). **Sources**: one list best first (ranked, then
  dead links, then ruled-out ones), the addon first on each grey line (`sourcesView(..., addon)` →
  `list`, `addon`, `addons`; `groups` gone); the quality filter is the pill bar (chip row past five);
  "All addons ▾" in the header when two or more addons are asked, opening "Addons" (All addons first,
  counts, tick; "Name · Not responding" + Retry; TV a side panel); the "Not answering" sections are
  gone. **Seasons**: up to five, the pill bar beside Episodes (TV chooses as the remote moves); more,
  a chip row under it. jest green (the owner's local zz-*-tmp tests were already stale).
- **Not built yet:** the TV player still shows a chosen pill white and its focus as a ring (part 9
  decides: the board's player panels use white focus); the TV series page itself (part 3) waits for
  the owner's review of the updated frames; the proposals above.
- **Test build:** 3.2.993 (`assembleBench`), for the owner's phone check of the strip, the sources
  list, the Addons list and the season bar.
- **Seasons redone (owner, later 2026-12-09: the pill bar for seasons is "not a familiar design").**
  Research: `reports/Season picker research - phone 2026-12-09.md` and `... - TV 2026-12-09.md`.
  Board page 1b now follows Netflix: phone = a "Season 1 ▾" button under Episodes (Netflix, Max,
  Hulu, Paramount+, Crunchyroll, Stremio, new Plex) opening the app's sheet (seasons, episode counts,
  tick); TV = seasons in a column at the left, episodes listed at the right (Netflix, Peacock), Up/Down
  in the column chooses at once, the column scrolls for any number of seasons. Waiting for approval.
  The season pill bar built in b453540 is to be replaced once approved.
- **Owner's phone check of 3.2.993 and decisions (2026-12-09):** the quality filter showed as chips
  (Interstellar has six levels) and "All addons" crowded the header. Approved and built (3.2.994):
  one filter row, always chips: "All addons ▾" first (a chip; chosen = white with the addon's name;
  TV grey bold), a thin line, then the qualities with counts (board page 7, row "one filter row").
  Header: Sources + count; refresh and "Data saver" with its switch (label kept: there is room now).
  Seasons: "Season 1 ▾" on the Episodes line at the right (owner), opening a sheet titled with the
  show's name: seasons, episode counts, tick (TV: side panel on the ticked row). The TV season column
  (board 1b) comes with part 3. The pill bar (`Segmented`) stays for real tabs of two to four.
- **Later the same day (owner):** the filter row always shows (one addon, one quality too), no
  separator; addon and Season chips are the shared `MenuChip` (6d6f5b3, 3.2.995). The faint
  see-through Skip/Up next proposal was rejected ("trash"); the owner wants compact prompts. Built
  (f713782, 3.2.996, not yet seen running): **Skip intro / Skip recap** = small dark card, white
  button + ✕ (✕ closes it for that chapter); **Up next** = one slim row (96×54 still, "Next episode in
  8 s" / "S1 E3 · Name", Play with the countdown ring, ✕). ✕ folds the body into the ✕, then the ✕
  shrinks away (`VideoPlayer/collapse.ts`). Board page 2b frames tv/phone-skip-v2 and -upnext-v2 are
  the approved ones; the notch / no-still frames were alternatives not chosen.
- **The full remaining plan (owner, 2026-12-09), done one by one while the owner is away, then one
  joint TV + phone test and wrap-up.** Status is kept here as each lands:
  - A1 TV series page: seasons column left, episodes right (board 1b TV frames).
  - A2 Recap screen, board 2b `tv-recap` / `phone-recap` (today's app: old `RecapModal`).
  - A3 Phone film page top section, board 1 `phone-title` (today: old header).
  - A4 "Not responding · Retry" instead of "Couldn't load" (Posters row, CatalogScreen, search).
  - A5 TV lists choose as the remote moves (0.4 s wait where a choice loads); no addon chip on search.
  - B6 TV Discover (`tv-discover-b`): top band with the focused title, Search first in the filters,
    first row fully on screen. B7 phone Discover (`phone-discover`). B8 first run (`tv/phone-firstrun`:
    "Discover films and shows", Add addon / Learn more). B9 Recents (`tv/phone-recents`). B10 video
    page (`tv/phone-detail`).
  - C11 player info line + "Ends at" (`tv/phone-playing`). C12 player panels (board 2c + page 7
    `pr-*`), white TV focus in the player.
  - D13 Up next: a failed auto-picked source tries the next. D14 re-ask an addon whose links all
    expired (HdHub). D15 slow PixelDrain opening.
  - Then: joint TV (192.168.1.35) + phone (192.168.1.39:<port>) test incl. Recommended v2, word list
    approval, release notes, 4.0.0.
- **Status of the plan (each line added as the item lands; none seen on a device yet unless said):**
  - A1 built: `TvSeries.tsx` (TV only; phones unchanged). On open: picture right, title, details
    ("2 seasons"), plot (2 lines), the shared `ResumeButton` (white pill, ring, "S1 E2 · 6 min left";
    TV grey until focused) and Save; seasons and episodes peek at the bottom. Down slides them up (the
    picture dims, "Show · Season 1 · 4 episodes" on top); Up/Down in the column chooses at once
    (Specials first); Left from an episode and Down from the buttons land on the chosen season
    (`nextFocusLeft/Down`); Back from the episodes returns to Resume. Episode rows: picture 176×99,
    "2. Name", "11 min · 6 min left" / **Watched** (grey picture, white tick, full bar), 2 story lines.
    Episode length = the played length, else the title's runtime. `mainButton()` (play.ts, jest).
  - A2 built: `RecapModal` redone to board 2b. The paused video stays on the left under a dark fade;
    the right panel (470 TV / 420 phone) has "Previously on", the title, "S1 E2 · up to 4:53", the
    recap, "Written by AI from the subtitles. It may be wrong. Report", then Resume (ring, "From
    4:53"; "Skip and resume" while it loads) and Start over (new: plays from the start). Phone: ✕ at
    the top right; TV: Back closes, the remote starts on Resume. `ResumeButton` gained `onPlayer`
    (always white) and `compact`.
  - A3 built (phone film and series pages share the header, board 1 phone-title / 1b phone-series):
    the picture runs to ~470 dp (series 440) with the title (32 bold) and details at its foot; Back
    and Save float over it; then Play full width (Resume with ring + "9 min left · from 6:12" when
    part-watched), what Play plays centred under it (films), the plot, one grey credits line
    ("Director: … · Cast: …"), then Sources / Episodes. Channels keep their own header.
  - A4 built: a Discover or search row whose addon fails, and a catalog page that fails, say "Not
    responding" with Retry (was "Couldn't load"); the row header already names the addon.
  - A5 built: `Chip` and `Segmented` take `chooseOnFocus` (true = at once, a number = ms after the
    remote stops; `useChooseOnFocus`, TV only). At once: the sources' quality chips, the player's
    subtitle/audio tabs, Music's tabs (seasons already). After 0.4 s (`CHOOSE_WAIT_MS`): Discover's
    types, a catalog's genres, Telegram's folders. Settings values and player options (speed,
    enhancement, haptics, EQ) still need OK. Search had no addon button: nothing to remove.
  - B6 built (TV Discover, board 3 tv-discover-b): no "Discover" heading; a fixed band at the top
    shows the focused title (34 bold, details, 2 plot lines; first poster until the remote reaches
    one) over its wide picture (88% wide, 300 high, faded left and down; the picture follows after
    the remote rests 0.3 s); the list starts at 188 dp: Search as the first chip, a thin line, the
    type chips, then Continue watching and the rows. Discover's posters (phone too) have no name or
    year under them (owner, 2026-12-08: clean posters), so the first row fits; phone posters 118 dp.
  - B7 built (phone Discover, board 3 phone-discover; `DiscoverHero.tsx`): the top is a featured
    block (width × 540/390) paging through the first row's first 5 titles (picture, title 34 bold
    centred, details, Play + Details, page dots), with "Discover", the round search button and the
    type chips over it. Play opens the player at once (`find` with `videoId: ''`: ResumeFinder picks
    the title's main video as its page's Play would, and says "Loading", not "Resuming"); Details
    opens the page. Continue watching = wide cards 250×141 with a white pill (small ring + "S1 E2 ·
    6 min left"). Rows' "See all" is a chevron on phones (TV keeps the words).
  - B8 built (board 3 tv/phone-firstrun): with no addons, Discover shows one screen: compass icon,
    "Discover films and shows", the line, Add addon (opens Addons with the add sheet; TV focused) and
    Learn more (opens Addons, whose card explains them), "You can hide Discover in Settings › Addons."
    Phone keeps the "Discover" heading above it; TV centres it.
  - B9 built (board 6, `RecentsHero.tsx`): Recents leads with the last unfinished video. Phone: a
    300-high card (picture, where it came from, More, "Continue watching", title, Resume with "N min
    left", Start over), then the sort bar and the list. TV: the picture at right, Resume (focused),
    Start over, More, then a "Recently watched" row. Start over is a new player param (`startOver`)
    that skips the saved position. Open point: TV drops the sort and grid/list toggle when there is
    something to continue (the board has none); with nothing to continue the old list stays.
  - B10 built (board 6 tv/phone-detail; `PlayerDetailScreen.tsx` rewritten): the picture (the
    film's poster, else a frame of the video) with the title and details (year · length · genre ·
    IMDb) at its foot; Resume with its ring ("9 min left · from 6:12") or Play; phone tiles Start over
    / Recap / Haptics (each only when it applies); the plot; Director / Starring / File (folder ·
    1080p · 1.2 GB, size and quality passed from the folder and search lists). TV: picture at the
    right, Resume focused, Start over, Recap. Recap opens the player with `recap: true`, which opens
    the recap once the video and its subtitles are ready. Recap is off on TV in this app, so TV has no
    Recap button for now.
  - C11 built (board 4 tv/phone-playing): the line under the player's title is now "S1 E2 · 1080p ·
    HDR · 5.1 · English · Torrentio" (episode, quality from the picture size, HDR from the picture's
    colour transfer, 5.1/6.1/7.1 from the playing audio track, its language, the addon; a device file
    names its folder there). The time row ends "· Ends at 22:41" in the device's 12/24-hour format
    (native `clock24`), counting the speed. Native API level 37 (load info `hdr`, audio `channels`).
    The controls are otherwise unchanged.
  - C12 built (board 2c + page 7): one row for the player's panels (`PanelRow`, the sources row
    layout): a left column, a line over a grey line, a note or ✓ at the right; chosen ticked, bold,
    faintly filled. Subtitles: language left; source (addon, "Downloaded", track name) over the file
    name; Off first; "Best match first" over addon and online lists; tabs with counts. Audio: language
    left; format ("Dolby Digital 5.1", "Stereo · AAC", native now sends codec, label, default) over
    the track's name and "Default"; the Effects tab is "Sound". Chapters: picture left, name over
    "1:40 · 3 min 13 s", "Playing" with a bar on the current one (a stream: the time takes the
    column). Bookmarks: time left, name over "Saved yesterday", the hint line; delete stays at the
    right (the board has none; kept so delete isn't lost). TV focus in the player is now the white
    fill, as off the player (chosen grey bold). Not yet seen on the TV. Not done: "Matches this
    video", Original/Dubbed (the app can't tell them yet).
  - D13 built: Up next already carried backups (since 6c85fb5), but only the other addons' sources
    once every addon had answered. A next-episode source that failed fast (before the slower addons
    answered) had none and gave up. Now the pick's answers are kept current as each addon answers
    (`setLate`), and the player waits for addons still answering before giving up, trying their
    sources when they come (`onAnswers`). jest: backups known at pick time. Not tested on a device.
  - D14 built: the source list asks an addon again when every link it gave is past its own expiry
    (by the link, or the file a test found it leads to: `allExpired` in `rank.ts`); at most every
    5 minutes per title and addon, so one with only old links isn't asked in a loop; checked as
    answers come and each minute. Traced "all links from X expired: asking it again". jest: 5 cases.
    Not tested against HdHub itself.
  - D15 built (native `AddonSource.Tail`): a film's index sits at its end, so the player opened
    the start, then the end, then the place to play, one after another (PixelDrain: ~3 s before each
    answer). Now an addon file of 64 MB or more has its last 2 MB fetched on a second connection as
    soon as its start opens, and the player's read of the index comes from memory: one wait fewer
    on every start and resume. A read before that part, or a failed fetch, goes to the server as
    before. Traced "fetched the end alongside the start" / "open at …KB from the fetched end".
    Robolectric test `AddonTailTest`. Not measured on a device yet; PixelDrain may count the second
    connection against its limits (check in the trace).
  - **End of the run (2026-12-09):** all fifteen built and committed; tsc, jest (521) and the Kotlin
    unit tests green; test build 3.2.997 (`assembleBench`, native API level 37) made but not yet
    installed: no device was connected, nothing seen running. **Waiting for the owner:** the joint
    TV + phone check of every item above against the board; and these points, decided while away:
    TV Recents drops its sort and grid/list toggle when something leads (the board has none); TV
    series Specials first in the seasons column (the phone sheet keeps the old order); Recap's
    "Previously on" shows for films too; no Recap button on TV (Recap is off on TV); bookmarks keep
    a delete button (not on the board); the player's TV focus is now white everywhere in the
    player (Back, the top bar, the panels), which needs a look on the TV; Up next waits for the
    slower addons before showing the list; the end-of-file fetch opens a second connection.
  - **Phone check (2026-12-09, afternoon):** every phone screen measured in dp against its board
    frame (uiautomator bounds ÷ 2.9875); findings and numbers in `reports/phone-check-3.2.997.md`.
    Fixed and rechecked on the phone: Recents empty space and row words, Discover row spacing and
    same-named rows, film/series info line and episode lines, source rows touching, a top fade under
    Back/Save, "0:27" clocks, audio channels/format reaching the info line and Audio rows (the load
    handler dropped them), panel rows aligned and rounded (lists clipped them square), the Resumed
    card hidden under panels, a series whose episodes don't load no longer shown as a film. Open
    points are listed at the end of that report. TV checked in parallel: `reports/tv-check-3.2.997.md`.
  - **Owner's follow-ups (2026-12-09, evening), all built, committed and installed on phone + TV:**
    hours from 1 h up ("2 h 35 min"); Recents local pictures no longer flash twice; Resumed card
    centred, a little low, with an X on TV too; Recap opens at once (no Resumed card first), solid
    and vertically centred; Discover chips under the picture, centred; haptics tile "Play with
    haptics" with a vibrate icon, side by side with Play when it is the only tile; panel rows off
    the sheet edges; TV menus/dialogs take the remote (a full-screen invisible Close button behind
    them took focus; now not drawn on TV) and start on their first option; TV player controls
    28/16 dp from the edges; TV Recents Start over/More 60 dp like Resume; empty Discover keeps
    Continue watching. Checked on the TV: Recents and the More menu. Not yet seen on a device:
    TV player edges, the empty-Discover heading on the phone.
  - **TV Discover redesign:** two mockups on the board ("3 Discover and search", "TV Discover, new
    look (proposal)"): A cinematic hero (recommended), B dense with Continue watching. No white
    border; focus = 12% bigger, lift shadow, poster-colour glow, others dimmed. Poster titles
    centred, Continue watching titles left. Gaps on a 4 dp grid (B: 16/20/48/12/32; A:
    24/28/48/12). **Waiting for the owner to pick A or B**; no app code until then.
  - **TV poster focus, approved (owner, 2026-12-09): "Squircle, 60"** (board: "TV Discover: how the
    selected poster stands out"). Selected poster 1.2×, lifted 4 dp, name under it. Others brightness
    45%, saturation 50%; card corners 8 dp. Glow = blurred copy of the poster (decode tiny once, no
    live blur): saturation 3×, brightness 1.9×, blur 37 dp, opacity 100%, size 1.37× the poster,
    corner radius 18 dp before scaling, edge softened 15 dp. Row padding: 48 dp sides, 64 above,
    56 below, so the glow never clips. Resuming-screen "Previously selected source doesn't work.
    Switch to {source}?" (Yes / Sources / X = source list) mocked on the board; replaces the spinner
    on the Resuming screen when last time's copy fails or stalls; not yet approved to build.
- **Session 2026-12-09 (late), the five handed-over tasks:**
  - Resume question built (9ad4284): Resume still plays last time's copy; when it fails, or shows no
    picture for 10 s, the Resuming screen's spinner row becomes "Previously selected source doesn't
    work." / "Switch to {1080p · addon · size}?" with Yes (next best; TV focus) and Sources, X at the
    top right = Sources. No countdown in that case. Seen on the phone (offline test, Dune: Part Two).
  - Line under Resume: `bestSource` names nothing while last time's addon is still answering, so the
    line and Resume always name and play the same copy and don't flip (jest). Seen on the phone.
  - TV search: "Manage addons" under the results took the remote as it appeared (`preferFocus`),
    so focus left the box; off now (`EmptyState preferFocus={false}`). Not checked on the TV.
  - Session 4 leftovers (4631210): music A-Z and repeat badge 12 dp (the player's jump digits and the
    onboarding drawing kept: icon/artwork); "Colour" everywhere; "Nothing in {genre}" → Show all;
    `Loader` always says "Loading" (bare spinners in catalog paging, title loading, Telegram use it).
  - More on addon pages and cards: mocked on board page 6 ("More on addon films and series
    (proposal)": TV page + side panel, phone page + sheet, phone Continue watching card). Menu:
    Start over, Mark as watched (unwatched when watched), Remove from Recents. Approved by the owner
    ("Start over" also replaces "Play from start" in the local-video menu) and built: the shared
    `VideoOptionsBottomSheet` shows only those three for an addon title (TV: the side panel, starting
    on Start over); More shows once the title's Resume video has been played. Seen on the phone (card
    and film page; Start over started at 0:00). TV not checked.
- **Session 2026-12-10, TV check and owner's findings (no app code changed):**
  - TV checked (3.2.997 bench build of 2026-12-09 22:11): Down from the Discover search box reaches the
    first result (works; an adb test note: `input keyevent` arrives as a keyboard and Android keeps
    keyboard arrows inside a text box, so use `input dpad keyevent`). Film page (The Odyssey): More
    reachable, white focus, panel starts on Start over, every row reachable, Back closes onto More.
    Not checked: series page More (no series played on the TV).
  - **Bug: hold OK never works on TV** (Discover Continue watching and Recents cards). Root cause:
    React Native turns OK into a click (`ReactViewManager.setFocusable` → click event → onPress) and
    has no D-pad long press at all. Fix planned in one place: `TvRemoteModule.dispatch` (called from
    `GlideBaseActivity.dispatchKeyEvent`) notices a held DPAD_CENTER/ENTER (repeat / FLAG_LONG_PRESS)
    on a view that registered a hold action (Touchable with `onLongPress` sends its tag on focus,
    clears on blur), emits it to JS and swallows the release so no click follows.
  - **Bug: TV film page Resume is a plain Button** (`TitleScreen` TV film branch) with no ring and no
    "{time} left"; the phone page and `TvSeries` use `ResumeButton` with `button.sub/progress`.
  - **Approved by the owner (2026-12-10), board proposals:** (a) TV film/series pages: Resume (ring +
    time left), then a round Start over (as TV Recents), Sources, Save, More; Start over stays in More
    too (board "TV film page: Resume and Start over", page 6). (b) TV Discover like the phone (board
    page 3, "TV Discover like the phone"): the first row's titles one at a time at the top (full
    picture, title, info, story, Play + Details, dots, next title every 8 s while the remote is
    elsewhere), Search + type chips above, then Continue watching, then rows; going down scrolls the
    top away. Selected poster 1.12× with its name under it, the others darker (black layer); the
    blurred `FocusGlow` removed; grow stays on in low-memory mode (plain scale). Grey was the
    option, not chosen. (c) Show more of the description where it fits (TV film/series pages,
    Discover top).
  - **Dropped for now (owner):** brightness and volume sliders in Playback (board page 2c frames stay
    as a proposal). The remote audio key is still to do.
  - **Bugs reported, not yet investigated on the device:** (1) Discover: pressing Down through the
    rows, focus lands on a random poster, not the row's first one nor the one last left there
    (Android picks the nearest poster by position; rows need to remember their last index and take
    focus there, first item otherwise). (2) Pressing Cancel while the player loads: back on the title
    page nothing has focus (the remote seems dead).
- **Session 2026-12-10 (later), steps 1–7 built and committed (one commit each):**
  - Hold OK on TV: a Touchable with `onLongPress` registers its tag with `TvRemoteModule` on focus;
    a held OK (repeat) on that view sends `onTvHold` to JS once and swallows the release (no click).
    Phone long-press on a Continue watching card still opens More. TV not checked (owner must hold OK).
  - TV film page: `ResumeButton` (ring + time left); round Start over after Resume on film and series
    pages once played. Descriptions: film 6 lines, series 4, Discover top 3.
  - TV Discover like the phone (board page 3, darker frame): `TvDiscoverHero` (two slides take turns,
    900 ms glide every 8 s while the remote is elsewhere), Continue watching, rows. Poster 1.12× even on
    low-memory TVs, others under a black layer (0.58), `FocusGlow` removed. Checked on the TV.
  - Rows: each row registers with `TvRemoteModule` (`useTvRow`); Up/Down into another row focuses the
    poster last left there, else the first (not See all). Left/Right inside a row moves to the next
    poster ourselves (FocusFinder finds it even off screen). Root cause of the jump to the far right:
    HorizontalScrollView.arrowScroll gives up on an off-screen poster, scrolls half a width and focuses
    the first child in child order, which after FlashList recycling is any poster. The row scrolls
    with one native `scrollTo` from the tile size (FlashList `scrollToIndex` redraws up to 5×/call);
    `maintainVisibleContentPosition` off on TV; the entered row is measured and scrolled to 150 dp
    (`scrollToIndex` used estimated sizes and missed by about a row). TV: 40 quick Rights and 20 Lefts
    stay in order, rows land at the same height. Yes, rows are FlashList (only near posters drawn).
  - Cancel while loading: root cause was the Loading card's focus scope outliving the player screen
    and pulling focus into the leaving card; `useTvFocusScope` now gates on `useIsFocused()`.
  - Remote audio-track key opens the Audio panel. TV not checked (needs playback).
- **Session 2026-12-10 (late), owner's TV findings fixed (commits 81f3ca9, af07438, 0b6c1a1):**
  - Row scrolling is native now (`TvRemoteModule.rowKey`): Left/Right moves focus to the next
    poster itself (FocusFinder inside the row's HorizontalScrollView, found even off screen) and
    `centre()` glides the row so the poster sits mid-screen (`reactSmoothScrollTo`); a held key
    (repeatCount > 0) steps with no glide (a restarted glide stuttered). Rows and the TV page have
    `scrollsChildToFocus` off: Android's own scroll-to-focus jumped first and the JS glide fought it.
  - Up/Down between rows: searched inside the page's ScrollView first (from the whole screen the
    rail's Settings icon was nearer than a row below the edge), then focus the row's last-left
    poster, else its first; `place()` glides the page so the row's top sits at the dp it registered
    (`useTvRow(ref, key, ROW_TOP=150)`; positions from `View.x/y`). Row memory key: the row's id +
    loaded (paging no longer forgets where you were).
  - Row end: Right stays (no drop into the next row). Left at a row start (scrollX <= one poster)
    goes to the rail; from a row header (See all, Retry) `headerKey` sends Left to the rail, Right
    stays (Android picked a poster below).
  - Rows page on: `AddonService.pager` per Discover row, `onEndReached` (phone too).
  - See all: the genre chips are one remote row, so Up comes back to the chosen genre (choosing
    happens on focus; fast Up used to land on a random chip and switch the list).
  - Darkening: the settled native focus (`onTvFocus`) now re-asserts the focused picture, so a stale
    focus event can't leave the others undimmed.
  - Top shorter (TV_TOP 380); Continue watching shows whole.
  - Frames on the TV (gfxinfo, 0.25 s presses): rows 45 deadline misses / 421 frames; Up/Down 12 / 63
    (was 22 / 73). TV is a 1 GB box; more lag needs Phase 0 (docs/tv-low-memory.md).
  - **Proposal on the board (not approved):** "TV Discover: the top stays and shows the selected
    title" (page 3, frames tv-discover-fixedtop-rows / -resume). Open question: "Starring"/director
    (one more request per title, new words).
  - Not checked: phone (screen locked), hold OK, Cancel while loading, audio key, Resume/Start over.

- **Session 2026-12-10 (evening), "the top stays" approved and built (commit 87f9c14), not yet on the TV:**
  - Owner approved the board proposal (frames tv-discover-fixedtop-rows / -resume, screenshotted
    first); "Starring"/director: no.
  - `TvSelectedTop` (DiscoverHero.tsx): mounted while zone === 'rows' (Continue watching and the
    rows); 250 dp, opaque, over the list; the setter is bound by ref so a move re-draws only it
    (the last selection is handed over on mount). Words change at once; the picture after 300 ms
    rest, fading in on load (first one at once).
  - Rows: info = year · genre · length · ★ rating. Continue watching: year/genre/length/story from
    the same title in a loaded row (no new request), then time left in place of the rating.
  - ROW_TOP 150 → 258 (row title under the top; one row visible); TV list paddingBottom 300 so a
    short last row can rise. Continue watching now sets zone 'rows' (hero paused).
  - Removed the focused poster's name under it (bare rows; Discover only).
  - Checked: tsc, jest (525 passed), bench build OK. Not checked on TV or phone.
- **Session 2026-12-10 (night), TV check of the still top + owner's fixes (7337e26, 0b99b84,
  a991d39, 89a8730, d33a0a8). Owner checked everything on TV and phone: "feels okay", but laggy:**
  - Still top: covers to TV_ROW_TOP − 10 (See all, 40 high, overhangs the 22-high title line by 9);
    the sliding top's picture (it reaches 50 below its box) is hidden while the still top is up
    (`covered`). RowHeader on TV is fixed at the title's line height (See all overhangs evenly).
  - TV Recents: Recently watched row top 318 → 290 (board had 330; owner: too low).
  - Remote (TvRemoteModule.kt): Up from any poster in a row with See all → See all; Down from See
    all → poster last left (lastInRow keeps posters only); Down into a row still skips See all.
    `gridRight`: Right at a grid line's end (same-size cell to its left) → next line's first item;
    last line stays. See all grid scrolls itself on TV (focused line whole, 40 dp room).
  - Type chips (Discover) and genre chips (See all) choose on OK only (owner: they load data).
  - Discover top: featured titles wait for the first row in order (no switch mid-load); while
    loading, pulsing bones (title, info, story on TV, two buttons) on the page black, full height.
  - TV posters 136 → 128 wide (a focused one ended inside the 5% overscan band).
  - TV source sheet: board page 7 sizes (quality 18, features 16, second 13, sections 12), side
    margin 34; chips line up with a focused row's fill. Subtitle tabs drop their counts.
  - App: `android:appCategory="video"`; themed (monochrome) icon. PiP relay to JS moved into
    GlideBaseActivity; player Activity `adjustResize` like the main one.
  - Slow sources: addons answer in <1 s; links are tested 2 per server, so one refusing server
    keeps Recommended "still testing" 10+ s. Not changed; owner to report a case.
  - Next: TV smoothness (Phase 0 frames), owner approved a trace on the TV in the next chat.
- **Session 2026-12-10 (late night), TV smoothness part 1:** measured and traced Discover on the TV
  (docs/tv-low-memory.md §7). Frames ~22 ms median (target 16); the render thread is the limit. Test
  builds: without the still top and the poster darkening, 14 ms median / 20 ms 90th. Fixes next session.
- **Session 2026-12-11, TV smoothness part 2:** the still top's cost is its picture (a new 1280x720
  backdrop decoded and faded on almost every press). Owner approved a 0.7 s rest (was 0.3): row
  23/42 → 16/27 ms with the Reanimated direct-update flag (not committed yet). Rows drawing less far
  ahead: 13/22. A darkening bug (some posters stay bright) is open; Home not started
  (docs/tv-low-memory.md §7).
- **Session 2026-12-11 (evening), still top fixes:** darkening fixed and committed (15967c6); the
  old picture fades out on a move (46a2b2c, owner checked); the still top keeps the top of the
  picture so heads stay in (board 3, approved; not yet seen on the TV); Android 9 WebP launch crash
  fixed at app start (not yet run on the TV). Home not started (docs/tv-low-memory.md §7 part 3).
- **Session 2026-12-11 (night), §12.9 Discover + Session 10 Settings, all untested on the TV:**
  - Featured top moves on its own (9480a80): phone stops while touched, swiped away or scrolled off;
    TV moves on Play/Details/chips, stops in the rows; a remote move (native `onTvFocus`) restarts
    the count. A key press that moves no focus (D-pad at an edge) does not restart it.
  - Countdown dots (79e9b00, d785fa0): `CountdownDots.tsx` + `countdownGeometry.ts` (one Svg, UI
    thread). Owner on the phone: time 8 s → **6 s** (`NEXT_MS`), phone dots = TV dots × 5/6, dots
    midway between Play/Details and the picture's foot (7338163). A swipe back runs the line left
    through the dots' middle; dots freeze while a finger is down, hand over when the page settles.
    TV restart lives in a memoized `TvDots`, so a remote move re-renders only the dots.
  - Wheel B (9f97669, `TvDiscoverWheel.tsx`, `wheelGeometry.ts`): focus = one card that never moves
    plus four invisible edge targets that turn the wheel and send focus back (keys reach JS only in
    the player). Simplified: shadow is a static `boxShadow` (no ready-made image yet: measure it),
    bottom-left shade is linear, row change has no cross-fade, no wrap at row ends. Check on the TV:
    held Left/Right, and that Up/Down targets don't lose focus to the side menu.
  - Layout choice (8bc8cfd): first-time card (focus trapped, Back = Rows) and Settings › Discover ›
    Layout (`Segmented` pill, not the mockup's exact pill).
  - Settings (1b50465), mockups added to the board ("Settings" row on page 3, no owner approval yet):
    phone sticky chips; TV section list left, section right (unchosen list rows unfocusable while in
    the right pane, so Left returns to the chosen one). New "Lighter animations" switch (Display)
    feeds `useLessMotion` + `ReducedMotionConfig`; stack animation / image fade not done yet.
  - Also: detail screen shows a loader until the film lookup ends, then poster, else the frame
    (5bb4201); deeper shade behind Discover's heading on the phone (46558ea).
  - Settings' subtitle preview: a true miniature of the player — a Tears of Steel still (CC BY 3.0,
    credited in Open source licences) in a frame with this screen's aspect, every subtitle size ×
    frame width ÷ player width; the player and the preview share `src/utils/subtitleGeometry.ts`.
  - Later the same night (owner on the phone): two Settings crashes fixed (preview helpers made
    worklets 4926c64; text size 0 before layout a3e25aa); detail-screen loader is a soft light sweep
    (a3e25aa); preview still is the Tears of Steel bridge dialogue frame, whole frame shown (7f2cfbf,
    7ac9c50; a stale-asset build needed `android/app/build/generated/res/react/bench` deleted);
    even chip spacing (b2598e8); phone Settings: chips at the top, then a left icon column once
    scrolled (approved board "settings-phone-rail-*", c096ecf).
  - **Approved, not built: subtitle editor** (board "settings-phone-sub-card", "-sub-editor-size",
    "-sub-editor-colour"): Settings › Subtitles becomes one picture card (no Font row) with an expand
    button; expand opens a landscape editor: the still full screen, the subtitle at true size (k = 1)
    at its real position, controls (Font, Size, Weight, Colour, Style, Outline width / Background
    opacity, Reset to default) in a dark translucent panel on the right, Close top-left.
    New word to approve: accessibility label "Customise subtitles".
  - New words for approval: "Lighter animations" (plus §12.9's list).

- **Session 2026-12-11 (late night), subtitle editor + stream auto sync (owner checked the editor on the phone):**
  - Subtitle editor built (523085e, 655396e): phone Settings › Subtitles is one picture card +
    round expand (Feather maximize-2, "Customise subtitles"); `SubtitleEditorScreen` locks
    landscape (new native `VideoOrientation.lockLandscape`), still fills the screen (cover), subtitle
    at k = 1, controls (`src/components/settings/SubtitleControls.tsx`) in one-colour panel right
    (`ListGroup bare`). TV keeps today's inline Subtitles layout. Owner: "all good".
  - TV Resumed card: X takes focus on appear (`IconButton preferFocus`), not yet seen on the TV.
  - Search mockups on the board (page 3, "Search" row: search-phone-recent, -video-recent,
    -nothing, -nothing-videos, -typo; search-tv-recent, -nothing, -nothing-videos). Owner: later.
    New words pending: "Recent searches", "Clear", "Check the spelling or try another word."
  - Stream auto sync (41455b6), untested: streams (http, smb, tg://, addon) no longer read the
    file; `HeardAudio.kt` taps the played PCM (first AudioProcessor; content time from
    `LevelerAudioSink.handleBuffer` pts), keeps ≤20 min of speech levels as 60 s clips;
    `alignHeard` aligns them (ratio 1 only if < 10 min heard). JS (`useSubtitleAutoSync`,
    `streamRunDue`): listens whenever subtitle cues exist and video plays; automatic try at 120 s
    and 300 s of playing, external subtitle + untouched only, toast only on success. Local files
    unchanged. Pending owner word: "Couldn’t auto sync yet: keep watching for a few minutes and try
    again." (now shows the 'unsure' text).
  - Owner asked about the file-reading (audio track) method for streams: it would download
    ~300–600 MB (1080p) to 1.5–2.5 GB (4K) per sync; offered hybrid (short clips on fast links +
    light files, else listening). Owner has not chosen.
  - Found: built-in TEXT subtitles on streams (e.g. Telegram) reach JS only one line at a time via
    `onCues` (`handleCues` in VideoPlayerScreen sets the current cue, end time guessed now + 2 s);
    no cue list, so the sync panel hides Auto sync and Pick a line, and Earlier/Later likely does
    nothing for them (verify). Proposed fix (explained, owner not yet approved): capture cues with
    real times when Media3 parses them at extraction (wrap the SubtitleParser.Factory), send them
    to JS as a growing cue list, draw them like external cues (delay works up to the buffer ahead),
    then Pick a line / Auto sync work. Automatic sync never runs on built-in subtitles.

- **Session 2026-12-12, stream subtitles + stream auto sync fixed (owner tested on the phone):**
  - Owner chose: build the built-in stream subtitle fix; listening only (no file download), made as
    good as possible, plus syncing to the stream's own built-in subtitle (idea from subtitlesync.stream,
    a server-side Stremio addon that times subtitles against reference files; its repo is docs only).
  - 7362d7a: `StreamSubtitleCapture.kt` wraps the ExtractorsFactory (not the SubtitleParser: a
    parser never sees the sample time) and taps every TEXT track behind media3's transcoder; cues
    with absolute times go to JS once a second (`onSubtitleCues`), kept per track in
    `usePlayerTracks` (`mergeStreamCues`). Earlier/Later, Pick a line, Auto sync work on built-in
    stream subtitles. HLS/DASH not covered (old one-line path). Local files unchanged.
  - 7e1772a: reference sync (`pickReference`, native `alignToCues`, `SubtitleAligner.referenceClips`),
    tried first on streams with an external subtitle; listening now armed whenever a stream plays;
    tries at 90 s then every 60 s to 20 min; one frame-rate refine after 10 min; every step logs one
    `auto-sync` line (Log.w, kept in release; tags SubtitleSyncModule, GlideSubtitleCues).
  - Found with the logs: listening heard nothing. 8b0bda3: arming survives player rebuilds
    (`HeardAudio.wantArmed`). ba8a055 root cause: the audio pipeline hands empty buffers while
    draining; they used up the sink's time stamp, so no stretch ever started. 4f0cce3 logs the
    aligner's best guess and why it held back.
  - Owner's phone test: built-in subtitle synced by listening at 4 min 45 s, answer 0.03 s (right:
    built-in is in sync). At 3 min the best guess was already right (-0.1 s) but z 5.6 < 6,
    runner-up 0.70 > 0.6: thresholds kept. Owner OK'd "Couldn’t auto sync yet: keep watching a
    minute or two and try again." (too-little; "please" left out per neutral wording).
  - Untested: reference sync with a real out-of-sync external subtitle (owner had none; test with
    Later 5 s + Auto), frame-rate refine, subtitle turned on mid-film, local film unchanged.
  - TV: Auto sync missing even on local films. Same panel on phone and TV; it hides Auto when the
    subtitle's cue list is empty, so the TV's read is failing or empty. Suspects: the 22 Nov MKV
    skipping reader (019e9c0; has a whole-file fallback), bitmap subtitles, no subtitle on. Check with
    the TV's log line `extract-subtitle: track= chars= took=`.
  - Owner approved (next session): downloaded Telegram films sync from the file (tg:// is treated
    as a stream today, so it only listens). Download for addon films: later, bigger.
  - Also this session: 1c61612 sync card keeps its size when Undo shows (Undo keeps its 40 dp
    button, marginVertical -(40-16)/2); player text on bright scenes, board page 4 row "Player text
    on bright video", owner chose B and it is built (taller eased fades 150/200 dp, secondary text
    white 75% + soft shadow). Neither seen on screen yet.
  - Owner reports: the wheel-style Home top (§12.9, 2026-12-11 night) does nothing when buttons are
    pressed, plus other minor and major bugs: next session.

- **Session 2026-12-12 (later), Telegram files + wheel fix (bench APK on the phone, not tested yet):**
  - f9b33d2: a downloaded Telegram film (Download, `TgSaves.file`) reads like a local film: auto
    sync and built-in subtitles use the saved file (`EmbeddedSubtitles.local`, inside `toUri`, the
    one place paths become Uris; sync cache keys use it too). JS: `isStream` false when the save's
    state is 'saved' (it can switch mid-play when a download finishes). Not downloaded = listening.
  - 9778507, wheel did nothing (found in code, TV not here): the four turn targets had
    `accessible={false}`, which on Android makes a view unfocusable, so Left/Right/Up/Down had
    nowhere to go; and after picking Wheel on the first-time card, its focus scope handed focus back
    to the rows' Play button, which was gone, so nothing held focus. Now `importantForAccessibility="no"`,
    and the wheel focuses its card whenever its screen is shown. Check on the TV.
  - d288a89, owner: Auto sync vanished ~30 s on a stream (not downloaded). Log: resumed at 1 h 07,
    the built-in subtitle's first line arrived 23 s later; the panel hides Auto with no lines. Now a
    stream with a subtitle on keeps Auto; a press before any line says the approved "too little" line.
  - 9c1f50f, owner asked (approved word "Paused N%"): Telegram downloads show progress on their own
    line; Pause/Resume button on the row (left of ⋯) and in the ⋯ menu; paused saves stay queued with
    their bytes (`Td.saving`). Survive: `TgSaves.revive()` at app start starts TDLib when unpaused
    saves were left (covers close and force stop at next launch); service START_STICKY (crash/kill;
    a refused background start is caught); Android 15's 6 h cap pauses instead of dropping; signed
    out (WaitPhoneNumber) drops the queue. Untested on a device: quick pause/resume, sticky restart.
  - Owner: paused + closed + Resume restarted from 0. 8634a32: start-up `OptimizeStorage` now
    excludes queued saves' chats (it deletes any film file not downloading). f3200a6, whole-path
    review: restore fills fileId/total/done (was 0% until Resume); pause leaves a streaming file's
    download to the player; player's to-the-end asks only for unpaused saves (`TgSaves.downloading`);
    cancel of a paused save leaves `Td.saving`; low-memory idle close ignores paused saves;
    `Td.onDisk` in restore/run (partial lost from cacheDir = start over). 4bcad2d: Pause/Resume is a
    32 dp dark circle on the thumbnail's corner (owner chose), the length badge gives way.
  - Recents (45639a0, d30143e): the blurred backdrop's gradient drew nothing under a parent with an
    animated opacity (Android), leaving a bright block with a hard edge at 460 dp; now only the picture
    fades towards Music (`AmbientBackdrop pictureStyle`), gradient 0.6 → 0.85 → black (owner: stronger).
    Continue watching card: tap anywhere = Resume. Owner: "perfect".
  - **Next (owner, major):** (1) opening a film: sound plays but the loading screen stays 1–2 s
    before the picture; (2) the volume slider (and maybe other bits) shows over the loading screen when
    volume changes by hardware keys / TV remote; (3) Android 9 TV shows both the system volume panel
    and Glide's, out of sync: hide Glide's volume overlay on TV if the system one always shows. Quick checks (bright-scene player text, sync card with
    Undo) still waiting for the owner's screenshot call.

- **Session 2026-12-13, TV remote navigation (owner's 12-item list; built from code, TV not here):**
  - Common cause of items 1–5 and 8: nothing owned focus between the rail and the page. Android
    moved to the nearest view, then JS corrected it after (SideRail's `tvFocus(activeRef)` on a
    wrong rail item = the Discover flash; Settings flipped `focusable` from a lagging `onTvFocus`
    state). b9e659e: native focus groups in `TvRemoteModule` (`addGroup`, JS `useTvFocusGroup`),
    the Views version of Compose's `focusGroup` + `onEnter` + `focusRestorer`: decided on the key,
    before focus moves. Rail: enter only by Left, lands on the current tab; Up/Down/Left trapped;
    Right returns to where you came from (else the page's top). Tab chosen: `tvEnterPage` moves
    into the page (same tab: back to the last spot). Back on a page (no overlay, rail shown) opens
    the rail; Back on the rail as before (Home, then exit). Overlays outside the player are now
    held on the key (`contain`) too. Focus lost on a page goes to the page's top, not the rail's
    Search. Settings: section list is a group (Left lands on the chosen section, Up/Down stay),
    row 0's preferFocus only on first mount, the right pane no longer remounts per section.
    Down at a page's end stays (no wrap: TV convention; owner may ask for wrap).
  - Lighter animations (item 7): screen changes (tab fade, stack slide) read `LOW_MEMORY`, not the
    switch; Reanimated's `ReducedMotionConfig` only covers its own. Now `useLessMotion()`.
  - 210fc4c (item 6): the two Discover layout previews scale together to fit the Settings pane.
  - 21a4176: (9) Back within 2 s of the controls hiding does nothing (`controlsHiddenAtRef`);
    (10) Start over/Recap `nextFocusUp` = the card's X; (12) the audio panel's inline
    `onSelectTrack` broke `React.memo` (redrew on every player update), content now built on first
    open, tabs choose after 250 ms rest.
  - (11) Player overlay padding: not changed. Edge gaps today are top 20 / bottom 24 / sides 32–48 dp
    on a 960×540 TV, already under Android TV's 5% safe area (27 / 48). The large look must come
    from inside the bars: need a TV screenshot to see which gap.
  - Owner on TV: stuck on the rail's Settings item (Up/Down did nothing). Cause: the trap used the
    whole-screen search, and from Settings (alone at the rail's bottom) a page row is nearer than
    the tab above. Fixed: search inside the group first, trap only at its real edge.
  - Owner on TV, round 2: (a) back on a tab, the view toggle took focus (enterPage went to the
    page's top); (b) Recents: rail opened, focus on Search. Cause of (b): Recents' list re-draws,
    the focused view goes, and Android P+ hands focus to the window's first view (rail Search);
    the watcher only covered "focus became null". 99b939b: `pageFocus` (last 8 page views) — re-entry
    goes to the item left; any rail entry this module didn't make (`ownEntry`) goes back to the page
    (Log.w `tv-focus: Android moved focus into the rail`). 2ef5c55: sort button focus = chip pill
    (34 dp, 14 dp sides, -14 margin keeps the label in place); gap under Home search 36 → 24 dp
    (list top padding 12 cancelled above a title; 24 = section title's own top).
  - Deep review (code-review high) → 3fa2c90: Back from rail Search returns to Search
    (`railReturn`); Back during a stack push isn't taken for the rail (`covered`: ScreenStack's
    last shown child); `contain` lets a scroll view scroll when nothing lies that way; Home's
    On device offset fixed for the TV margin; Settings bodies keyed again (Fragment, ScrollView
    kept). Kept on purpose: the Back grace (1 s since 2026-12-13 evening) also follows the auto-hide (owner's ask).
  - Untested on a device (TV away). Phone: unchanged except the Lighter animations switch now also
    stops screen-change animations.
- **Session 2026-12-13 evening, TV round 3 (owner's 8-item list; logs from the TV):**
  - Temporary diagnostics in `TvRemoteModule` (uncommitted, in the installed build only): `traceKey`
    (every D-pad key: focused view, shared next, group/row) and `tv-focus:` lines. Commits strip them
    (`python reports/trace/strip-tv-logs.py <file>` writes `<file>.clean`; stage that blob with `git hash-object -w --path` + `git update-index --cacheinfo`). Remove them for good
    once the TV checks pass. Full log: `reports/trace/tv-2026-12-13-session.log` (not committed).
  - (1) Discover chips Down did nothing / rail Down jumped into Discover. Proven: each rule ran its own
    whole-screen FocusFinder search. Under the chips a tall picture makes the rail's Home icon "nearest";
    the rail refuses Down, so `groupEnter` swallowed the key. `rowKey` ran before `groupKey` and took a
    rail Down into a Discover poster. b3c2d9e: one `nextFocus` per key shared by every rule: a trapping
    group searches inside; groups that refuse the direction are blocked from the search
    (`FOCUS_BLOCK_DESCENDANTS` for one search); `steered` moves focus ourselves when Android's own pick
    lies in a refused group. Owner: OK on the TV.
  - (4) Page first focus, one rule (33cf7e6, 5ddb628): Touchable `preferFocus` on TV no longer uses
    `hasTVPreferredFocus`; it calls native `prefer(tag)`. Off a page (player, overlay, covered rail,
    no rail): focus at once as before. On a page: registered as the page START; entering/coming back:
    remembered view, else start, else (after 0.4 s) the top (`pageTarget`). A start takes focus from
    anything the viewer didn't choose (focus set within 150 ms of a D-pad key = `chosen`), never from the
    rail. Telegram's start is the All chip (owner), content no longer marks one when chips exist (6bd5bce).
  - (5) Continue watching: one shared `src/components/ContinueRow.tsx` (da739b8, 70e298a): Discover and
    Telegram, phone and TV, the phone card (Resume pill with time left inside the picture); TV hold OK =
    More. Telegram shows up to 10 videos; spacing 32 above / 32 below (twice the 12 title-to-cards gap).
    TV Recents' Recently watched row uses the same card (7db2f9d); the big Resume section stays (owner).
    Telegram chips switch only on OK.
  - (6) Player first focus (3725dd1): non-trapping prompts (ResumedCard X, Skip intro/recap) are the
    player's "front" (`pushFront`/`popFront`, `useTvFront`): focused when shown unless an overlay is open,
    default focus while shown, Play again after. Not yet confirmed on the TV.
  - (7) Loading screen: proven not the decoder. Native ready reached JS in 36 ms, then the JS thread was
    stuck 2.7 s in one go (then 1.4, 0.8, 0.5, 0.5 s: the lag until the resume card and controls hide).
    e658b40 logs `JS thread stuck` / `ready reached JS`; 52cc959 logs `player drew in` / `player draw +
    effects`. The owner played a film on the last build: read those lines next.
  - (2)(3) Telegram chips/slide to Saved: did not reproduce after the shared search and start rule.
  - (8) Auto-scroll: Wheel layout has no featured top (by design); Rows: no low-memory/Lighter-animations
    check blocks it. Not yet confirmed on the TV.
- **Session 2026-12-13 night, film start lag + player focus (owner present; commits 0a1acc0, c9fcfe5, 234e175):**
  - How it was found (reuse): per-part draw timing in the player (`DrawMark` before each child, "player
    parts" / "player why" lines), Hermes sampling profiler (`GlideNative.jsProfile`, saves
    `film-*.cpuprofile` in the app's files dir; summarise by function), atrace with `sched` +
    `reports/trace/frames-2026-12-10/top.py TRACE PID` (per thread: JS running / waiting for a CPU /
    blocked). All still in the working tree, uncommitted.
  - Cause: closed side panels (Playback, Audio, Subtitles, Chapters…) re-drew their whole contents on
    every player update (150–800 ms each on the TV); show/hide of the controls re-drew every button
    (300–360 ms). Fixed (0a1acc0): SidePanel renders children only while open or sliding out; controls
    split into a shell (fade, pointerEvents) and a memoized body. Start freeze 2.7 s -> 0.7 s.
  - Still costly at start: first mount of HUD, controls, Resumed card (~0.7 s); the video engine's own
    thread (~7 s CPU over the start) and wifi fill the TV's 4 cores, so JS waits for a CPU as long as it runs.
  - Focus (c9fcfe5, owner OK on the TV): focus is on the prompt's button (Resumed X, Skip intro) when one
    shows, else Play, controls shown or hidden; controls hidden, OK presses the prompt and Up/Down move
    in its card; a prompt timing out hands focus to Play, not Download; no transient mode 'off' on
    show/hide (it dropped pushFront). Loading screen fades on the UI thread at ready (TV only).
  - Audio/Subtitle tabs (234e175): going back to a tab keeps focus on it.
  - Start-up screen on the TV: no timer holds it; it waits for JS ready, 4.7 s after process start
    (first draw at 0.9 s). Next: profile the app's start on the TV and cut what runs.
  - Controls hide after 8 s on the TV, 3 s on phones (`CONTROLS_AUTO_HIDE_MS`).

- **Session 2026-12-14, TV start-up + Discover focus glitch (commits 359b857, 029ab41, 6c3fac3):**
  - Start-up (JS ready) on the TV: 4.7–5.0 s -> 2.4–3.4 s (the TV varies ~1 s between identical
    starts). Found with a Hermes profile from process start to `SplashModule.hide` (temp hooks in
    MainApplication/SplashModule, removed) + atrace. Causes: `VideoCaps.read` (MediaCodecList, ~0.6 s)
    in `GlideNative.getConstants` -> now warmed on a thread at app start, read lazily (`videoCaps()`);
    RN's `UIManager.js` spreads `{...UIManagerImpl}`, firing every view manager's lazy constants
    (~0.6 s) -> `patches/react-native+0.88.0.patch` (patch-package, postinstall) uses a prototype;
    eager packages' view-manager constants (~0.4 s) -> `LazyViewManagers.kt` wraps every package as
    on-demand. Left: ~1 s Android + RN load before the window, ~0.4 s library init, ~0.5 s first Home
    mount. Next speed step, if wanted: a baseline profile.
  - Start logo on the TV: Android 9 shows a still start picture; the morph can only start when our
    window draws (~1 s in) and its first frames stutter (CPU busy). Owner to choose: still play icon on
    Android 9 (recommended) / keep / baseline profile first.
  - Discover glitch (owner's TV): with no key logged, focus went to an empty scroll view at the top, then
    Android moved it into the first Continue watching card; no key, so `rowKey` never called `place()`,
    and `TvSelectedTop` drew over the visible featured hero. Fixed (6c3fac3, second Opus review): rows
    are centred/placed from the focus listener on any entry; Android's own pick on a page (nothing
    focused, or from/to a scroll view, no key, not ours) goes to remembered ?: start ?: top; scroll views
    are never remembered or a fallback. Launch still lands on Home's first folder (log checked). Logcat
    buffer on the TV raised to 4 MB (chatty had dropped 161 app lines at launch).
  - Note: afb2a84 had committed the player diagnostics by mistake; 359b857 also committed
    `trace.ts`/`GlideNativeModule` `jsProfile` so HEAD builds. All go in the clean-up step.

- **Session 2026-12-15, owner's TV bugs (commits a23eeea, 8ec62bc, 46874b3, f5f932f; proxy deployed):**
  - Addon "invalid"/unreachable on TV, fine on phone: the home ISP's DNS refuses some hosts
    (cncverse.dpdns.org; stream host ailok.pe); the phone likely uses Private DNS. 8ec62bc:
    `net/FallbackDns.kt` (system lookup, then DoH JSON 1.1.1.1 / 8.8.8.8 on UnknownHostException,
    10 min cache, `GlideNet` log) on RN's OkHttp factory (fetch, images) and the player (now
    `OkHttpDataSource`, media3-datasource-okhttp 1.11.1; same timeouts, Dalvik User-Agent). Owner:
    cncverse now adds and plays on the TV. Not covered: RNFS downloads, ISPs that answer a fake IP.
    flixnest returned HTML (link sent may not be the full one; ask owner); 192.168.1.33:7000 timed out.
  - Online subtitles listed but never downloaded (phone too): SubDL now answers 403
    `download_token_required` without a key. 46874b3: proxy route `GET /v1/subdl/download?path=`
    downloads with the key (deployed); `subtitleDownloadUrl` points there. Owner OK on the TV.
  - TV ANR on a source switch: focus ping-ponged ~7000 times between the loading screen's Cancel and
    a 0-width ReactTextView. f5f932f (second Opus review): WaitingScreen's focus start is a wrapper
    round Cancel; the focus listener stops steering past 30 moves in 500 ms and logs once
    `focus loop` with a stack (driver still unknown: read that stack if it shows).
  - Telegram Continue watching pill showed the film year (a23eeea): episode + time left only.
  - Reference/real out-of-sync external subtitle (on hold since 2026-12-12): tested on the TV with a
    SubDL file on an HLS stream: listening synced it by itself at 330 s played (+1.1 s, z 6.3), owner
    confirmed in sync. Reference sync itself still untested (HLS has no readable built-in subtitle).
  - TV logcat buffer goes back to 64 KB after a TV restart: `adb logcat -G 4M` again.
  - Not done this session (moved): owner's TV checks of the 2026-12-14 fixes, removing the temp
    diagnostics, code-review high 3725dd1..HEAD, TV start logo choice. Owner: next session profiles
    every page on the TV (lags badly) and fixes everything found.

- **Session 2026-12-15 (later), diagnostics + first lag fixes (commits ffe6700..4b34127; owner walked the TV twice):**
  - Permanent test-build logs (ffe6700), one tag per area in trace.log / logcat GlideTrace: `start`
    (milestones + summary), `screen` (route open to 2nd frame, slow > 300 ms, + `mem`), `keys` (D-pad
    to next frame, only > 100 ms), `jank` (JS stall > 200 ms with screen; main thread > 250 ms),
    `mem` (per screen, onTrimMemory), `addons` (every request: host#tag kind ms bytes status), `img`
    (RN OkHttp slow/failed, includes link-check requests), `thumbs`, `tg`, `smb`, `home`, `rank`
    (pick: top 3 + deciding check; switch from/to), `player` (open timeline, slow panels/controls),
    `focus` (loop, Android's rail pick, text took focus). JS CPU profile from adb, any screen:
    `am broadcast -a com.glide.PROFILE -p com.glide.player.test --ez start true|false` -> files dir
    `profile-*.cpuprofile`. Temp diagnostics removed (player DrawMark/parts/why, per-film jsProfile,
    tv-key/tv-focus lines); TvRemoteModule no longer needs strip-tv-logs.py.
  - Fixed: link tests stop when the title is left (cancelWaiting), oversized playlists not read,
    re-rank notify throttled 1.5 s (dbb9515); film open no longer rescans the library, Telegram chat
    list asked once, failed addons skipped 10 min (5930964); owner's test model (f1eebd6: Play's
    pre-test pick = addons' first the device can play, every playable source tested while the title
    shows, AV1 ruled out on low-memory no-AV1 devices, "N of M sources checked" line); View all draws
    400 dp ahead on TV, Discover first pages 3 at a time, Settings Telegram cache counted after draw
    (1cd4491); TV focus: View all chips -> posters, Home list -> search, online subtitle keeps its tab,
    wheel view gets Search/type chips (2b09872, second Opus review); focus-loop ANR root: a plain
    ReactTextView took focus and its ExploreByTouchHelper re-requested focus recursively -> now made
    unfocusable in the focus listener (4b34127, NOT yet reviewed/installed).
  - Owner's second walk (build 2b09872) still bad: Title page froze ~3.8 s every ~4.3 s (63 stalls,
    179 s blocked): each throttled re-rank of 117 sources costs ~4 s on the TV (describe/buildSources
    regex per source, several consumers each re-rank; checkProgress added another). Dolby Vision+HDR
    (HdHub 29 GB, needs 26 Mbps) auto-picked: owner says the TV supports neither DV nor HDR (VideoCaps
    says HDR yes: wrong for this TV), and the pre-test pick ignores the connection (fit). Index-less
    files still played (Media3 `seekable=false` at first frame, 3 times; the 64 KB check said fine;
    the player marks no-seek only on source_no_ranges). Progress line misplaced: owner wants the top
    "N of M addons answered" kept and a per-quality "N of M checked" on each Recommended row. Wheel
    chips too high, no top padding. Discover once 3.1 s open; one key 10 s (during a freeze).
  - Owner (end of session): considering removing Recommended entirely or refactoring the whole
    recommendation system; it has been a pain. Decide that first next session.
- **Session 2026-12-16, skip fix, link-reader trial, Recommended decided (commits 49f7099, 722cb71, de77c41):**
  - "Index-less" films were often fine: their first MKV SeekHead holds one entry pointing to a second SeekHead at
    the file's end, and only that one lists the Cues; Media3 reads just the first. `MkvIndexSource.kt` rewrites that
    entry in the first 4 KB (49f7099). TV log: Dune Part Two x2 and 22 Jump Street x2 now `seekable=true`
    (false before), seeks and resume landed. Still false: The Odyssey on Telegram (tg 108542296064), cause unknown.
  - Trial (722cb71, test builds, log only): `LinkProbe.kt` + `linkProbe.ts` open up to 20 links a title page with
    Media3's `MetadataRetriever` (media3-inspector), after the old test. 35 links on the TV: working 20 (median
    3.8 s, p90 9.2 s, median 140 KB, max 5 MB), failed 15 (median 0.7 s), 10 MB in all; agreed with the old test on 28
    of the 30 it had judged. Gap: an HLS link not named so fails ("None of the available extractors"); the
    player retries as HLS, the reader must too.
  - Title page still freezes (34 stalls, 57 s, max 7.9 s). PC timing with 117 made-up sources: ~80% of one
    bestSource call is `buildSources`/`describe` (label regex), ~5% `rankSources`. Not profiled on the TV yet.
  - The ANR of 2026-12-15 14:09 was not the focus loop (that had stopped ~35 s before): JS blocked 10 s and
    main thread 5.5 s on the Title page. 4b34127 was reviewed (second Opus) and installed.
  - Telegram Continue watching never updated: React Compiler drops useMemo/useCallback deps the callback doesn't
    read (`history`), so it was computed once; Retry (`attempt`) had the same fault. `'use no memo'` in both
    (de77c41). A scan of src found no other compiled case. TitleScreen is skipped by the compiler (an eslint-disable).
  - Seen, not fixed: Telegram's chat list reloads every few seconds behind the player; 4 s JS freeze as
    Thunderbolts started; addon subtitle requests time out at 10 s.
  - (**Replaced** by `reports/link-check-plan-2026-12-19.md`, then `reports/plan-2026-12-17.md`.)
  - **Recommended: owner's decision (2026-12-16), phone and TV; build this, replacing the scoring and the old link test:**
    1. Read each source's label once (cache by stream); one ranking per change, shared by every consumer.
    2. One row per quality the device supports and the film has: 4K, 2K, 1080p, 720p, SD (this TV: 1080p, 720p, SD).
    3. The reader checks all those qualities in parallel, about one link each, 4 at once in all, 2 per server, in
       addon order. Each row shows its own progress ("3 of 12 checked"); the top keeps "N of M addons answered".
       A wrong label moves the link to its real quality's row.
    4. A quality stops at one working source plus one tested backup. A filled row stays unless its link dies.
    5. Passes = opens, can skip, the TV can play it, fits the connection. Never DV/HDR/AV1 on this TV (VideoCaps
       says HDR yes: wrong here).
    6. Play = the best row; pressed before any row is ready = first suitable source in addon order, fit included.
    7. Checks stop while a video plays. A source that fails: its tested backup at once, then only that quality is
       checked again (untried links only); none left: the next quality down.
    8. Results over 10 min old: re-check only the row's source. The old 64 KB test (linkCheck.ts) goes.
- **Session 2026-12-17, plan re-checked against current sources (no app code changed):** owner asked for
  every decision to be re-validated. Result and the approved order: `reports/plan-2026-12-17.md`. It
  changes the Recommended decision above (ranking order, fewer checks, 2 at once on low memory, length
  and bitrate checks), moves TV focus to react-native-tvos (full refactor approved), and lists the
  Title page, link reader, device check, Telegram and MKV changes. That plan wins where they differ.
- **Session 2026-12-17 (later), plan part 1 built: Title page freezes (commit 0ed2837):** labels read
  once per stream (WeakMap in `buildSources`), `cleanLine`'s size RegExp made once, one ranking per
  (answers, context) shared by Play, the list, link tests and progress (`rankedFor` in play.ts), and a
  small store per `useSources` (answers + ranking context, updates at most every 250 ms, first at once;
  re-ranks on link results, connection, Data saver, Recommended language, play record, only while the
  page shows). TitleScreen and SourceList are compiled again (no eslint-disable, no manual useMemo).
  Trace lines `labels: read N new of M in X ms` and `ranked N sources in X ms` (area rank). Not yet
  measured on the TV: part 7. The ">50 ms" follow-ups wait for that measurement.
  Same day, after the owner's TV try (still laggy, Choose a source slow to open): the trace showed
  ranking 50-110 ms per change but 0.5-1 s blocked (all 138 rows redrawn) and 2.7 s + 6.7 s blocked
  opening the panel (all rows mounted). Fixed in 34abedf: a source keeps its object while its link
  result is unchanged, rows are memoized with one stable press handler, and on TV the list mounts 20
  rows and 20 more as focus nears the end. New trace line `[player] choose a source open N ms slow`.
  Labels cost ~7 ms per source on the TV (once each). Not yet re-measured.
- **Session 2026-12-18, part 1 follow-up + plan part 2 (commits dd8e86c, 9ebd8a7; trial 119b000 on
  branch `tvos-trial`, worktree c:/glide-tvos):** TV trace after 34abedf: Choose a source opens in
  1.1-1.7 s (was 2.7/6.7 s), ranking 13 ms, labels read once; still 0.3-0.7 s blocked per link result
  (page redraw: profile in the TV session). "Choose another source" from the player asked every addon
  again and rebuilt the list from 0 (1.7 s blocked): now a new round only with a notice or answers over
  10 min old, decided once per `sheet.at`. Code review (3725dd1..dd8e86c): six fixed in 9ebd8a7, four
  left for parts 4-6 (plan, "Code review 2026-12-18"). tvos trial: react-native-tvos 0.88.2-0,
  `@react-native/*` 0.88.2, the UIManager patch dropped (tvos ships the same fix); tsc, jest and
  assembleBench pass; not run on a device yet. Focus map for part 8: `reports/focus-map-2026-12-18.md`
  (12 steps, 7 owner questions in its §5). Owner changed the order: tvos trial walk on the TV, then
  part 8, then parts 3-6.
  Later the same day: the first trial crashed at start (`RCTView` view config missing): npm had put a
  second, plain react-native under the tvos package (peer of `@react-native-tvos/virtualized-lists`);
  fixed with `"overrides": { "react-native": "$react-native" }` (fbffc46). Telegram was missing in the
  worktree build because the untracked `.env` (Telegram keys) wasn't there. The ACRA "Glide stopped"
  dialog repeats until "Don't send" is pressed (Back keeps the report). Owner's TV walk passed; merged
  into main by fast-forward; phone check skipped for now. Owner's focus answers are in
  `reports/focus-map-2026-12-18.md` (end).

### Phase 0 — low-memory TV (before Phase 1)

> **History (Phases 0 and 1).** Mostly built, with boxes left unticked; check the code before treating one as to-do. Names and numbers in the dated notes are of their day (`recommended` is now `recommendedPicks`; "5 minutes" and stored failures: see §5). Confirmed not built (2026-12-22), from §12 and Phase 2: marquee titles, `scripts/frame-stats.sh`, local profiles, the Watch Next row.

Plan, causes, scripts and targets: `docs/tv-low-memory.md`. Glide lags on 1 GB TVs, and its
memory gets Stremio killed during "Open with". Do these first.

- [ ] **Session 0.1 — Measure, and the switch.** 1 GB emulator + `scripts/mem-profile.sh`;
  baseline numbers first; automatic low-memory mode (`LowMemory.kt`, shown in Settings › Version);
  clear the image cache on `onTrimMemory`.
- [ ] **Session 0.2 — External playback.** Smaller buffer for local-server links; "{App}
  stopped. Open it again to keep watching." when the sender's server goes; no credits frame
  reading and no thumbnail work while playing on low memory.
- [ ] **Session 0.3 — Browsing on low memory.** One thumbnail decode at a time;
  `useLessMotion()` (no focus grow, springs, fades or blur backdrop); close TDLib when leaving
  Telegram.

### Phase 1 — trust, before addons reach users (4.0.0)

- [ ] **Session 1 — Ranking engine and play record (no UI).** §4.1–4.4 rules as pure functions
  next to `streams.ts`; tag/marker/language/release-group parsing with fixtures; device
  capability query (small native method if none exists; check first); measured-speed store;
  play record fields and outcome rules (§5); local stage-timing log (title opened → first source
  → first frame) behind the existing debug logging. Jest: one test per check and per tie-break,
  "missing label = neutral", last-used gone/failed cases.
  **2026-12-03 part 1:** `describe()` reads source type, CAM/IMAX/10-bit/3D/HDR10+, languages,
  Multi, ready marker, release group, bytes; `rank.ts` has `rankSources` (§4.1–4.2) and
  `recommended` (§3), 26 jest cases. Left: device capability query (plugs into
  `deviceProblem`), measured-speed store, play record storage and outcomes, stage-timing log,
  hooking the ranking into Play/`SourceSheet` (Session 3 shows it).
  **Real-label pass (same day):** 4,600 Torrentio/TorrentsDB labels (11 titles) checked against
  the addons' own markers; 823 kept as `__tests__/addons/fixtures/streams.real-labels.json` with
  answer-key tests + a snapshot. Fixed: screener/TC/R5 as CAM, BDRemux as Remux, plain WEB as
  WEB-DL, subtitle languages not counted as audio, kB/TB sizes and the 💾 size first, odd heights
  and DVD as SD, release groups behind `[site]` tags and not episode titles, bare "download" not a
  marker. **Changed §4.2:** "fits the connection" moved before language and source type (a
  109 GB Remux won on a 25 Mbps link), and until a speed is measured 25 Mbps is assumed
  (`ASSUMED_SPEED`); AI upscales rank as unknown copies. MediaFusion/Comet/Jackettio need a
  configured account to answer: their labels (⚡/⏳ markers) still need a pass with one.
  **Reference pass (2026-12-04):** labels written from Torrentio, Comet, MediaFusion, Jackettio and
  AIOStreams' own label code (public repos; each fixture names its files and licence) plus 424 PTT
  test release names (MIT): `streams.reference-labels.json`, `ptt.release-names.json`,
  `referenceLabels.test.ts`. Fixed: ready/not-ready for every debrid service (`[Putio+]`,
  `[PKP download]`), AIOStreams' 🎫/🎟️ and "❌ Not Ready"; 🌐 is not "multi" (MediaFusion's web
  link) and "Multi Subs" is not multi audio; AIOStreams' subtitle lists (`📝 🇫🇷`, `Subs / 🇫🇷`)
  not audio; film titles ("The Italian Job 1969", "Russian Doll S02E02") and site names not
  languages; underscores as spaces (`[1080p_bd-rip]`); "QHD" 1440p but "qHD" not; "Sprint" not a
  cam copy; CRCs, years, resolutions, "Ep13" not release groups. **Changed:** a release that
  mentions subtitles ("mSubs", "Sub Arabic") counts only languages named in words, not
  Torrentio's flags (they list subtitle languages too): 100 of the 823 real labels lose a
  language guess (neutral), none gains a wrong one. Still unread on purpose: "HD" (720p in one
  AIOStreams format, vague elsewhere), PTT's typo heights ("7200p").
  **2026-12-04 part 2 (`API_LEVEL` 33):** device check — `VideoCaps.kt` (tallest 16:9 picture each
  codec decodes in hardware at 24 fps, Dolby Vision decoder, HDR screen) → `VIDEO_CAPS` →
  `deviceProblem()` in `rank.ts` (4K beyond the decoder, DV-only without a DV decoder; AV1 also via
  dav1d up to 1080p). Speed — the player's `downloadBps` (bytes read ÷ time reading, per play) is
  saved at exit for network addon plays, not loopback; the ranking uses the last 5 plays' average.
  Play record — `playRecord.ts` (own MMKV, `${type}/${metaId}` → newest outcome per source, 30 days,
  20 per title): an error marks the source failed, 5 min played marks it worked. Play on the title
  page now plays `rankSources(...)[0]` with `rankContext(meta)`, else the addon's first source when
  every one is ruled out. Left: "no first frame in 15 s" / "switched within 2 min" as failures
  (with Session 2's fallback), the stage-timing log, ranking in `SourceSheet`/auto-resume (Session 3),
  the user's audio language (no setting yet; language check neutral until then). Not yet checked on a
  device: what `VIDEO_CAPS` reports on the TV (the build starts cleanly with it).
- [x] **Session 2 — Fallback and errors.** §6: multi-hop fallback for films/episodes with
  position kept, status line + Cancel, 15 s no-frame and 10 s too-slow checks, 3-try stop, the
  mid-film buffering prompt, error card order + Details + wording (`PlayerErrorCard.tsx`,
  `playerErrors.ts`). Mock addon gets: dead link, slow link (throttled), not-ready placeholder.
  **2026-12-04 (no native change):** Play on the title page, the sources list and an episode's
  sheet hand the player the ranked rest (`nextSources`; a channel still gets `nextFeed`), up to 5
  carried in memory with each one's own subtitles, size and "4K HEVC" label. The player
  (`VideoPlayerScreen`) hops on an error, not ready, no first frame (`isVideoLoaded`) in 15 s, or
  `tooSlow` 10 s after the first frame (`downloadBps` < size ÷ length × 1.2; unknown size: no
  check); it saves progress first and the next player opens there without the resume prompt.
  Status line `PlayerNotice` "That source didn't work (…). Trying the next one, 2 of 4" + Cancel
  (opens the list). After 3 tries, or none left after a hop, the list opens with "Those sources
  didn't play"; a lone source that's slow or late keeps playing. Mid-film errors keep the card
  (no hop). Play record: every one of those failures, and Cancel / Choose another source /
  Switch within 2 min, mark the source failed. Mid-film prompt "Keeps buffering. Switch to a
  faster source?" (Switch / Not now) after 2 stalls in 5 min or one over 10 s, stalls within 2 s
  of a seek not counted; once a play, gone after 20 s. Switch (`fasterParams`) compares this
  link's speed with the usual one (last plays; none: 25 Mbps): under half means a slow server, so
  another server's copy of the same quality; near the usual, or a second slow server in a row
  (2026-12-22), means the connection, so the best one left that fits the speed, else the smallest. Nothing left: the list. TV: both cards hold the remote (Back
  dismisses the prompt). Error card on addon plays: Choose another source first and focused,
  Retry only where it can help (`retryHelps`: not formats, broken copies, dead links,
  placeholders), code behind Details, "This device can't play this video's format (4K HEVC)",
  link/timeout/network cases each say why; "decoder" gone from the local wording too.
  Mock: `fallback` variant, its own "Fallback tests" row (`gf:` ids, so other mock addons don't
  answer): Dead link, Never starts, Slow link (150 KB/s relay), Three bad sources, Keeps
  buffering (full speed for 30 MB, then 60 KB/s), each above a working 720p. Jest: 8 cases in
  `engine.test.ts`. Not done: fallback for Up next's auto-picked episode (it only knows last
  time's source). Not yet checked on a device: hop timing, the two cards' focus on TV.
  **TV check (2026-12-04, owner's MiTV, bench build, "Try the next source by itself" on; times
  from screenshots about 1 s apart, since release builds drop the `[Addons]` log line):**
  - Dead link: player at ~2 s, "Selected source couldn't be opened" at ~4 s, 5 s countdown, Works
    plays at ~11 s. Never starts: notice ~15 s after the player opens, Works at ~24 s. Three bad
    sources (Play): dead → "isn't ready yet" (~1 s after its player opens) → never answers → the
    list with "Those sources didn't play" at ~32 s, no notice before it. Each notice: the remote
    starts on Play now. The countdown's "1 s" stays 2–3 s while the next player opens (slow TV).
  - Fixed (real bugs): (1) the player's middle buttons were drawn over the centre notice: controls
    now hide while it shows. (2) The 10 s slow check never fired: the player only got a speed when
    a download finished, and a film link is one long download. Native now counts bytes as they
    arrive and time while fetching (`GlidePlayerView` `byteCounter` + `onIsLoadingChanged`,
    `API_LEVEL` 34); the check waits for the first reading (none while paused under Continue
    watching). Slow link after Resume: "too slow for your connection" ~2.4 s later, then Works.
    (3) Resume from Continue watching showed the title page for ~1 s between "Resuming" and the
    player: "Resuming" now stays until the player covers it. (4) "Keeps buffering" appeared over
    the switching notice and took the remote: hidden while a switch is pending.
  - Resume still asks "Continue watching? Resume / Start over" in the player after "Resuming": the
    same prompt every resumed video gets (local too), left as is.
  - Mock: "Keeps buffering" said 400 MB for a 62 MB file read from archive.org at ~1 MB/s, so the
    slow check (rightly, by its label) switched it within 10 s; and 30 MB at full speed was ~5 min
    of it. Now 62 MB and 6 MB fast (~1 min).
  - **Not finished: Keeps buffering.** With the label fixed and the new speed reading, it was still
    switched by the 10 s check ("too slow for your connection", ~5 s after Start over), so the
    corner prompt was never reached. Unknown whether the mock's relay from archive.org is that slow
    or the new reading runs low (connect time counts as fetching). Next: serve the film from the PC
    and log `downloadBps` (a `console.warn` in a bench build) to tell which.
  - Stremio "Open with" run: Stremio killed by the memory killer 21 s in (`docs/tv-low-memory.md` §7).
  - The player is black with nothing on it while a source that never answers waits (15 s): the
    loading line is inside the hidden controls. For the §12.7 design pass.
- [ ] **Session 3 — Sources UI.** §3: Recommended section + why line + quality chips + greyed
  excluded sources with reasons + "3 of 5 answered"/Cancel; title-page Retry and Manage addons;
  presets screen (§4.4). Phone and TV side panel; focus lands on the first Recommended card.
  Plus §12.3.1 loading placeholders (300 ms delay, shape fixes, title page, folder/album/artist
  screens) — folded in here because it is ~150 lines on the screens this session already edits,
  and Discover/title page first reach users in 4.0.0.
- [ ] **Session 4 — Getting in, and accessibility fixes.** (Also §12.6: Discover's empty Spotlight band,
  clipped focus ring, first row off screen.) Discover visible from day one with the
  empty state ("Addons are links that add films, shows or subtitles from services you choose") +
  **Add addon** + Settings switch to hide the tab; the Play-build line in the Add sheet and in
  "No sources" states ("This version plays direct web links. Links that need torrents can't play
  here." — nothing more, no link); Move up/down on phones too; contrast fixes (light warning
  `#C98A12`, light error red, tertiary text on raised grey → ≥4.5:1); 9–10dp text → ≥12dp;
  empty states get a next step ("Nothing in {genre}" → Show all; "Nothing found" → search
  addons); a text cue on spinners when animations are off.
- [ ] **Session 5 — Device check (owner-gated).** The skipped `docs/addons.md` Session 8 list plus:
  2-hour play, 1-hour pause, return from another app (black screen?), big posters, fallback and
  slow-link cases, every addon screen with only the remote, Back returns focus to the same
  poster. Script-driven (logcat `[Addons]`, `uiautomator dump`, key-event log for press counts).
  Record the §10 numbers. Needs the owner present for the TV.

### Phase 2 — match what rivals give free

- [ ] **Session 6 — Player info and controls.** What's-playing line ("4K · Dolby Vision · Atmos
  5.1 · English · from {addon}") + "Ends at 22:41"; confirm position kept on manual source switch;
  brightness control and volume slider in the phone Playback panel (gesture alternatives);
  one spelling of Colour enhancement; remote audio key opens the audio panel.
- [ ] **Session 6b — Motion and moving titles.** §12.3.2–5 and §12.5: frame-stats script and
  baseline first; "Lighter animations" switch (moved here from Session 10; marquee and backdrop need it);
  `MarqueeText` on focused TV titles, the player top bar and the mini player; shared skeleton
  pulse; TV Discover backdrop crossfade last, kept only if the frame targets hold. TV frame runs
  need the owner present.
- [ ] **Session 7 — Subtitles and audio.** §7 auto-sync on addon plays; follow Android's caption
  style on first run (Glide settings override); colour/background + "High visibility" preset
  inside the player's Subtitles panel with preview; add Drop shadow; remember subtitle + audio
  choice per show; second audio language; "forced subtitles only"; audio description
  auto-select when Android's preference is on (`isAudioDescriptionRequested()`, API 33+) and
  track labels like "English – Audio description"; Volume leveler named in plain words
  ("Clearer voices") one press from the audio panel.
- [ ] **Session 8 — Profiles and private play.** Local profiles: separate Continue watching,
  saved list, adult setting; optional PIN; kids profile; new profile **copies addons and
  settings**; master PIN for the owner. Private play switch (next play stays out of history).
  "Saved" separated from Continue watching; Start over / Mark watched / Remove from Continue
  watching on title page and cards via a visible **More** button (not long-press only).
- [ ] **Session 9 — TV and next episode.** Android TV home-screen Continue watching row (Watch
  Next): started after 3% or 2 min (episodes 2 min), publish within 5 s of leaving, one episode
  per show, removed when finished; focus restore to the same poster; 5% safe margins checked;
  next-episode sources fetched during the credits; Random episode button on shows (no repeats
  until all played).
- [ ] **Session 10 — Settings and search.** (Settings part built 2026-12-11, see §9; search not started.) Phone: sticky section chips at the top of Settings;
  TV: sections as a first-level list (two levels max); Addons near the top ("Lighter animations"
  is built in Session 6b; only place it); never override a user's player/setting choice. Search: recent searches on open,
  typo tolerance, next step on "Nothing found". Onboarding cut to one screen; media permission
  asked when first needed.

### Phase 3 — lead

- New-episode badges, an upcoming-episodes list, unwatched counts on show posters.
- Move the whole setup by one QR; export/import to a file (warn: it holds private keys).
- Frame-rate matching that doesn't start paused; passthrough setting per audio format.
- Trailers handed to the YouTube app, never autoplayed by default. Ratings on cards.
- Optional Trakt/Simkl (sign in by code on TV).
- Phone as a remote (browse on phone, play on TV).
- §1.8 deferred speed probes and server-speed memory — only if Session 5 shows the need.
- Live TV channel up/down; poster memory cap.

---

## 10. How we know it worked

Test four groups (3–5 people each): first-time viewer and addon power user, each on a phone and
on a TV with only the remote. Tasks: play a local video from cold start; add an addon from a
copied link (TV: sent from the phone); find a film without its exact name and play it; change
subtitle language and make subtitles bigger; leave mid-episode and resume after restart; recover
from a failed source; with TalkBack on, play/pause and seek 10 s. Count presses from a key-event
log. Scripted checks: contrast over the colour table, Accessibility Scanner per screen,
screenshots at font scale 1.3 and 2.0, a D-pad walk reaching every focusable control.

Targets are proposals from the research, not industry standards:

| Measure | Today (estimate from code) | Target |
|---|---|---|
| Cold start → local video playing | 4–6 taps; 6–12 presses | ≤4 taps; ≤6 presses |
| Copied addon link → first addon video | ~8–9 taps + scroll; 15–25 presses (QR) | ≤6 taps; ≤12 presses, zero characters typed on the remote |
| Resume from Continue watching | 2 taps; 2–5 presses | ≤2 taps; ≤3 presses |
| Switch subtitle in player | 3 taps; 5–9 presses | ≤3 taps; ≤5 presses |
| Recover from a failed source | 2 taps; 2–4 presses | 0 (automatic), status shown within 1 s |
| Beginner finds something to play | not measured | within 90 s |
| Contrast | most pass | all text ≥4.5:1; icons/focus/seek track ≥3:1, both themes |
| Font scale | player capped at 1.3× | nothing clipped at 2.0× |
| TV reachability | untested | 100% reachable; focus always visible; Back never loops |
| Stability | untested with addons | no crash/black screen over 2-hour plays, 1-hour pause, return from another app |
| Unaided success | not measured | ≥4 in 5 beginners finish every task |

---

## 11. Open questions (agent: proceed with the recommendation unless the owner says otherwise)

> **Answered by later decisions** (presets were dropped in favour of Data saver). Kept for the record.

1. Default preset — **Best quality** (recommended; device and connection checks keep it safe) or
   Balanced?
2. Size cap for Balanced — **~10 GB per film** (recommended), scaled by runtime for episodes.
3. How many fallback hops before opening the list — **3** (recommended).
4. Kids profile in Session 8 or later — **Session 8** (recommended; Stremio still charges for it).

---

## 12. Polish: loading, motion and moving titles

Owner's ask (2026-12-03): Stremio and Nuvio feel polished — moving titles, smoother motion,
loading placeholders. Rule from the research: **speed beats beauty** (Arctic Fuse 2 lost to the
plainer, smoother AF3; NuvioTV 1.1.0 praised for fixing lag; a Nuvio Play review asks for a
"lighten animations" toggle — `best_in_class_ui_patterns.md`, `gap_fill_reviews_x_wishlists.md`).
Nothing here may cost list scroll smoothness.

### 12.1 What Glide has today (code at `2b6eeba`)

Placeholders exist; the owner rarely sees them. `Skeleton.tsx` (`SkeletonList`, opacity pulse
1→0.5 every 900 ms, still when "Remove animations" is on, L79–89) and `SkeletonRow` in
`components/addons/Posters.tsx:113` (6 grey tiles, same pulse). **No show delay anywhere**, so a
fast load flashes grey for a few frames.

| Screen | Loading state | Does a user see it? |
|---|---|---|
| Home (folders) | `SkeletonList` under the header — `FoldersScreen.tsx:239-245` | Cold start only, during the MediaStore scan; the library is cached in memory 5 min (`MediaService.ts:92`), so revisits are instant. A short scan shows mostly-still grey blocks for a moment. |
| Recents | none; instant from the history store | — |
| Music | `SkeletonList` per tab — `MusicScreen.tsx:635-643` | Same as Home (first scan per run). |
| Folder opened | full-screen spinner, **header missing** until loaded — `AlbumVideosScreen.tsx:132-133` | Yes on the first open of a big folder; later opens hit `albumVideosCache`. |
| Album / Artist / Recent music | full-screen spinner — `AlbumDetailScreen.tsx:183`, `ArtistDetailScreen.tsx:208`, `RecentMusicList.tsx:65` | Briefly. |
| Discover | `SkeletonRow` per row while its catalogue loads — `DiscoverScreen.tsx:117`; one row while addons unlock (`:167`) | Phone and TV alike. First visit per app run only (catalogues cached in memory, `AddonService.ts:24`), and addons aren't released — **no real user has seen it**. Row bones lack the name/year lines under the tiles. |
| See all | one horizontal `SkeletonRow` for a 3/6-column grid — `CatalogScreen.tsx:92` | Wrong shape: the grid jumps in. |
| Discover search | `SkeletonRow` per addon row — `DiscoverSearchScreen.tsx:132` | Yes, per search. |
| Title page | bare spinner at `TitleScreen.tsx:140` **only without a preview — both entry points pass one** (`Posters.tsx:28`, `play.ts:184`), so it is never seen | What users see: the preview's poster and name at once, a spinner in Play (`:210`), then description, cast and the whole episode list pop in and push the page down. The gap is the jump, not a spinner. |
| Source list | "Asking your addons" / "{addon} · Looking for sources" rows + spinner — `SourceSheet.tsx:108-110` | Good: text, per addon. §3 adds "3 of 5 answered". |
| Search (local) | "Preparing search" spinner — `SearchScreen.tsx:151` | First open per run. Has text; keep. |
| Network | "Searching…" row + spinner (`NetworkScreen.tsx:88`); `Loader` (`:268`, `:394`) | Yes. Has text; keep. |
| Telegram | `Loader` — `TelegramScreen.tsx:79, 538, 713, 735` | Yes (network). |
| Addon settings | none; local store | — |

So the earlier audit is half right: Discover does show skeleton rows (unreleased); the title page
does not show "only a spinner" in practice.

Motion today:

- Screens: stack `slide_from_right` 220 ms (`RootNavigator.tsx:518-519`), tabs `fade` (`:331`),
  phone and TV alike; native stack, off the JS thread. Fine.
- TV focus: every `Touchable` gets a 3 dp accent ring and, for cards/buttons, scale **1.05** over
  120 ms (`ui/index.tsx:110-126`, `theme.ts:25`). Nuvio: 1.02 over 180 ms.
- List items: no enter animations anywhere. Keep it that way.
- Images: React Native `Image`, Android's default 300 ms fade-in on load.
- TV Discover Spotlight (`DiscoverScreen.tsx:179`): text only, swaps instantly on focus.
- Titles are always cut with "…": `PosterCard` name 1 line (`Posters.tsx:84`), `VideoRow` 2 lines
  in lists / 1 in grid (`VideoRow.tsx:234, 268`), player top bar 1 line
  (`PlayerControls.tsx:658`), mini player 1 line (`MiniPlayer.tsx:200, 272`). No marquee.
- Reduced motion: Reanimated defaults honour "Remove animations" (`glide_a11y_audit.md` §6);
  `useReducedMotion()` reads the **system** setting only. No in-app switch.

### 12.2 Nuvio and Stremio

- **NuvioTV**: `FocusMarqueeText.kt` — Compose `basicMarquee(iterations = 3, velocity = 45.dp)`
  only while the card is focused (default ~1.2 s start delay), else "…"; on content cards, grid
  cards, episodes, Continue watching, settings rows. Shimmer: one gradient band, 2.4 s linear
  sweep (`Shimmer.kt`). Focus scale 1.02, focus 180 ms, hero 450 ms, image crossfades
  (`MotionFocusTokens.kt`). `ContentCard.kt`: "Only pay the animation cost on the card that is
  actually focused" — unfocused cards hold no animation state.
- **NuvioMobile**: one shared skeleton clock for every bone on screen, running only while a bone
  is mounted (`core/ui/Shimmer.kt`); `HomeSkeletonLoading.kt`.
- Lag: NuvioTV was "laggy the past few updates" until 1.1.0; a Play review asks for a toggle to
  lighten animations on Android TV. Stremio not checked (GitHub search limit hit; Nuvio covers
  the patterns the owner named).

### 12.3 Decisions

1. **Placeholders (Session 3).** Keep the **pulse, not a shimmer sweep**: one opacity on one view
   per list is the cheapest thing that reads as loading; a sweep needs a gradient mask (new
   dependency or Skia) and an offscreen layer every frame on weak boxes, and the evidence doesn't
   favour it (`hci_mobile_media.md`: skeleton-vs-spinner results conflict).
   - **Show delay 300 ms** from mount, kept with animations off too (a delay is not motion:
     `withDelay(300, …, ReduceMotion.Never)` or a timer). Before it: header and background only.
     Bones then fade in over 120 ms. Data before 300 ms → nothing flashes. This refines §2's
     "waits under 1 s show nothing": that rule is for spinners and status lines; a page
     placeholder appears at 300 ms because a blank page longer than that reads as broken.
   - Bones match the final layout: two caption lines under `SkeletonRow` tiles; See all gets a
     grid (`COLUMNS` × 3 rows of the `PosterCard` shape); Discover's addons-unlocking state shows
     3 rows with header bones.
   - Title page while details load: info-line bone + 3 description-line bones (100/92/60%) in
     the space the text will take; series: 4 episode-row bones (`THUMB_W` 16:9 + two lines)
     under "Episodes". Nothing above the episode list may shift when details arrive.
   - Folder opened: `SkeletonList kind={grid ? 'videoCard' : 'video'}` under the real header
     (both shapes already exist in `Skeleton.tsx`, unused). Album, artist, recent music:
     `kind="track"`. Keep spinners with text for local Search, Network, Telegram, the source list
     and the Play button (single modules or unknown waits).
2. **Moving titles (Session 6b).** One shared primitive, `MarqueeText` in `src/components/ui`.
   - Moves only when the text is cut off **and** active: on TV the focused card/row; on phone and
     TV the player top-bar title when the controls appear, and the mini player title when the
     track changes. **Never in phone lists**; never more than one moving title on screen.
   - Starts **1 s** after becoming active; **one pass** (Nuvio does 3): slides left until the end
     shows, holds 1 s, fades back to the start, stops with "…" again. Speed 36 dp/s, raised so
     the pass is ≤ **5 s** (WCAG 2.2.2 then needs no pause control; moving focus stops it
     anyway). Blur or controls hiding → stop at once, back to the start.
   - Off when "Remove animations" or "Lighter animations" is on: plain "…" (the full name is in
     the accessibility label, the TV Spotlight and the title page).
   - TV places: `PosterCard` name (Discover, See all, search, Continue watching), `VideoRow` grid
     title, folder grid card name. Not: Settings rows, source rows (they wrap), episode titles
     (2 lines).
   - Cost: `translateX` on the UI thread, only on the focused item; unfocused items render a
     plain `Text` with no animation state (Nuvio's rule). Natural text width measured once, on
     first activation.
3. **Transitions.** Keep stack slide 220 ms and tab fade. Keep TV focus scale 1.05 / 120 ms and
   the ring (1.02 is too subtle at 10 ft on Glide's smaller tiles). No list enter animations, no
   shared-element poster→title transition (cost and list-recycling glitches for little gain).
4. **TV Discover backdrop (Session 6b, last, optional).** The Spotlight gets the focused item's
   `background ?? poster` on the right 62% with the title page's two gradients (same look as
   `TitleScreen.tsx:178-183`). It changes only after focus rests **350 ms** (no decoding while
   the D-pad flies); the new image fades in over 250 ms on load over the old one, then the old is
   dropped. Downscaled (`resizeMethod="resize"`). Spotlight text stays instant. Lighter
   animations → instant swap. **Ship only if the §12.5 targets hold with it on**; else drop it.
5. **"Lighter animations" switch (built in 6b; Session 10 places it in Settings).** Default off.
   On, it equals system "Remove animations" plus: no TV focus grow (ring stays), stack and tab
   `animation: 'none'`, image `fadeDuration={0}`, no marquee, no backdrop, still bones. Wire it
   once: `<ReducedMotionConfig mode={ReduceMotion.Always} />` at the root when on (Reanimated 4),
   and one hook `useLessMotion()` = system setting || switch, replacing the direct
   `useReducedMotion()` calls (`Skeleton.tsx:80`, `DoubleTapRipple.tsx:42, 107`,
   `VideoHUD.tsx:90`). Player feedback that opts out with `ReduceMotion.Never` stays.

### 12.4 Where in code

- `src/components/Skeleton.tsx`: delay + fade-in on the container; one shared pulse clock
  (module-level `makeMutable`, started by the first mounted bone, cancelled by the last) so rows
  pulse together; `SkeletonRow` uses it.
- `components/addons/Posters.tsx` (`SkeletonRow`; `PosterCard` focus state → `MarqueeText`),
  `CatalogScreen.tsx`, `DiscoverScreen.tsx` (skeleton; Spotlight backdrop), `TitleScreen.tsx`,
  `AlbumVideosScreen.tsx`, `AlbumDetailScreen.tsx`, `ArtistDetailScreen.tsx`,
  `RecentMusicList.tsx`.
- `src/components/ui/index.tsx`: `MarqueeText`; `Touchable` reads `useLessMotion()` for grow.
- `VideoRow.tsx`, the folder grid card in `FoldersScreen.tsx`, `PlayerControls.tsx:658`,
  `MiniPlayer.tsx:200, 272`.
- `RootNavigator.tsx` (animation `none` when lighter), app root (`ReducedMotionConfig`), pref
  `ui.lighterAnimations` via `usePref`.
- Pure helper `marqueePlan(textWidth, boxWidth)` → `{ moves, distance, durationMs, delayMs }`.

### 12.5 How to verify (by script)

> `scripts/frame-stats.sh` was never written.

- Jest: `marqueePlan` table (fits → no move; long → duration ≤ 5000; delay 1000); skeleton delay
  with Reanimated's jest utils (`withReanimatedTimer`, `getAnimatedStyle`): opacity 0 at 299 ms,
  shown after 300 ms, also with reduce motion on; `useLessMotion` truth table.
- Frame stats: new `scripts/frame-stats.sh <scenario>` on the **release bench build**
  (`com.glide.player.test`, "Glide Test"; debug builds jank anyway):
  `adb shell dumpsys gfxinfo com.glide.player.test reset` → scripted input → `adb shell dumpsys
  gfxinfo com.glide.player.test` → print janky-frame %, 90th and 95th percentile. Scenarios: TV —
  40× `KEYCODE_DPAD_RIGHT` at 150 ms along a Discover row, then 10× `DPAD_DOWN`, same on the Home
  grid; phone — 10 `input swipe` flings on Home, Recents, Discover.
- Targets on the weakest TV box at hand and a low-end phone: **janky frames ≤ 5%, 90th
  percentile ≤ 16 ms**, and no more than **1 point worse** than the baseline taken at the start
  of Session 6b. Run with Lighter animations off and on. A feature that breaks this is cut, not
  tuned past the session.
- `uiautomator dump`: one "Loading" progress node per skeleton, none before 300 ms on a cached
  load. TV runs need the owner present (no Glide on the owner's TV over adb otherwise).

### 12.7 Broader design pass (owner's review on the TV, 2026-12-04) — its own session, before 4.0.0

The owner's verdict after seeing Session 2's build on the TV: the addon screens read as
unfinished, and the wording reads as machine-written. One design session fixes these together
(after Session 3's ranking UI lands or folded into it), with screenshots on the TV before and after:

- **Discover search button**: neither place worked. The full-width bar cut its focus ring and
  pushed the rows down; beside the title the remote couldn't reach it; a small button at the left
  above the rows looks out of place. Needs a real design: e.g. search as the first item of the side
  rail on TV, or a top bar that the remote enters with Up from any row.
- **Source selection (title page "Sources", the sheet, the TV side panel)**: plain grey rows, size
  shown twice ("1080p · 1.4 GB" and "💾 1.4 GB"), half-width on TV, no sign of which source is best.
  Session 3's Recommended + quality chips + why line, designed properly, not bolted on.
- **Search screen**: "Type at least 2 letters to search your addons and this TV" makes people
  count letters. Search from the first letter (or show recent searches and suggestions), and say
  nothing until there is something to say.
- **Wording everywhere**: owner's word: "AI slop". Strings like "Selected source isn't ready yet",
  "Playing the next best source in 5 s (source 2 of 3)", "Finding the source you watched it with",
  "Its server turned Glide away", empty states that explain themselves. Rules for the pass: shortest
  words that say it, no explaining the mechanism, no "Glide …" as a subject, match what Netflix /
  Google TV / Stremio say in the same spot. Audit every addon-area and player string in one list
  and have the owner approve it before it ships.
- Already recorded and still open: §12.6 (Discover layout), the clipped focus ring check on the
  other TV lists, the player notices' look (centre waiting screen, corner prompt) judged on the TV.

### 12.8 The approved design board (owner, 2026-12-04) — build exactly this

> **Spec, with later changes.** The dated "Built" and "check" notes under the parts are a log: the 64 KB link test, speed tests and their functions, the "50%" and "70%" fit and Data saver "on by default" are gone. Fit is 100% of the usual speed, Data saver starts off; link checking: `reports/link-check-plan-2026-12-19.md`, then `reports/plan-2026-12-17.md`.

Board: https://claude.ai/artifact/N7PGTTCMgwBaGLYAAHnpzq (Claude Design canvas; open to anyone with the link on 2026-12-22;
open the page named for each part, its grey note lists the rules). TV boards are 960×540 dp, phone
390 wide (landscape player 844×390). Pictures are Blender open movies (CC BY), stand-ins for real
artwork. The owner approved every page, and the wording list (page 5) on 2026-12-22, but is still
unsure about a few of its entries (which ones is not recorded): use the board's strings, and ask
about the doubtful ones before 4.0.0.

**Rules that cover every part**
- **TV focus, no outline** (replaces the 3 dp ring): the focused button, chip or list row turns
  solid white with black text, grows ~6% and lifts with a soft shadow; nothing else on screen is
  white, so primary buttons (Play) are grey until focused and a selected chip is grey with bold
  text. As built, list rows turn white but don't grow or lift, and rows in Settings get a light fill.
  Pictures (posters, episode stills): the focused one grows 12% (`ui/focus.ts`), while the
  other pictures in picture rows darken under a black layer drawn natively (`TvRemoteModule.kt`), its title turns bold. One change in `Touchable` / the `ui` primitives.
- **Tabs that change what is below** (owner, 2026-12-22; board "Glide TV polish"): names side by side with one short line
  under the chosen one, which slides (`LineTabs`). It replaces the chips there; things you press stay buttons and
  chips. Only Discover's Search and the side menu turn the line into a white pill. Player and app panels share one
  grey (`panel` in `colors.ts`).
- **TV pages**: full-bleed backdrop (right ~80% of the screen) fading to black on the left and
  bottom; title 44 dp bold, a details line, plot (2–3 lines), then the buttons. No boxed picture.
- **The Resume button** (the series page's, used everywhere a video can continue): one white pill;
  a progress ring round the play icon; "Resume" with where you are under it ("S1 E2 · 6 min
  left", "9 min left · from 6:12"). Not started: plain Play.
- **Watched**: picture in grey with a large white tick in the middle and a full bar; "Watched"
  bold in the details line.
- **Wording**: short, neutral product words (Netflix / Google TV), titles name the problem, the
  second line says what to do; no "Glide" as subject; reasons in grey, never amber.

**Build order (one session each)**
1. **Focus style + side rail** (pages 1, 3). Rail collapsed: icons over the picture on a dark
   fade, a short white line under the current page; Search first, then Home, Recents, Discover,
   Network, Telegram, Settings at the bottom. Left opens it over the page (260 dp, labels, page
   dimmed); focused item white, current page a dot. Rail Search opens Discover's search when
   addons are set up, else video search.
   **Built 2026-12-04 (`27593eb`); waiting for the TV and phone check.** How it was done:
   `Touchable`'s `tvFocus` (`fill` default, `picture`, `none`; pure parts in `ui/focus.ts`, jest
   `tvFocus.test.ts`). A function child gets `tvFocused` to switch its text to `focusColors()`
   (accent fill = white on dark, `onPrimary` text, new `onPrimaryMuted` for captions). Pictures:
   posters, the video and folder grid cards, the Continue card, subtitle colour swatches; only
   `PictureRow` (Discover's poster rows) dims the rest; grids just grow. Rows (`stateLayer`) and
   `scaleTo={1}` items turn white without growing: they span their list, which would clip a grow.
   TV primary buttons, selected chips and the chosen Segmented option are grey until focused. The
   three search fields turn white when focused. TV onboarding uses the shared `Button`. Phones and
   **the player keep the old ring** (everything `onPlayer`), so the player is untouched. The rail
   always uses the dark colours (it sits on a black fade) and keeps its 80 dp slot: pages still
   start at 128 dp as on the board. Not done: list rows don't grow ~6% (clipping, above).
   **First TV check (owner, 2026-12-04, TV now at 192.168.1.35):** the black fade hid the rail on
   plain pages, so the rail is now a solid strip in the Settings cards' grey (#121214, owner's pick
   after #1C1C1F and #161618 felt too strong), open as a 260 dp panel of it over the dimmed page;
   board updated (new "TV · Home" frame on page 3). Fixed: rail icons clipped, the fade greying the
   page, the open panel covering its own items (elevation), Discover's Search cut off at open (the
   band above the rows is one plot line now; part 6 redoes it). Still to check: a phone, frame numbers.
2. **Sources (Session 3)** (page 1). TV film page; "Choose a source" side panel: Recommended ×3,
   then one filter chip row ("All addons ▾", then the qualities with counts), then every
   source in one list, the addon named on each row's grey line (changed 2026-12-09). **One row layout everywhere**: quality in a
   fixed left column; features ("HDR · 5.1 · WEB-DL") over "addon · size" in the middle; on the
   right the reason as plain text with a small icon (★ Best quality, Last used, Fastest start) or
   the size. Flat list with thin inset dividers: no boxed rows, no outlined badges, no tag pills.
   Unplayable sources dimmed, the reason in place of the file name ("Not ready yet", "Sharper
   than this screen shows", "Dolby Vision not supported"). Loading: "2 of 4 addons answered" +
   Stop, placeholder rows, "Not answering · Retry". Phone: the same rows inline on the film page
   and in the episode sheet.
   **Built 2026-12-04; waiting for the TV and phone check.** How it was done: pure
   `sourcesView()` / `recommendedPicks()` / `features()` / `playLine()` in `play.ts` (jest in
   `play.test.ts`) replace `sheetView` and the per-addon chips. Recommended: the top-ranked source
   (Best quality, or Last used when it is last time's), last time's, the smallest at 720p or better
   when smaller than the first (Fastest start), then other levels' best (size on the right); none
   while addons answer (two placeholder rows after 300 ms) or with under 3 playable. Tabs: levels
   with sources, counts include dimmed ones; they filter the addon list only. Dimmed = §4.1's
   exclusions, still playable. Stop aborts the asks; unanswered addons become "Not answering ·
   Retry". Channels keep a plain list (no Recommended, no tabs). TV film page: `TitleScreen`'s
   `IS_TV && film && !channel` branch; the panel is `SourceSheet` with the page's own `sources`
   (no second ask, nothing auto-plays), opened by Sources or by the player sending back a notice.
   The series page on TV is unchanged until part 3. Parser: "DDP5.1"/"AAC5.1" now read as 5.1.
   Not done: "Didn't play" dimming (the play record keeps failures 30 days by bingeGroup: too
   broad to dim on); the phone film page header (Save top right, line under Play) stays as before.
   **Owner's check (2026-12-04), root causes fixed:** (1) the "too slow, playing the next source"
   notice came up on films playing fine: the 10 s speed reading still carries the link's setup and
   reads low, and it also marked good sources failed. It now only logs; switching for speed is left
   to real stalls (Keeps buffering). The play record moved to a new store (v2) to drop those false
   failures. (2) Ranking put quality first, so a source that failed here or that the connection
   can't carry (size ÷ length vs measured speed) still topped its level: those now sort below every
   level, quality decides among the rest; unknown length counts as 120 min (film) / 45 (episode).
   (3) No 4K above the screen: cap is max(screen, 1080p), so 1080p/1440p phones get no 4K.
   (4) Recommended: the top-ranked, then one per lower level ("Best quality", or "Best for your
   connection" when a sharper one was passed over); shown from the first answer, not after all.
   (5) **Last played** is its own section above Recommended, never inside it. (6) The switch notice
   names the next source ("Playing 1080p · Torrentio · 2.1 GB in 5 s"). Not done: probing a link
   before recommending it (a request to a debrid link can start its download).
   **Second check (owner): picks still unreliable, Wi-Fi and mobile data the same.** Causes: no
   connection type at all (one speed average for every network), "bigger is better" as a tie-break,
   fitting at 80% of the speed, unknown sizes counted as fitting. Now: native `network()` (kind +
   metered, API level 36); speeds kept per kind (unmeasured: 25 Mbps Wi-Fi, 8 Mbps mobile); a
   source fits at ≤ 50% of the speed; known-to-fit, then unknown size, then too heavy (lighter
   first); within a level: worked here, cached on the debrid server (⚡/RD+), language, type, HDR,
   then the addon's own order; size is no longer a tie-break. **Data saver** (Addons settings, on by
   default; also a Turn off/on line in the source list on mobile data): on mobile data or a
   metered network, sources above 720p or ~1.5 GB an hour are dimmed "Too much data for Data saver".
   **Third check (owner): undone and redone — the board is the truth.** The inline Data saver line
   crowded the list; the connection was read once; a 720p cap isn't what Data saver means; dim
   reasons were developer notes. Now: **Data saver** only in Addons settings ("Data saver — On
   mobile data, choose the smallest file at each quality."): smallest first within each quality,
   nothing hidden. **Live connection**: native `GlideNetwork` event + `useNetwork()`; the title page
   re-ranks on a change. **Screen**: sharper than the screen (1080p always allowed) ranks after the
   rest, never dimmed. **Link check** (`linkCheck.ts`): the top 3 ranked links get a one-byte
   request as they rank; dead, a web page or a clip under 20 MB → last and dimmed "Source
   unavailable"; the real size (Content-Range) replaces the label's. Not-ready links are never
   requested. Recommended: top ("Best quality"), one per lower quality, the smallest of those
   "Fastest start"; only trusted sources (no failure, no dead link). **Words: the board's** (page 5
   list, frames win where they differ), owner's change "Theatrical print" for CAM copies. **Error
   card on addon plays = board page 2** (pulled forward from part 4): icon, title, line, "Try
   instead" with the next source and its own Play, All sources / Close, Details shows the code.
   **Fourth check (owner, 2026-12-04; fixed 2026-12-05):** (1) a failed source fell back to the top
   of the ranking (a 720p to a 1080p): `nextSources()` now puts the trusted ones at the failed
   quality first. (2) A later addon's sources were stuck below the first's: only the top 3 links
   were checked, and sources without a size rank below known fits, so they never reached the top 3
   to be checked; `linksToCheck()` now ranks unknown sizes as fitting. And a link check that timed
   out (6 s; debrid links resolve slowly) counted as dead: now unknown. (3) **Data saver** (board
   frames "Phone · … Data saver", approved): shown only while saving data (on, and mobile data or a
   metered network) the top pick it changed reads "Smallest 1080p"; Addons settings adds "In use now:
   mobile data" / "Not in use on Wi-Fi". Redone after the owner's review (board v4, approved):
   a small "Data saver" switch is always at the list's top right (count under the heading), its
   knob Android's Data Saver icon (Material Symbols, Apache 2.0: broken ring off, ring + plus on);
   tap/OK switches it, a snackbar confirms; TV focus still starts on the first source.
   **Fifth check (owner, 2026-12-05; Dune: Part Two, HDHub + PenguPlay, every link tested by
   script):** the top pick on mobile data was a Hindi-only dub; working HLS links read as dead (a
   playlist is under 20 MB); PenguPlay labels five 1080p H.264 web copies "Blu-ray HEVC" and one
   1080p file "4K"; one file sits on several servers at 1 to 31 Mbps; HDHub's dead and download-page
   links looked normal. Now: the link check reads the file's first 64 KB (`mkv.ts`): a Matroska
   track list gives the real quality (width counts: 1920×800 is 1080p), codec, HDR/Dolby Vision
   and audio languages, which replace the label's (`withFacts()`; a label wrong on quality or codec
   loses its Blu-ray/WEB-DL too). HLS/DASH indexes play; 429/503 is unknown. Every link is checked,
   4 at a time, best first (Data saver on mobile data: the top 3). The user's audio language (the
   player's setting, else the phone's) now ranks before quality; a link that didn't answer in
   6 s goes after those that did at its quality; a failed or slow source falls back to the same
   file (size within 2%) on another server first.
   **Sixth check (owner, 2026-12-05):** Recommended's 1080p (PenguPlay, 5.32 GB) never started while
   HDHub's 8.72 GB started at once; picks didn't follow Wi-Fi/mobile changes; some "Source
   unavailable" played. Causes: the check only asked whether a link answered, not how soon video
   came (that PenguPlay link is an HLS stream whose first piece arrives after 8-10 s; the player
   gives up at 15 s); 85 checks at once made servers refuse (one refusal = dead); results were
   shared across connections; a server that ignored Range on a 700 KB playlist read as dead. Now
   the check is the player's own path: same headers, HLS master → sharpest variant → first piece
   (quality and codec from the master), DASH manifest = playable; `startMs` = time to first video;
   15 s limit (the player's); 403/429/5xx asked once more after 2 s (429/5xx twice = unknown); 4 at
   a time, 2 per server; results kept per connection kind. Ranking: a source tried and slow (over
   5 s, or no video in 15 s) goes after every other; within a quality, quick before untried.
   **Recommended for this device** (owner's words) = up to 3 sources tried and quick, best first,
   one copy per file; reason labels (Best quality, Fastest start, Smallest) removed. Measured on
   Dune's 85 sources against ffmpeg playing each with its headers: 54 of 55 "quick" play, 0 "dead"
   play, undecided ones are listed but never recommended.
   **Seventh check (owner, 2026-12-05):** Recommended showed only SD/720p: speed outranked
   quality. Now quality comes first (as AIOStreams/Torrentio/Comet sort); speed is a filter: a
   source that starts after 10 s goes after the rest, and a 1 MB speed test of the top 3 quick ones
   (`measureSpeed`) must carry the film's bitrate at 70%. MP4 files' real size/codec/audio are read
   too (`readMp4`; MovieBox labels are often wrong). Research harness (not committed:
   `__tests__/zz-corpus-tmp.test.ts`, results and `score.js` in `research_notes/corpus/`) runs 31
   titles × 10 free addons (HDHub, PenguPlay, Flix-Streams free, BXStreams, FenixFlix, Hyper,
   Stravo II, Raghav, StreamX, Stremy) against ffmpeg. First finding, fixed in the player
   (`AddonSource.Checked`): PenguPlay `/play` links redirect twice (~6 s); the player re-followed
   them on every seek, so an MKV needing its index at the end took ~45 s and failed. It now
   remembers where a link lands (forgotten if that stops answering).
   Findings from the first 16 titles (2026-12-05), fixed: (a) an MP4's audio tracks start
   megabytes in (after the video track's sample tables), so `readMp4` never saw a language:
   Hindi-only "Original Audio" copies (Stravo, Hyper, MovieBox) topped English lists. Now one 4 KB
   read per track at its own place (`readMp4At`, at most 4). (b) Language came before quality
   with "unlabeled" counting as a match: for a film no source is known to have in the user's
   language (Kalki: all Hindi/Telugu), unlabeled 480p copies beat labeled 1080p ones and used up
   the 8 speed tests. Now language sorts first only when some source is known to be in the
   user's language; otherwise it breaks ties within a quality. Not app faults: the 1 MB speed test
   and mid-film reads disagree both ways (6.8 MB/s tested, 0.13 read later) — free hosts change
   speed by the minute, so mid-film switching (§6) is the guard, not a longer test; The Odyssey's
   85 "dead" PenguPlay links were a PenguPlay outage; 4 titles where ffmpeg failed on every source
   were the harness being refused (re-run with 3 plays and 2 mid-film reads at once). Stravo can
   answer with the wrong film ("Rio 2" for Interstellar): not detected yet.
   Overnight run (2026-12-06): the phone lost its connection at 02:05, so the last 4 titles of
   `corpus.js` and all 9 of `corpus2.js` saved empty answers; both scripts now wait (2 min, up to
   3 h) when no addon answers, and were restarted at 11:55. Scored with the current code (27
   titles): one app fault, fixed: a file read as Hindi + Tamil counted as "multi audio", which
   matched English, so Leo's Hindi/Tamil copies beat a copy with English audio (`withFacts`: the
   file's own tracks are the whole list). Not app faults: Kalki, Jawan, Pushpa 2 have no English
   copy (the film's own wins, as meant); Dune's 9 GB copies were all too slow mid-film on every
   server; Yellowjackets (PenguPlay refused every link within 0.1 s) and Resident Evil (host timed
   out) were server trouble while the harness ran.
   **Recommended language** (owner, 2026-12-05; board, Sources page, approved): Settings › Addons,
   above Data saver, opens a list (TV: side panel). Any (default) = no language rule, never the
   phone's language (that put English copies of a Hindi film first); quality and speed decide, so
   a film's own copies win. Any other language ranks first. The player's audio language setting no
   longer affects which sources are recommended. Built; not yet seen on a phone or the TV.
   **Next (owner, 2026-12-05):** link tests and speed tests are reused for 10 minutes, so the
   Sources list needs a way to test again now. Board (2026-12-06, owner: "a subtle button only"):
   a small grey refresh icon beside Data saver, no label, phone and TV alike; it forgets this
   title's tests, asks the addons again and shows the usual searching state. Approved and built
   2026-12-06 (`forgetLinks`, `useSources().refresh`); not yet seen on a phone or the TV.
   **Owner's phone check 2026-12-06:** Recommended showed placeholders, then vanished (Dune, 121
   sources). Not the ranking (the same sources on a PC give 3 picks): speed tests were queued
   behind every link check (121, 4 at a time), so Recommended waited minutes, and its placeholders
   hid once the addons answered. Fixed: speed tests go ahead of waiting checks; placeholders stay
   while tests run (`LinkChecks.busy`). Seen on the owner's phone 2026-12-06 (Dune, mobile data):
   placeholders, then 1 and 2 picks; the refresh icon clears, searches and fills again.
   Research run finished 2026-12-06 (all 40 titles in `research_notes/corpus/`). One app fault,
   fixed: addons list one file under several links (HDHub's `?download` and PenguPlay's plain
   PixelDrain link), and each was speed-tested: 20 of 190 tests repeated a file (4 of 8 on
   Everything Everywhere). Now one test per file (`fileOf`, `linksToMeasure`); its copies share
   the result (`checkedLinks`). Not app faults: Everything Everywhere's other tests read 0 because
   the harness ran 8 at once against PixelDrain (the app runs 2 per server; the same links read
   1 MB in 1-3 s later); Top Gun Maverick, Primer, Attack on Titan, Squid Game, The Office and
   Panchayat ran after the phone's connection failed (from ~14:00 every check and play failed) and
   need a re-run; Avatar's BXStreams pick failed to play (BX links fail about 1 in 6 either way)
   and Raghav answered Avatar and Parasite with anime streams (wrong-film answers, not detected
   yet); Parasite has no quick English copy, so its own Korean copies win; Tulsa King and Game of
   Thrones: HDHub's server slowed mid-episode. Phone changes undone (Termux all-files access,
   battery exemption, background-process limit back to standard).
   **Recommended, one per quality (owner, 2026-12-06):** three 1080p copies (or 1080p, 1080p, 720p)
   changed with every speed test. Now one pick per quality, best first, up to 3 (1080p, 720p, SD):
   the best-ranked copy at that quality that started in time; one that fits the connection first,
   one measured too slow only when no other copy at that quality starts (the player's messages
   move on if it fails); sharper than the screen last; a Recommended language leaves out copies
   known to be in another. Link checks and speed tests go to each quality's pick first. Corpus:
   top pick good on 23 of 40 titles (was 21); Everything Everywhere now gets picks; Parasite's and
   Pushpa 2's 1080p picks start near the 10 s limit and failed in the harness. Board frame updated.
   **Recommended while tests run (owner approved, board frame, 2026-12-06):** once addons answer,
   one row per quality still being tested shows its label with placeholders and fills in where it
   stays; a quality with every copy tried and none starting in time fades out. Before addons
   answer: plain placeholders, as before.
   **Loading and Resuming, owner's calls 2026-12-06:** one layout for both ("Loading" or
   "Resuming" on top, title, line, bar when resuming, spinner + Cancel); phone: centred, title
   pinned at the middle, picture evenly dimmed; TV: bottom left. Resume from Continue watching /
   Recents opens the player at the tap and finds last time's source there (ResumeFinder), so one
   screen runs to the first frame; no source: the title's list. Live channels keep the film page's
   Resuming. Swipes do nothing before the first frame. Phone Resumed card has an X.
   v2 "player's own frame" proposal (board) rejected.
   **Player messages built to the board (page 2), 2026-12-06:** loading screen (picture, title,
   "Loading · 1080p · HdHub"; after 8 s "Taking longer than expected" + All sources), Resuming
   screen (position bar, Cancel), failed start (dimmed picture, countdown ring, Play next / All
   sources), Frequent buffering card (smoother source named, "Switch to 720p" / "Keep watching",
   line draining over 20 s), error card (blurred picture, no Retry, code in a box under Details),
   "{App} closed" card, and the Resume / Start over question retired: a resumed video plays at
   once with a "Resumed at 4:53" card (Start over, Recap when one can be made) for 8 s of play;
   after a 5+ min pause it comes back. Phone uses the TV frames' layout (no phone frame for the
   loading screen). Not yet checked on the TV.
   Still open: the "child already has a parent" crash (owner to describe what they were doing)
   and other problems the owner has found.
   **Slow connections (owner's phone at 1–2 Mbps, 2026-12-07; changes §5 and §6):** sources were
   cut off while still downloading. The 15 s rule ended at `onLoad`, which fired once the header
   was read (an MP4's index can be MBs at the end), not when the video could play. Now: native
   `noData` gives up (`addon_no_data`) only after 15 s with **no bytes at all** before the video
   is ready (not counted: retries, no network, app in the background); `onLoad` waits for
   READY; a network error while offline waits for the network instead of using the 3 retries.
   Play record (owner): **failures are not kept**; a failed link's test is forgotten so the list
   tests it again next time (free servers come back). "Worked" = **1 minute** played from where it
   started (not a resume point), kept 30 days by group; the speed is saved only after a minute of play. Background link tests pause
   while a network video is open (`LinkChecks.hold()`; running ones are asked again after); speed
   tests run one at a time ("couldn't measure" stays unknown, `timed`); a dropped connection
   during a test is unknown, not dead. A seek during a stall cancels its 10 s "Keeps buffering"
   timer; "Switch" with no usual speed recorded fits the link's own speed. Episodes keep their
   still on the player's screens; no full-screen tall poster anywhere.
   Why tests missed it: every run was on fast Wi-Fi or a PC, and the PC harness used the same 15 s.
   Also (owner, same day): a live channel reconnects only when no bytes arrive for 15 s; Recommended
   on a slow line: a quality whose copies were all tried and none started within 10 s gets the best
   one that answered (quick copies still win); seeks from the notification/headset and audio-track
   changes don't count as stalls (`lastSeekAtRef`). Then: `noData` guards only a link's first start
    (not a colour-enhancement reopen); Pause keeps the player's buffering state (the spinner comes
    back on Play); a resume or next episode keeps asking the slower addons after it starts, and a
    failed first source falls back over all their answers (`allAnswers`, `withAllBackups`); on
    mobile data with no usual speed, two links timed replace the 8 Mbps guess (`connectionSpeed`).
    **No index** (owner): an MKV whose Cues the player can't find (not in the SeekHead, not before
    the first Cluster) can't seek, so a resume would start over and overwrite the place: read from
    the link check's first 64 KB (`noIndex`), never picked by itself or recommended, dimmed and last
    in its addon's list. No dim words (owner, 2026-12-07): the row is greyed out and keeps its usual second line.
    **From the first diagnostics log (2026-12-07):** (1) a server that answers a range with the
    whole file (HTTP 200: Flix-Streams' Google landing) made media3 download and discard 391 MB
    to reach a film's index at its end, inside `DefaultHttpDataSource.open()`, nothing on screen.
    `AddonSource.RangeGuard` (every web link but home-network ones) stops it at the headers via
    `onTransferStart` (media3 reports it before skipping); the player sends `source_no_ranges`, the
    app moves on and marks the link like a no-index file for the session (`markNoSeek`); a link
    check answered 200 is no-index too. Flix-Streams redirects each request to a different
    server (workers.dev, R2, Google), so only the player can catch it every time. (2) The colour
    switch re-opened the video (dropping the buffer, re-asking redirects, counted as a stall):
    now switched in place while the effect is armed on an SDR video (shader `uOn`: exact
    pass-through); arming it, or leaving it on HDR, still re-opens, keeps the film's redirect
    landings, and that wait is not a stall (`onLoadStart` → `reopening`). (3) The film page under
    the player re-ranked about once a second: on Fabric the screen right under the top one is
    never frozen; its ranking inputs are held while it isn't focused (`useHeld`). (4) Logged links
    carry a 4-character tag of the whole link (`#xqdb`), the same in JS and native.
    **Driven test on the phone (2026-12-07, evening):** confirmed in place colour switch, no
    re-rank under the player, smooth mid-film PixelDrain (35 Mbps), smooth Wi-Fi → mobile switch.
    Fixed: (1) a refused link (4xx but 408/429) failed after ~4 s of media3 retries, now at once
    (`PlayerErrorPolicy.loadPolicy`); (2) Last played matched addon + bingeGroup, so a mirror of
    the same file (HdHub: PixelDrain and R2) played instead; the play now keeps its `url` and the
    same link wins; (3) a damaged file tail (From S1E1, 23 s before the end, MKV parse error then
    "stuck") showed "Source not responding" instead of Up next: an error in the last
    max(60 s, 3%) is the end; (4) the player's line under the title read "file" (the link's
    folder) for addon videos. Open: links go stale within minutes (R2 403 ~6 min after the
    check; PixelDrain 403 on the resume range): ask the addon again on a refusal and retry the
    same file; a series' Play opens the sheet while a film's plays; Discover search with no
    film-search addon shows TV channels and a failed row, no hint why; the Series chip keeps
    films in Continue watching; Up next has no picture for addon episodes and no countdown
    (autoPlayNext is off by default); each addon was asked twice on a Recents resume; on mobile
    data Play still picks an 8.7 GB 1080p and ~125 links queue for tests. Flix-Streams was down
    (502), so the range guard is still unseen in a log.
    **Then fixed (same evening):** a refused link (HTTP 4xx/5xx but 408/429/503) first asks its addon
    again once for the same file (same name, same server first; `sameFile`), the wait screen
    meanwhile; a fresh link refused too moves on. A read error in a file's last max(60 s, 3%) ends
    it in native too (no retries, no 10 s "stuck"): every HdHub From file breaks 23 s before its
    end (MKV "No valid varint length mask"), so it is the files, not damage. Up next shows the
    episode's still; the Series/Movies chip narrows Continue watching; the film page under a
    resumed player asks for sources only once seen. Still to design: a series' Play, search with
    no film-search addon, Recommended on mobile data, slow PixelDrain (3 s per request, 3 requests
    to open an MKV; 1.4 Mbps once it throttles).
    **A series' Play plays (owner, 2026-12-07):** like a film's, Play S1 E1 / Resume S1 E2 plays the
    best of that episode's sources, asked for (and link-checked) with the page; an episode row
    still opens its sheet, which shares those sources when it is the same episode. Next episode
    plays by itself only with the setting on (owner: unchanged).
    **Recommended redesign, decided (owner, 2026-12-07):** data cost doesn't change the pick: Wi-Fi
    and mobile data are treated the same, link tests included; only Data saver changes it. Speed
    still does: each connection's usual speed is learned from real plays, and the pick is the best
    copy that plays smoothly at it (fast 5G may still get the 8.7 GB; weak mobile a smaller one).
3. **Series page** (page 1b). Resume button + Save; Down → seasons in a column at the left (changed 2026-12-09) and episode
   stills with the focused episode's description below; picking an episode opens the Sources
   panel / sheet. Phone: one list, a "Season 1 ▾" button on the
   Episodes line that opens the seasons (changed 2026-12-09).
4. **Player messages** (page 2). Waiting screen = the film's picture darkened with what's loading,
   "Taking longer than expected" + All sources after 8 s; failed start: centred message, 5 s
   countdown, Play next / All sources; **frequent buffering**: corner card naming a smoother source
   ("Switch to 720p" / "Keep watching", a line along the top as it hides after 20 s, once per film);
   **error card**: icon + title + one line, "Try instead" row with the best other source and its own
   Play, then All sources / Close, Details toggles the code; "{App} closed" card; Resuming screen.
   **The Resume / Start over prompt is retired**: every resumed video (local, Telegram, network,
   links, addons) starts playing and shows a corner card for ~8 s: "Resumed at 4:53", Start over,
   Recap (Recap only when one can be made; TV: Up reaches it). After a pause of 5+ min the same
   card returns.
5. **Skip intro, Up next, Recap** (page 2b). Skip intro / Skip recap (changed 2026-12-09, board 2b v2):
   a small dark card, white button + ✕; TV: focused as it appears. Up next: one slim row (still, "Next
   episode in 8 s" / name, Play with the countdown ring, ✕). Recap:
   paused picture left, recap text right ("Previously on …", up to the position), AI note +
   Report, Resume button + Start over.
6. **Discover and search (Session 4)** (page 3). TV: top band with the focused title (never
   empty), Search as the first pill of the filters line, rows below, first row fully on screen.
   Phone: large featured title (Play, Details, page dots), search button top right, Continue
   watching cards with a small Resume ring (addon titles only, hidden when empty), poster rows.
   First run: one screen, "Discover films and shows", Add addon / Learn more.
7. **Recents and the video page** (page 6). Recents: the last unfinished video leads (TV: the TV
   page layout; phone: a large card) with the Resume button and Start over; the rest by day with
   progress bars. Video page (local films/episodes): Resume, then Start over / Recap / Haptics
   (phone; TV: Resume, Start over, Recap).
8. **What's playing** (page 4). **The player's controls stay exactly as they are**; only add the
   line under the title ("1080p · HDR · 5.1 · English · Torrentio"; local files: no addon) and
   "Ends at 22:41" after the time left.

9. **Player panels** (page 2c). The sources row layout in the player's side panels. Subtitles:
   language left; source (OpenSubtitles, Subdl, track name) over the file name or "Matches this
   video"; ✓ on the one shown; Built-in / Addons / Files / Online as text tabs with counts; best
   match first; Off first; timing and style below as today. Audio: language left; format ("Dolby
   Digital 5.1", "Stereo · AAC") over Original / Commentary / Dubbed / Default; ✓ on the one
   playing; Audio sync below. Chapters: picture left (as today), name over "start · length",
   "Playing" with a bar on the current one. Bookmarks: time in the left column, name, when saved.
   Settings and the video lists keep their own layouts.

Each part: build, `tsc` + jest, then on the TV (owner present) and a phone, screenshot next to the
board's page; the owner signs off before the next part. TV frame numbers (Home/Discover) after
each build, as §9 says.

### 12.6 Discover on TV: what's wrong (owner's TV, 2026-12-04; fix in Session 4)

Seen on the MiTV (1280×720, density 213 → a 960×540 dp screen), "Glide Test" with only the mock
`fallback` addon, focus on the search bar. Investigated, nothing changed yet.

1. **An empty band under "Discover"** (~120 dp, a fifth of the screen). It's the TV Spotlight
   (`DiscoverScreen.tsx` `Spotlight`, S8): a fixed-height box for the focused poster's name, info
   and plot, kept so the rows don't jump. It's empty until a poster has focus, and focus starts
   on the search bar, so the first thing anyone sees is a hole. It also sits above search and
   chips, far from the row it describes. Intended as a box, not as an empty one.
   Fix: fill it from the start with the first poster of the first row (or Continue watching), so it
   is never empty; consider moving it directly above the rows (search and chips first), or
   letting the focused poster's backdrop carry it (the §12.3 backdrop crossfade, Session 6b).
2. **The search bar's focus ring is cut off at the top.** The bar is the list's first item
   (FlashList `ListHeaderComponent`) with no space above it. Focused, it grows 5% (`tvScale`
   1.05) and draws a 3 dp ring 2 dp outside (`ringOutside`): about 6 dp above its box, outside the
   list, which clips it. On a 1,050 dp wide bar the 5% grow also adds ~26 dp each side, so the
   ring looks lopsided against the gutter. Fix: top padding on the list content of at least
   ring + offset + grow (~8 dp); no grow for full-width items (`scaleTo={1}` or a width rule), ring only.
   **Same risk on every TV list whose first item is a full-width touchable** (Title page, Home
   folders, Recents, Album/Artist pages, Network, Telegram): check each with `uiautomator dump`
   bounds vs the list's bounds, not by eye.
3. **The first row doesn't fit on screen.** Title (~70 dp) + empty Spotlight (~120) + search (48)
   + gaps put the first row's posters at ~330 dp of 540; the posters run off the bottom edge and
   past the 5% safe area (§9 Session 9's margin check). With item 1 fixed, and search and chips
   tighter on TV, the first row should sit fully on screen on open.
4. **Blank posters.** The mock's posters are on Wikimedia, which answers **403** to Android's
   default image client (`okhttp/…` user agent; plain curl gets 200). Real addons' images
   (metahub, TMDB) don't do this, so it's the mock, but it shows the blank state: a grey card with
   the name at the bottom and no icon. Fix the mock (host the posters itself); consider sending
   Glide's own user agent for images too (`USER_AGENT`, as the addon requests do).
5. Smaller: "See all" sits lower than the row title (it lines up with title + addon name as a
   block); the addon name "Mock fallback" under every row title repeats on a one-addon setup.

**Done the same day (bench build on the TV, not yet checked there):** TV search moved beside the
"Discover" title as a small Search button (no grow), so the Spotlight sits right above the rows;
the Spotlight shows the first poster (Continue watching, else the first row) until the D-pad reaches
one; the list has room above its first item for the ring; row header on one line (title · addon) so
See all lines up; the addon name is left out with one addon; addon pictures are asked for with
Glide's user agent (`imageSource` in `http.ts`), which Wikimedia accepts. Left: the same ring check
on the other TV lists. Player notices redone the same day too: "Trying another source" is a centred
waiting screen ("Selected source isn't ready yet" / "Playing the next best source · 2 of 3",
Cancel), the buffering prompt a corner card where Skip intro sits.

**Owner's review, same day (changes §1.7):** switching by itself with no word first felt wrong.
Now a failed start shows a notice first ("Selected source isn't ready yet" / "Playing the next
best source in 5 s (source 2 of 3)", Play now / Choose a source), and Settings › Addons has "Try
the next source by itself" (now named "Try the next source automatically"; on: the 5 s countdown; off: "Play the next best source?" waits). No
notice after the switch. Resume from Recents / Continue watching no longer flashes the title page
or the source list: a "Resuming {title}" screen (Cancel) until last time's source answers, then
the player (with fallbacks); no such source: the list. Up next's episode gets fallbacks too
(`AddonService.pick` returns the answers). TV Discover search moved again, to a small button at
the left above the rows: beside the title, Up from a poster went to the side rail (nearer).
Still to redo (Session 3): the title page's sources (size shown twice, plain rows, half-width).

Verify after the fix: screenshot plus `uiautomator dump` on the TV with the owner: ring bounds
inside the list's bounds, the first row's posters inside the 5% margins, Spotlight text present
before any D-pad press.

### 12.9 Discover: featured top moves, dots, wheel layout (owner, 2026-12-11) — build exactly this

Board (page "3 Discover and search"): "Featured top: moves on its own…" (dots, option 1 = the
approved one, TV + phone), "TV Discover: a wheel instead of rows" (**version B, cards stay
level**, approved), and the layout choice (first-time card + Settings row). Build in this order,
one commit each, phone and TV both checked before the next.

**1. Featured top moves on its own** (`src/components/addons/DiscoverHero.tsx`,
`src/screens/addons/DiscoverScreen.tsx`). Today the phone hero has no timer, and the TV one is
paused whenever focus is on Play/Details (`paused={zone !== 'top'}`, DiscoverScreen ~l.300),
which is where focus lands on open, so it almost never moves.
- Both: next title every 6 s (`NEXT_MS`), wraps from last to first; stops when Discover is not
  the visible screen or the app is in the background.
- Phone: stops while a finger is on the hero; a swipe to a page restarts the 6 s count; stops
  while the hero is scrolled out of view.
- TV: keeps moving while focus is on Play/Details or Search/chips; any key press restarts the
  6 s count (so it never changes under a press); stops while focus is in the rows (`zone ===
  'rows'`). Pressing OK on Play/Details acts on the title shown at that moment.
- The dots (below) show the countdown, so a move is never a surprise.

**2. Countdown dots** (replace `styles.dot`/`dotOn` and `tvDots`/`tvDot`). One shared component,
react-native-svg + Reanimated (both installed), all animation on the UI thread; no JS work per
frame. Sizes: TV dot 6 dp, slot 22 dp, path radius 8 dp; phone the same at 5/6 (dot 5 dp, slot
about 18 dp); stroke 1.5 dp, white, round caps. Dots white at 40% opacity; the lit dot 100%.
- While a title shows (6 s): two short pieces (each ¾·r long, like a small slice of a pie) start
  at the lit dot's left; one goes round over the top, one under, easing in and out
  (cubic-bezier .45,0,.55,1), and meet at its right exactly when the 6 s end.
- Hand-over (0.45 s): the joined piece runs straight through the middle into the next dot's left
  (cubic-bezier .45,0,.25,1), where it splits into two again. The new dot lights as it arrives;
  the old one fades back to 40%.
- After the last dot (0.9 s): the piece gathers speed leftwards through the middle of every dot
  (0.45 s, ends at ~2× its mean speed); each dot splits into a top and bottom half the moment the
  line is at its centre (halves part by 35% of the dot size, inner corners rounded ~¼ dot while
  apart, square again when closed, then fall back with one light bounce ~15%); the line carries
  on past the first dot by 1.6·r, slows to a stop (0.15 s) and is pulled back into the first dot
  (0.3 s), which then splits into the two pieces and starts again.
- A resting dot is one solid shape (fade the whole dot, not each half), so no seam shows.
- A press/swipe that changes title jumps the pieces to the new dot's left and restarts.
- Reduce motion on: plain dots, lit dot solid, no pieces.
- TV cost check: measure Discover with the dots running (rowtrace.sh); must not raise janky
  frames along a row versus today (13/20 ms median/90th, 22% janky).

**3. Wheel layout, version B** (TV only, `IS_TV`; new component next to the rows). Mockup:
board file `tv-discover-wheel-level.dc.html`.
Changed 2026-12-22 (owner): Continue watching and Saved for later are its first rows (a progress line
on the poster, hold OK for More). Spacing, dp from the top: 26, type bar 40, 24, words at most 143 (a
two-line name gets a one-line story), 24, card (drawn at 257, 257 right of the side menu); so the
wheel's centre is (144, 666) on the screen. Row names lie on a drawn bowstring (`wheelName`): the current one
level with the card's middle, 20 dp, white; up to 3 above and 4 below at 16 dp, each step 11 further left and
fainter (55, 36, 22, 12%); Up/Down slides them along. The turn is a spring without overshoot (about 0.4 s) that keeps its speed under a
held key; Up/Down turns the new row in. Cards already passed tuck in behind the selected one, their edge
showing, clear of the names and words. The numbers below are the first version's.
- Picture: the selected title's backdrop fills the screen right of the side menu; left fade
  black .88 → .7 at 200 dp → .35 at 400 dp → 0 at 620 dp; top fade .45 → 0 over 38%; soft dark
  corner bottom-left. Title, details line and a 2-line story top-left (as rows' top).
- Wheel: centre at (120, 640) dp, radius 400 dp, cards 120×180 dp, 13° apart, the selected one
  at −50° (upper right of the centre). About 4 cards each side are drawn. Cards stay level
  (counter-rotated), so they read upright.
- Depth (no flipping, no blur): selected card lifted (−6 dp) and 7% larger with a deep soft
  shadow (a ready-made shadow image on TV) and a faint light edge, drawn on top. Others are
  9% smaller per step away (min ~62%), darker by a black layer of opacity min(.45 + .13·steps,
  .85), and stacked behind in order.
- Left/Right turns the wheel one card (0.6 s, cubic-bezier .45,0,.2,1); the backdrop cross-fades
  and the texts change as on the rows still top (keep its wait/fade rules). Up/Down changes row.
- Row names inside the wheel's curve (~(104, 352) dp): the current row 24 dp bold white, the row
  above and the row below 16 dp at 35% white. Names come from the addons' lists; no addon name.
- Focus: the selected card is the focus (no white frame). Back goes to the side menu as today.

**4. Choosing the layout** (TV only; phones keep rows and show neither). New setting
`discoverLayout: 'rows' | 'wheel'` in `src/store/appStore.ts`, default `'rows'`, plus a
`discoverLayoutAsked` flag.
- First time Discover has titles and `discoverLayoutAsked` is false: a card over the dimmed
  screen, "How should Discover look?", two tiles "Rows" and "Wheel" with small previews drawn
  from plain shapes (no picture files: dark gradient, grey bars, grey poster boxes, row names),
  Rows focused. OK picks; Back keeps Rows. Either sets `discoverLayoutAsked`. Under the tiles:
  "You can change this later in Settings."
- Settings › new section "Discover" › row "Layout", second line "Rows of posters, or one row at
  a time on a wheel", a two-part pill Rows | Wheel (selected one grey + bold; focused one white
  per the focus rule), with the two small previews under it.
- New words (owner said OK to the design; review wording with the rest before 4.0.0): "How
  should Discover look?", "Rows", "Wheel", "You can change this later in Settings.", "Discover",
  "Layout", "Rows of posters, or one row at a time on a wheel".

### 12.10 Smoothness rules for all new UI (from the TV jank work, docs/tv-low-memory.md §7)

The TV (Android 9, 1 GB) is the limit: its render thread needs ~14 ms a frame already. Every new
screen or animation follows these; measure on the TV when it is available (rowrun.sh / sum.py in `reports/trace/frames-2026-12-10/`,
on the owner's PC only, not in git).
- Animations run on the UI thread only (Reanimated shared values, opacity/transform); no JS work
  or React re-render per frame. `ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS` is on (package.json).
- Focus/dim state that changes on every key press: plain React state in a tiny store
  (`useSyncExternalStore`), in its own memoized component, so a move re-renders only the two items
  that change (see `useTvFocused` in `src/components/ui/index.tsx`; the darkening itself
  is native, `TvRemoteModule.dim`). Don't put per-item animated
  mappers on every touchable; don't read settled animated values back into React.
- Pictures are the big cost: never load/decode a large picture per key press. Wait for the
  selection to rest (0.7 s, `REST_MS`) before showing a backdrop; download on focus with
  `Image.prefetch` (disk only); fade the old one out at once; keep the decoded size small.
- No live blur, no per-frame shadows. A focused control uses `elevation` (`lift` in
  `src/components/ui/index.tsx`); the ready-made shadow image planned for TV wasn't built. Prefer few layers;
  each full-screen dark layer or ~60 small ones costs ~3 ms a frame.
- Lists draw ahead only 400 dp (`DRAW_AHEAD`); keep view counts low; memoize rows and cards.
- Clip pictures with the tile's rounded clip (rounded pictures without the clip drew nothing on
  the TV). Don't use `debug.hwui.overdraw` on the TV (crashes it).
- Nothing animates while idle except what must (the dots); stop timers/animations when the screen
  is hidden, the app is backgrounded, or the item is off screen.
- Reduce motion / "Lighter animations": skip decorative motion.
