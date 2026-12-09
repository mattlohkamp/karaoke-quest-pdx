# STATE

Progress through [PLAN.md](PLAN.md). Update this when starting or finishing a task.

Status key: `[ ]` todo · `[~]` in progress · `[x]` done · `[-]` dropped

_Last updated: 2026-12-09_

## Now

- CLI checks all services: `npm start` (MusicBrainz → confirm → all services in parallel → confirm per service → CSV row in `out/results.csv`). Smoke-tested on 10 songs (see PLAN Lessons). Next: GUI; YouTube needs an API key to test.

## Handoff (2026-12-09)

Project renamed karaoke-quest → **karaoke-quest-pdx** (README, package.json, User-Agent, GitHub repo, and the local folder, now `D:\work\projects\karaoke-quest-pdx`). Claude Code session history doesn't follow a folder rename, so start from this file and PLAN.md.

Start a session by double-clicking `start-claude.bat` (git pull, claude update, claude).

Next session, in order:
1. ~~GitHub~~ Done 2026-12-09: repo renamed to `mattlohkamp/karaoke-quest-pdx` (public), `origin` = `git@github.com:mattlohkamp/karaoke-quest-pdx.git`, `main` pushed. Git uses Windows OpenSSH (`core.sshCommand`, global) so SSH auth goes through the Bitwarden SSH agent (key "GitHub (mattlohkamp)"); pushes may ask for approval in Bitwarden.
2. YouTube API key: Google Cloud project `karaoke-quest-pdx` → enable YouTube Data API v3 → Credentials → API key (restrict it to that API) → paste into `.env` as `YOUTUBE_API_KEY=` (template: `.env.example`).
3. Test the YouTube checker live: `npm start -- --auto "Jolene" "Dolly Parton"`. It's written from the API docs and never run against the real API; adjust `src/services/youtube.ts` and PLAN Lessons → YouTube with what you find.
4. Then: GUI (Phase 1).

## Phase 0: Setup
- [x] Spike: one song, MusicBrainz → Voicebox → CSV (since replaced by `src/`)
- [x] Choose direction: TypeScript/Node, local web GUI; headless browser only if a service needs it
- [x] Scaffold shared types, resolver, services, CLI (`src/core`, `src/resolve`, `src/services`, `src/cli.ts`)
- [ ] Scaffold server and web UI
- [x] Test runner (`npm test`, node:test) and type-check (`npm run typecheck`, tsc)
- [ ] Lint, format
- [-] Playwright with permanent profile (not needed so far; see PLAN Decisions)

## Phase 1: One song
- [x] MusicBrainz resolver (`src/resolve/musicbrainz.ts`)
- [ ] GUI: search and confirm song
- [x] Investigate services
  - [x] Baby Ketten Klub — JSON API, two songbooks (see PLAN Lessons)
  - [x] Punchbowl Social — same platform as Voicebox, own org id (see PLAN Lessons)
  - [x] Voicebox Lounge — JSON API, per-song links (see PLAN Lessons)
  - [x] KaraFun — server-rendered HTML search, per-song URLs (see PLAN Lessons)
  - [~] Capitol — Karanook platform JSON API; API host has no DNS, blocked (see PLAN Lessons)
  - [x] Hallway PDX — runs KaraFun; copies KaraFun's result (see PLAN Architecture: derived services)
  - [x] YouTube — Data API v3 search, key required; untested live (see PLAN Lessons)
- [~] Adapters
  - [x] Baby Ketten Klub
  - [x] Voicebox Lounge + Punchbowl Social (one platform adapter, two configs)
  - [x] KaraFun
  - [ ] Capitol (Karanook platform adapter), once its API is reachable
  - [x] Hallway PDX (derived from KaraFun; no adapter, just config)
  - [~] YouTube: written, untested until there's an API key
- [x] CLI: one song, all services, confirm per service, CSV row (stand-in for the GUI)
- [ ] GUI: streamed results with accept/reject, final summary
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
- YouTube adapter needs an API key (Google Cloud project with YouTube Data API v3 enabled).
