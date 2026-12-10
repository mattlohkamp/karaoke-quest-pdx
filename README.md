# karaoke-quest-pdx

Unified karaoke search for songs to sing in Portland, OR.

## What

Search for a song, confirm which one you mean, and see whether you can sing it at each service, with a link where possible:

- Baby Ketten Klub (private rooms)
- Punchbowl Social
- Voicebox Lounge
- KaraFun
- Hallway PDX (runs KaraFun)
- YouTube

## Usage

Needs Node 23.6+. Run `npm install` once.

**In your browser:** double-click `start-gui.bat` (Windows), or run `npm run gui`. Either starts the app on http://localhost:5178/ and opens it (`npm run gui -- --no-open` to skip that; `PORT=<n>` for another port). Then:

1. Type a title, and the artist if you know it.
2. Pick the right song from the MusicBrainz matches.
3. Results come in per service. Tick the versions that really are this song; ★ marks your preferred one. "None of these" marks a service `no`.
4. Save.

**Results** (the tab at the top, or http://localhost:5178/#results) shows everything saved as a table: click a column header to sort, type to filter, pick a status under a service to show only those. By default only the latest check of each song is shown.

**On the command line:**

```
npm start                                   # asks for a song, then for each service's matches
npm start -- --auto "Jolene" "Dolly Parton"  # no questions: top song, likely matches
```

Either way, each song you save adds a row to `out/results.csv`: per service, a status (`yes` / `maybe` / `unavailable` / `no` / `error`; `unavailable` = the service lists the song but you can't sing it yet), the preferred link, and alternates. For YouTube it saves only the status and a YouTube search link, never video links (YouTube's API rules limit storing its data). YouTube needs `YOUTUBE_API_KEY`: copy `.env.example` to `.env` and fill it in.

Later: paste a list of songs and get a table, one row per song and one column per service.

## How it works

1. Look up the search in MusicBrainz to get a canonical song.
2. Check each service's songbook or catalog, scraping web pages where needed.
3. Show `yes` / `no` / `maybe` / `error` per service, with links, for you to confirm.

## License

See [LICENSE](LICENSE).
