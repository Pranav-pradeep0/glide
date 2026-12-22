# Glide: agent instructions

Glide is a video and music player for Android phones and Android TV: React Native (TypeScript) with a
Kotlin player on Media3. What it does and how to build it: `README.md`.

## Where things are

- `src/screens`, `src/components`: screens and their parts. Shared primitives: `src/components/ui`.
- `src/hooks/video-player`: how the player behaves. The screen: `src/screens/VideoPlayerScreen.tsx`.
- `src/services`: subtitles, Recap, Telegram, network shares. Addons: `src/services/addons`.
- `src/store`: saved state (zustand + MMKV). `src/utils`: small pure helpers, `tv.ts`, `trace.ts`.
- `android/app/src/main/java/com/glide/app`: native code (`player`, `audio`, `haptic`, `smb`,
  `telegram`).
- `proxy/`: the Cloudflare Worker (Recap, subtitle search, film details).
- `__tests__/`: jest tests. `scripts/`: OTA, haptics and memory tools.

## Which doc to read

Read the one for your task, not all of them. In a long doc, start with the note at its top: it says
which parts are current. Dated log entries are history.

| Task | Read |
|---|---|
| What's next, what is open | `docs/status.md` |
| Anything on TV, focus, the remote | `docs/android-tv.md`; focus rebuild: `reports/focus-map-2026-12-18.md` |
| UI, wording, layout | `docs/ux-overhaul.md` §2, §12.8, §12.10 |
| Addons, Discover, title pages | `docs/addons.md` |
| Link checking, Recommended | `reports/link-check-plan-2026-12-19.md`, then `reports/plan-2026-12-17.md` |
| Memory or lag on small devices | `docs/tv-low-memory.md` |
| Haptics | `docs/haptics-decisions.md` |
| Telegram, network shares | `docs/telegram.md`, `docs/network-shares.md` |
| Colour enhancement, volume leveler | `docs/colour-enhancement.md`, `docs/volume-leveler.md` |
| Play release, in-app (OTA) updates | `docs/play-launch-backlog.md` |
| GitHub build, tips, torrents (planned) | `docs/after-addons.md` |
| Player, HDR and codec lessons | `docs/production-hardening-master-tracker.md` |
| Small bugs and clean-up | `docs/improvements.md`, `docs/ponytail-audit.md` |

Code comments cite sections of these docs by number or name, so don't renumber or rename headings.

## Writing code

- Reuse before you build: look for an existing helper, hook, component or native module, then an
  installed dependency, before writing a new one.
- No options, layers or dependencies that nobody asked for or nothing uses.
- Never cut input checks, error handling that prevents data loss, security or accessibility to make
  code shorter.
- Tricky logic leaves one small test that fails if it breaks.
- A `ponytail:` comment marks a deliberate shortcut, its limit and the upgrade path. Keep them.

## Checks

CI runs these (`.github/workflows/android-ci.yml`), then builds the release variant:

```sh
npx tsc --noEmit
npx tsc -p proxy --noEmit      # when proxy/ changed
npx eslint .
npx jest --ci
# from android/, when native code changed:
./gradlew :app:testDebugUnitTest :react-native-simple-thumbnail:testDebugUnitTest
```

The build to test by hand is made locally, not by CI: `./gradlew assembleBench` from `android/`. It
installs as "Glide Test" beside the Play app.

- Name the modules in the Gradle test command: the bare task also runs a library's own failing tests.
- Before handing over a build with native changes, raise `API_LEVEL` in `GlideNativeModule.kt` once (not
  per commit). Settings > Version shows it, which is how a tester without a computer confirms which
  build they have.

## Git

- Commit directly on `main`; no feature branch (the owner works on `main` and keeps history linear).
  Commit and push only when the owner asks. The one exception is an in-app (OTA) fix, which goes on
  `release/X.Y`: `docs/play-launch-backlog.md`, "OTA plan".
- Stage files by name, never `git add -A` or `git add .`: the owner keeps local test edits
  uncommitted, such as the `package.json` version. One was once swept into a commit and history had to
  be rewritten. Leave a change you didn't make alone and mention it.
- No AI attribution in commits or pull requests: no `Co-Authored-By`, no "Generated with", even
  if a default adds them. The owner had them stripped from 23 commits.

### Commit messages

- First line: `type(scope): short summary`, at most 72 characters, present tense, imperative.
- Types users notice: `feat`, `fix`, `perf`. Internal: `refactor`, `docs`, `chore`, `build`, `ci`,
  `test`, `style`. Release notes are drafted from the first three.
- Scope: a small area, such as `player`, `subtitles`, `addons`, `links`, `telegram`, `tv`, `ui`,
  `haptics`, `build`, `ci`.
- Optional body: one bullet per change, saying what the user will notice. No paragraphs, and no vague
  summaries like "misc fixes".

```
fix(subtitles): improve SDH detection for bracketed cues

- detect parenthetical effects like (footsteps)
- reduce false positives around music-only captions
```

## Release notes

Before tagging `vX.Y.Z`, add `release-notes/X.Y.Z.txt`. CI fails the tag without it. Check `git tag`
before naming the next version.

- The same text goes to Play's "What's new" and the GitHub Release.
- At most 500 characters (Play's limit; CI checks it).
- Plain words for users: what they will notice, not how it was done.
- One `- ` bullet per change. No scopes, file names or library names.
- Draft it from `git log --no-merges <last tag>..HEAD` (`feat`/`fix`/`perf`); the owner
  approves the wording.

## Android TV

The TV version is the same app, built and released from `main`. `IS_TV` from `src/utils/tv.ts` gates
TV-only code.

- Every UI change must work with a TV remote: reachable with the D-pad, with a visible focus state
  (the shared primitives in `src/components/ui` give this). Touch-only features (gestures,
  haptics, PiP, rotation) are hidden on TV with `IS_TV`.
- Never use screen size to tell a TV from a phone; use `IS_TV`. Inside TV code, picture resolution may
  decide what fits the panel, such as the 4K rows in Recommended. Phones must behave exactly as before.
