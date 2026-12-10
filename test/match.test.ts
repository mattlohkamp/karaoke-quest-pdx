import { test } from "node:test";
import assert from "node:assert/strict";
import { artistStrength, coreArtist, coreTitle, flipArtist, norm, rate, otherArtists } from "../src/core/match.ts";

const springsteen = { title: "Dancing in the Dark", artist: "Bruce Springsteen" };

test("norm: case, accents, punctuation, &, leading 'the'", () => {
  assert.equal(norm("Beyoncé"), "beyonce");
  assert.equal(norm("Don’t Stop Believin'"), "dont stop believin");
  assert.equal(norm("Simon & Garfunkel"), "simon and garfunkel");
  assert.equal(norm("The Killers"), "killers");
});

test("coreTitle drops parentheticals and feat.", () => {
  assert.equal(coreTitle("Valerie ('68 Version)"), "valerie");
  assert.equal(coreTitle("Hey Ya! [Video]"), "hey ya");
  assert.equal(coreTitle("Empty Space feat. Someone"), "empty space");
});

test("flipArtist handles 'Last, First' and leaves other names alone", () => {
  assert.equal(flipArtist("Springsteen, Bruce"), "Bruce Springsteen");
  assert.equal(flipArtist("killers, the"), "the killers");
  assert.equal(flipArtist("Crosby, Stills, Nash & Young"), "Crosby, Stills, Nash & Young");
  assert.equal(flipArtist("Rihanna"), "Rihanna");
});

test("coreArtist strips KaraFun-style extras", () => {
  assert.equal(coreArtist("Rihanna (Home)"), "rihanna");
  assert.equal(coreArtist("Beatles, The"), "beatles");
});

test("artistStrength: exact, contained, different", () => {
  assert.equal(artistStrength("springsteen, bruce", "Bruce Springsteen"), 2);
  assert.equal(artistStrength("Bruce Springsteen & The E Street Band", "Bruce Springsteen"), 1);
  assert.equal(artistStrength("Rihanna", "Bruce Springsteen"), 0);
  // Word boundaries: "jo" is not inside "joji".
  assert.equal(artistStrength("Joji", "Jo"), 0);
});

test("rate: same song across services is yes", () => {
  assert.equal(rate(springsteen, "Dancing In The Dark", "Springsteen, Bruce").match, "yes");
  assert.equal(rate(springsteen, "dancing in the dark", "springsteen, bruce").match, "yes");
  assert.equal(rate(springsteen, "Dancing in the Dark (Live Barcelona)", "Bruce Springsteen").match, "yes");
});

test("rate: other artists and other songs are no", () => {
  assert.equal(rate(springsteen, "Dancing in the Dark", "Rihanna").match, "no");
  assert.equal(rate(springsteen, "Slow Dancing in the Dark", "Joji").match, "no");
  assert.equal(rate(springsteen, "Racing in the Street", "Bruce Springsteen").match, "no");
});

test("rate: longer title by the same artist is maybe", () => {
  assert.equal(rate(springsteen, "Dancing in the Dark Medley", "Bruce Springsteen").match, "maybe");
});

test("rate: plain title outranks a parenthetical version", () => {
  const valerie = { title: "Valerie", artist: "Amy Winehouse" };
  const plain = rate(valerie, "Valerie", "Amy Winehouse").score;
  const live = rate(valerie, "Valerie (Live BBC Radio 1 in Lounge)", "Amy Winehouse").score;
  assert.ok(plain > live);
});

test("rate: a venue crediting the song's album (a film) counts like the artist", () => {
  const song = { title: "Poor Unfortunate Souls", artist: "Pat Carroll", album: "The Little Mermaid" };
  assert.equal(rate(song, "Poor Unfortunate Souls", "The Little Mermaid (1989 film)").match, "yes");
  assert.equal(rate(song, "poor unfortunate souls", "disney (little mermaid)").match, "yes");
  assert.equal(
    rate({ ...song, album: undefined }, "Poor Unfortunate Souls", "The Little Mermaid (1989 film)").match,
    "no",
  );
  // a short album name can't stand in for the artist by accident
  assert.equal(rate({ title: "Hello", artist: "Adele", album: "25" }, "Hello", "Blink-25").match, "no");
});

test("otherArtists: exact-title entries by someone else, as maybe 'other artist'; other titles dropped", () => {
  const song = { title: "Poor Unfortunate Souls", artist: "Pat Carroll" };
  const h = (title: string, artist: string) => ({ title, artist, ...rate(song, title, artist) });
  const out = otherArtists(song, [
    h("Poor Unfortunate Souls", "The Little Mermaid (musical)"),
    h("Pobres almas en desgracia", "The Little Mermaid (2023 film)"),
    h("Poor Unfortunate Souls", "The Little Mermaid (musical)"),
  ]);
  assert.deepEqual(
    out.map((x: { title: string; match: string; detail?: string }) => [x.title, x.match, x.detail]),
    [["Poor Unfortunate Souls", "maybe", "other artist"]],
  );
});
