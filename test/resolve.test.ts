import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bestAlbum,
  lineQuery,
  musicBrainzLink,
  queryWords,
  lineTier,
  rankForLine,
} from "../src/resolve/musicbrainz.ts";
import type { Song } from "../src/core/types.ts";

const s = (title: string, artist: string, recordings = 1): Song => ({ title, artist, recordings });
const titles = (songs: Song[]) => songs.map((x) => `${x.title} — ${x.artist}`);

test("queryWords: lowercase, apostrophes kept, punctuation and joining words dropped", () => {
  assert.deepEqual(queryWords("Don’t Stop Me Now - Queen"), ["don't", "stop", "me", "now", "queen"]);
  assert.deepEqual(queryWords("Jolene by Dolly Parton"), ["jolene", "dolly", "parton"]);
  assert.deepEqual(queryWords("Simon & Garfunkel"), ["simon", "garfunkel"]);
  assert.deepEqual(queryWords("Hey Ya! (OutKast)"), ["hey", "ya", "outkast"]);
  assert.deepEqual(queryWords("  ...  "), []);
});

test("lineQuery: every word in title or artist; fuzzy only for words of 4+ letters", () => {
  assert.equal(lineQuery("hey ya"), "(recording:hey OR artist:hey) AND (recording:ya OR artist:ya)");
  assert.equal(lineQuery("dont stop me", true).split(" AND ")[0], "(recording:dont~1 OR artist:dont~1)");
  assert.equal(lineQuery("dont stop me", true).split(" AND ")[2], "(recording:me OR artist:me)");
  assert.equal(lineQuery("x-ray"), "(recording:x\\-ray OR artist:x\\-ray)");
});

test("rankForLine: title + artist split first, then title-only, covers that name the artist last", () => {
  const groups = [
    s("Dancing in the Dark (Springsteen)", "Health&Beauty", 1),
    s("Dancing in the Dark", "Bruce Springsteen", 97),
    s("Springsteen", "Eric Church", 40),
  ];
  assert.equal(
    titles(rankForLine("springsteen dancing in the dark", groups))[0],
    "Dancing in the Dark — Bruce Springsteen",
  );
  assert.equal(
    titles(rankForLine("dancing in the dark springsteen", groups))[0],
    "Dancing in the Dark — Bruce Springsteen",
  );
});

test("rankForLine: 'the' and joining words don't spoil the artist match", () => {
  const groups = [s("Mr Brightside (Killers)", "Ben Monteith", 1), s("Mr. Brightside", "The Killers", 99)];
  assert.equal(titles(rankForLine("mr brightside the killers", groups))[0], "Mr. Brightside — The Killers");
  const sg = [s("The Boxer", "Some Band", 5), s("The Boxer", "Simon & Garfunkel", 80)];
  assert.equal(titles(rankForLine("the boxer simon and garfunkel", sg))[0], "The Boxer — Simon & Garfunkel");
  const stand = [s("Stand by Me", "Ben E. King", 50), s("Stand", "R.E.M.", 30)];
  assert.equal(titles(rankForLine("stand by me ben e king", stand))[0], "Stand by Me — Ben E. King");
});

test("rankForLine: title only keeps MusicBrainz grouping order (most recordings first)", () => {
  const groups = [s("Jolene", "Dolly Parton", 62), s("Jolene", "Zac Brown Band", 2)];
  assert.deepEqual(titles(rankForLine("jolene", groups)), ["Jolene — Dolly Parton", "Jolene — Zac Brown Band"]);
});

test("lineTier: title and artist both there = 0; bare title = 1; extra words = 2; title missing = 3", () => {
  const jolene = { title: "Jolene", artist: "Dolly Parton" };
  assert.equal(lineTier("jolene dolly parton", jolene), 0);
  assert.equal(lineTier("Dolly Parton - Jolene", jolene), 0);
  assert.equal(lineTier("jolene", jolene), 1);
  assert.equal(lineTier("jolene the white stripes", jolene), 2);
  assert.equal(lineTier("dolly parton 9 to 5", jolene), 3);
  assert.equal(lineTier("losing my religion rem", { title: "Losing My Religion", artist: "R.E.M." }), 0);
  assert.equal(lineTier("highway to hell acdc", { title: "Highway to Hell", artist: "AC/DC" }), 0);
});

test("musicBrainzLink: recording links and bare ids; other MusicBrainz links; anything else", () => {
  const id = "96fb5e4a-4983-4a4f-b492-28696192dfbe";
  for (const t of [
    `https://musicbrainz.org/recording/${id}`,
    `musicbrainz.org/recording/${id}/`,
    `https://beta.musicbrainz.org/recording/${id}?tab=x`,
    ` ${id.toUpperCase()} `,
  ])
    assert.deepEqual(musicBrainzLink(t), { kind: "recording", id }, t);
  assert.deepEqual(musicBrainzLink(`https://musicbrainz.org/work/${id}`), { kind: "other" });
  assert.equal(musicBrainzLink("my lullaby lion king"), undefined);
  assert.equal(musicBrainzLink(`https://example.com/recording/${id}`), undefined);
});

test("bestAlbum: the original album, not compilations or live; then the earliest", () => {
  const rel = (title: string, date: string, type: string, secondary: string[] = [], status = "Official") => ({
    title,
    date,
    status,
    "release-group": { title, "primary-type": type, "secondary-types": secondary },
  });
  const rec = (releases: ReturnType<typeof rel>[]) => ({ id: "x", title: "You May Be Right", releases });
  assert.equal(
    bestAlbum([
      rec([rel("The Hits", "2010", "Album", ["Compilation"]), rel("Live at Shea", "2011", "Album", ["Live"])]),
      rec([rel("Glass Houses", "", "Album"), rel("You May Be Right", "1980", "Single")]),
    ]),
    "Glass Houses",
  );
  assert.equal(
    bestAlbum([
      rec([
        rel("The Lion King 2", "2004", "Album", ["Soundtrack"]),
        rel("Return to Pride Rock", "1998", "Album", ["Soundtrack"]),
      ]),
    ]),
    "Return to Pride Rock",
  );
  assert.equal(bestAlbum([rec([])]), undefined);
});
