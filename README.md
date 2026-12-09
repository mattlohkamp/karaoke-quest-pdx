# karaoke-quest-pdx

Unified karaoke search for songs to sing in Portland, OR.

## What

Search for a song, confirm which one you mean, and see whether you can sing it at each service, with a link where possible:

- Baby Ketten Klub
- Punchbowl Social
- Voicebox Lounge
- KaraFun
- Hallway PDX (runs KaraFun)
- YouTube

## Usage

Command line for now (Node 23.6+):

```
npm install
npm start                                   # asks for a song, then for each service's matches
npm start -- --auto "Jolene" "Dolly Parton"  # no questions: top song, likely matches
```

Each run adds a row to `out/results.csv`: per service, a status (`yes` / `maybe` / `no` / `error`), the preferred link, and alternates. For YouTube it saves only the status and a YouTube search link, never video links (YouTube's API rules limit storing its data). YouTube needs `YOUTUBE_API_KEY`: copy `.env.example` to `.env` and fill it in.

Planned GUI: run the app, open it in your browser, then:

1. Type an artist and/or title.
2. Pick the right song from the matches.
3. Accept or reject what each service found.

Later: paste a list of songs and get a table, one row per song and one column per service.

## How it works

1. Look up the search in MusicBrainz to get a canonical song.
2. Check each service's songbook or catalog, scraping web pages where needed.
3. Show `yes` / `no` / `maybe` / `error` per service, with links, for you to confirm.

## License

See [LICENSE](LICENSE).
