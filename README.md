# karaoke-quest

Unified karaoke search for songs to sing in Portland, OR.

## What

Search for a song, confirm which one you mean, and see whether you can sing it at each service, with a link where possible:

- Baby Ketten Klub
- Punchbowl Social
- Voicebox Lounge
- KaraFun
- YouTube

## Usage

Try the spike (Node 23.6+): `npm run spike` from anywhere in the project. It checks one song against Voicebox and writes `out/spike-results.csv`.

Planned: run the app, open it in your browser, then:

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
