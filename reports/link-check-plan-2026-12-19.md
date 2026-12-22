# Link check rebuild, 2026-12-19 (plan parts 3 + 4 + D, done together, before focus-map steps 2-12)

Replaces reports/plan-2026-12-17.md §B, §C and §D where they differ. Owner asked: rebuild it natively,
absolute performance, no patching, every past finding used.

> Built. §4 says what changed on the way: 3 checks at once on low-memory devices (not 2), and the same file
> from two addons is checked for each (not once). §4 wins over §2.

## 1. What the data says (sources: trace logs, ux-overhaul §9, plan 12-17, git history)
- Checking is worth it: of 353 checks on 12-16, 76 dead + 19 refused (27%) — those would have cost a
  failed start (~15 s on the TV) each. No other app checks (Stremio, Nuvio, Umbrella sort by label and
  fall back), but Glide's free addons hand out many dead/expired links (HubCloud 47/47 dead, HdHub's
  expired R2 links, Flix-Streams 502 all evening).
- The JS test is what hurts the TV: ~3 s of JS per 20 s reading 64 KB bodies (fetch → base64), plus
  ~2 s per 20 s re-ranking, picking links and rebuilding the list after every result. Title page JS
  blocked 0.3-1.2 s every few seconds (12-18). 18% of its checks end "unknown" (65 of 353).
- The native reader (Media3 MetadataRetriever, the player's own data path; trial 722cb71, 35 links on
  the TV): agreed with the JS test on 28 of 30; found a working HLS stream the JS test called dead;
  read 46 KB-5 MB per link; working median 3.8-5.1 s, p90 ~9 s; failures ~0.7 s. It also knows what the
  JS test guessed: can skip (real index read), length, every track, codec, HDR kind.
  Its misses: 6-7 of 35 "None of the available extractors" = HLS not named .m3u8 (fix: retry as HLS)
  or a web page (dead, correct).
- One HubCloud link passed the JS test and got 403 at the reader a minute later: some links may be
  single-use. A check opens fewer bytes than playing, but not zero.
- Today's TV log (12-19, "Choose a source"): during checks the list rows are rebuilt every few
  seconds (the same row got 4 new view ids in 15 s) and focus drops to the first Recommended row
  (2 lost-focus moves in 4 s). Up from the list goes to "4K", never "All". That is the jumping you see.
- Media3 1.11.1 has what we need (checked in the jar): `MetadataRetriever.setMaximumParallelRetrievals`,
  `retrieveTimeline/TrackGroups/DurationUs`, `DefaultRendererCapabilitiesList` (asks the player's own
  decoders whether they play an exact format).

## 2. Design
**Native owns checking; JS only ranks labels and draws.**
- `LinkChecker.kt` (replaces LinkProbe.kt and the JS test): queue, 2 at once on low-memory devices / 4
  elsewhere, 2 per server, results cache per connection kind, pause while a video plays (the player
  tells it directly, no JS), wall timer 15 s.
- The check = the reader, on the player's own path (same client, headers, redirect memory, range
  guard, MKV index fix), load errors fail fast (one try), "no extractor" retried once as HLS, MP4 read
  without the sample table. Result: works / dead / refused / unknown + real quality, codec, HDR kind,
  audio languages, length, size, bitrate (size × 8 ÷ length), can skip, **the device plays it** (the
  player's own renderers asked about the exact tracks: settles HDR/DV/AV1/10-bit per file, no guessing).
- Pass = opens, can skip, the device plays it, length ≥ 80% of the film's, not a "downloading /
  limits" clip.
- Server says 429 or a limits clip/code: that server rests 60 s. Dead: remembered for the session.
  Working: 10 min, re-checked only when the source list opens.
- What the check opened is kept for the player (where the link lands, the MKV index), so pressing Play
  on a checked link skips those reads again.
- Results reach JS in one batch at most once a second, small (no bodies): one merge, one re-rank.

**Far fewer checks, in ranking order** (plan C2): JS sends one ordered list per Recommended row (Play's
row first). Native checks the head of each row; a row goes down its list only on failure and stops at
the first pass. Another row's backup is checked when that row gets focus. Same file from two addons
(same infoHash + file, or same filename + size): checked once. Not-cached links are never opened.
Expected: ~4-12 checks per title instead of all 80-146.

**Rows never move or rebuild** (your jumping): the full list keeps its label order once addons have
answered; check results only grey a row out or fix its size, in place. Recommended rows keep the same
row (same view) from "waiting" to filled; a filled row changes only if its link dies. Then measure the
focus log again (the "All" chip).

**Play**: last played while usable; else the best row; pressed before any row is ready: the first
suitable source in ranking order (fixes Play ignoring Data saver/fit/language before checks). Series:
same `bingeGroup` as the last episode first. Read `behaviorHints.filename`, `videoSize`,
`proxyHeaders.request`.

**Removed**: linkCheck.ts's JS test (keeps only a thin bridge), linkProbe.ts, the JS file readers in
mkv.ts (keeps `qualityOfSize`), the "test every link" order, the 1-minute stale re-check timer.

## 3. Steps (each: one Sonnet build, Opus review, commit, install, you try it)
1. Native checker + reader + pass rules + bridge; JS test removed. Same screen as now.
2. Check order by rows, fewer checks, backups on row focus, duplicates once, Play's early pick.
3. Source panel: rows never move or rebuild; focus measured, then fixed (All chip, no drops).
4. Device check: VideoCaps rewritten on Media3's decoder check (HDR10/HDR10+/HLG/DV 5/8, AV1,
   10-bit each separately, re-read when the display changes), log line on the TV. "Never DV/HDR/AV1 on
   this TV" stays until that log agrees.
5. TV measure: [cost]/[commits] on the title page while checking (target: no JS block over 100 ms
   from checks), check count and time to every row filled.
Then the held Left/Right smoothness (measure first), then focus-map steps 2-12.

## 4. Status (end of 2026-12-19 chat)
Built, committed, on the TV: 23e6930 (native checker + Media3 device check), 92d3d16 (row-by-row
checks), 6524943 (stable list, TVFocusGuideView autoFocus on the quality chips), 66f0ff5 (bridge
methods return void: the app crashed at start), 1a5edd7 (8 s per-request timeout; reader slots
x3 so stopped checks don't block; 3 at once on low-memory; "N of M sources checked" = Recommended rows),
deba515 (Play's row stops at one working backup), da46560 ("faster source" on a slow server goes to
another server; a trickle under 512 KB / 15 s before the first frame = no data).
Owner's results: feels faster; rows fill faster; focus stays put; Up lands on "All".
Measured on the TV: checks 0.3-10 s (most 3-7 s), dead ones 1-2 s, silent ones cut at 15 s; caps line:
avc=2160 hevc=2160 hevc10=2160 avc10=0 vp9=1080 av1=0 hdr=false dv=false screen=720.
Not yet seen on the TV: the slow-server switch (needs 2 stalls in 5 min) and the trickle cut.
Open, measure first (owner must say "take over the TV"): Title page JS blocked 300-450 ms per result
batch (target <100 ms; ranking is ~40 ms x2, the rest is rendering); VideoPlayer JS blocked 1.4-2.6 s
after each start and twice 5.1 s mid-film (15:36:45/53), main thread 1.4 s.
Dropped on purpose: "same file from two addons checked once" (free addons list one file on different servers).
