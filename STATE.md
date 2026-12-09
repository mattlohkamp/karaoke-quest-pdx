# STATE

Progress through [PLAN.md](PLAN.md). Update this when starting or finishing a task.

Status key: `[ ]` todo · `[~]` in progress · `[x]` done · `[-]` dropped

_Last updated: 2026-12-09_

## Now

- GUI: `npm run gui` (http://localhost:5178/): search → pick song → results stream in per service → tick/★ → save a CSV row (same as the CLI, `npm start`). The user saved a song through it 2026-12-09, so the check flow works in a browser. **Results** tab (`#results`): all saved rows as a table, sort/filter; built 2026-12-09, not yet seen in a browser. Next: fix what turns up; then store confirmations.

## Handoff (2026-12-09)

Project renamed karaoke-quest → **karaoke-quest-pdx** (README, package.json, User-Agent, GitHub repo, and the local folder, now `D:\work\projects\karaoke-quest-pdx`). Claude Code session history doesn't follow a folder rename, so start from this file and PLAN.md.

Start a session by double-clicking `start-claude.bat` (git pull, claude update, claude).

Next session, in order:
1. ~~GitHub~~ Done 2026-12-09: repo renamed to `mattlohkamp/karaoke-quest-pdx` (public), `origin` = `git@github.com:mattlohkamp/karaoke-quest-pdx.git`, `main` pushed. Git uses Windows OpenSSH (`core.sshCommand`, global) so SSH auth goes through the Bitwarden SSH agent (key "GitHub (mattlohkamp)"); pushes may ask for approval in Bitwarden.
2. ~~YouTube API key~~ Done 2026-12-09: Google Cloud project `karaoke-quest-pdx`, YouTube Data API v3 enabled, key in the local `.env` (git-ignored; on another PC, create a key the same way or copy `.env` over).
3. ~~Test the YouTube checker live~~ Done 2026-12-09: worked unchanged on 3 songs (see PLAN Lessons → YouTube).
4. ~~GUI (Phase 1)~~ Built 2026-12-09; the user has saved a song with it. Results table added; check it in a browser.

## Phase 0: Setup
- [x] Spike: one song, MusicBrainz → Voicebox → CSV (since replaced by `src/`)
- [x] Choose direction: TypeScript/Node, local web GUI; headless browser only if a service needs it
- [x] Scaffold shared types, resolver, services, CLI (`src/core`, `src/resolve`, `src/services`, `src/cli.ts`)
- [x] Scaffold server and web UI (`src/server.ts`, `web/`)
- [x] Test runner (`npm test`, node:test) and type-check (`npm run typecheck`, tsc)
- [ ] Lint, format
- [-] Playwright with permanent profile (not needed so far; see PLAN Decisions)

## Phase 1: One song
- [x] MusicBrainz resolver (`src/resolve/musicbrainz.ts`)
- [x] GUI: search and confirm song
- [x] Investigate services
  - [x] Baby Ketten Klub — JSON API, two songbooks (see PLAN Lessons)
  - [x] Punchbowl Social — same platform as Voicebox, own org id (see PLAN Lessons)
  - [x] Voicebox Lounge — JSON API, per-song links (see PLAN Lessons)
  - [x] KaraFun — server-rendered HTML search, per-song URLs (see PLAN Lessons)
  - [~] Capitol — Karanook platform JSON API; API host has no DNS, blocked (see PLAN Lessons)
  - [x] Hallway PDX — runs KaraFun; copies KaraFun's result (see PLAN Architecture: derived services)
  - [x] YouTube — Data API v3 search, key required; tested live 2026-12-09 (see PLAN Lessons)
- [~] Adapters
  - [x] Baby Ketten Klub
  - [x] Voicebox Lounge + Punchbowl Social (one platform adapter, two configs)
  - [x] KaraFun
  - [ ] Capitol (Karanook platform adapter), once its API is reachable
  - [x] Hallway PDX (derived from KaraFun; no adapter, just config)
  - [x] YouTube (tested live 2026-12-09)
- [x] CLI: one song, all services, confirm per service, CSV row (stand-in for the GUI)
- [x] GUI: streamed results with accept/reject, final summary
- [~] GUI: results table from the saved CSVs, sort and filter (built; not yet seen in a browser)
- [ ] Store confirmations
- [x] Tests with fixtures (handwritten, small; no live calls)

## Phase 2: A list
- [ ] List input (paste or file)
- [ ] Batch resolve and confirm
- [ ] Batch checks with concurrency limits and cache
- [ ] Table view with per-cell accept/reject
- [ ] CSV/Markdown export

## Blockers

- Capitol: songbook API host `karaoke.capitolpdx.com` has no DNS records (2026-12-09). Also broken in the user's browser, so it's down on Capitol's side. Recheck later.
