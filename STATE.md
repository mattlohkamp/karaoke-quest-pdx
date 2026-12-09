# STATE

Progress through [PLAN.md](PLAN.md). Update this when starting or finishing a task.

Status key: `[ ]` todo · `[~]` in progress · `[x]` done · `[-]` dropped

_Last updated: 2026-12-09_

## Now

- Original five services investigated; no browser needed. Adding more Portland venues: Capitol blocked (API host down); Hallway PDX runs KaraFun. Spike done: `spike/voicebox-spike.ts` runs MusicBrainz → confirm → Voicebox → confirm → CSV (see PLAN Lessons). Next: Phase 0 scaffold; get a YouTube API key.

## Phase 0: Setup
- [x] Spike: one song, MusicBrainz → Voicebox → CSV (CLI, `spike/voicebox-spike.ts`)
- [x] Choose direction: TypeScript/Node, local web GUI; headless browser only if a service needs it
- [ ] Scaffold server, web UI, shared types (Song, Adapter, Result)
- [ ] Test runner, lint, format
- [-] Playwright with permanent profile (not needed so far; see PLAN Decisions)

## Phase 1: One song
- [ ] MusicBrainz resolver
- [ ] GUI: search and confirm song
- [x] Investigate services
  - [x] Baby Ketten Klub — JSON API, two songbooks (see PLAN Lessons)
  - [x] Punchbowl Social — same platform as Voicebox, own org id (see PLAN Lessons)
  - [x] Voicebox Lounge — JSON API, per-song links (see PLAN Lessons)
  - [x] KaraFun — server-rendered HTML search, per-song URLs (see PLAN Lessons)
  - [~] Capitol — Karanook platform JSON API; API host has no DNS, blocked (see PLAN Lessons)
  - [x] Hallway PDX — runs KaraFun; copies KaraFun's result (see PLAN Architecture: derived services)
  - [x] YouTube — Data API v3 search, key required; untested live (see PLAN Lessons)
- [ ] Adapters (order: Baby Ketten, Voicebox/Punchbowl platform, KaraFun, YouTube)
  - [ ] Baby Ketten Klub
  - [ ] Voicebox Lounge + Punchbowl Social (one platform adapter, two configs)
  - [ ] KaraFun
  - [ ] Capitol (Karanook platform adapter), once its API is reachable
  - [ ] Hallway PDX (derived from KaraFun; no adapter, just config)
  - [ ] YouTube
- [ ] GUI: streamed results with accept/reject, final summary
- [ ] Store confirmations
- [ ] Tests with fixtures

## Phase 2: A list
- [ ] List input (paste or file)
- [ ] Batch resolve and confirm
- [ ] Batch checks with concurrency limits and cache
- [ ] Table view with per-cell accept/reject
- [ ] CSV/Markdown export

## Blockers

- Capitol: songbook API host `karaoke.capitolpdx.com` has no DNS records (2026-12-09). Also broken in the user's browser, so it's down on Capitol's side. Recheck later.
- YouTube adapter needs an API key (Google Cloud project with YouTube Data API v3 enabled).
