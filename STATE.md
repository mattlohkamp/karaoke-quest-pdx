# STATE

Progress through [PLAN.md](PLAN.md). Update this when starting or finishing a task.

Status key: `[ ]` todo · `[~]` in progress · `[x]` done · `[-]` dropped

_Last updated: 2026-12-09_

## Now

- Docs created; GUI flow, stack, local-web-app decision, and hosted-service direction recorded in PLAN. Next: Phase 0 scaffold, and investigate how each service publishes its songbook.

## Phase 0: Setup
- [x] Choose direction: TypeScript/Node + headless browser (Playwright or Puppeteer), web GUI
- [ ] Scaffold server, web UI, shared types (Song, Adapter, Result)
- [ ] Test runner, lint, format
- [ ] Playwright with permanent profile

## Phase 1: One song
- [ ] MusicBrainz resolver
- [ ] GUI: search and confirm song
- [ ] Investigate services
  - [ ] Baby Ketten Klub
  - [ ] Punchbowl Social
  - [ ] Voicebox Lounge
  - [ ] KaraFun
  - [ ] YouTube
- [ ] Adapters
  - [ ] KaraFun
  - [ ] Baby Ketten Klub
  - [ ] Punchbowl Social
  - [ ] Voicebox Lounge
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

None.
