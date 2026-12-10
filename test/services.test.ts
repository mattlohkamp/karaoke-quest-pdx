import { test } from "node:test";
import assert from "node:assert/strict";
import * as bkk from "../src/services/babyketten.ts";
import * as kf from "../src/services/karafun.ts";
import * as vb from "../src/services/vbsongs.ts";
import * as yt from "../src/services/youtube.ts";
import { SERVICES } from "../src/services/index.ts";
import { groupRecordings, buildQuery } from "../src/resolve/musicbrainz.ts";
import { isDerived, keepLikely, statusFromAccepted, statusFromHits } from "../src/core/types.ts";

const song = { title: "Dancing in the Dark", artist: "Bruce Springsteen" };

test("Baby Ketten: rates private-room rows, drops duplicates, builds per-song links", () => {
  const row = { artist: "springsteen, bruce", title: "dancing in the dark", brand: "" };
  const hits = bkk.toHits(song, [row, { ...row }, { artist: "big daddy", title: "dancing in the dark", brand: "" }]);
  assert.equal(hits.length, 2);
  const s = hits.find((h) => h.artist === "springsteen, bruce")!;
  assert.equal(s.match, "yes");
  assert.equal(s.detail, undefined);
  assert.equal(s.url, "https://book.babyketten.com/info.html?artist=springsteen%2C+bruce&title=dancing+in+the+dark");
  assert.equal(hits.find((h) => h.artist === "big daddy")!.match, "no");
});

test("vbsongs: per-song links on each venue's own host", () => {
  const [h] = vb.toHits(
    song,
    [{ id: 2012, title: "Dancing In The Dark", artist: "Springsteen, Bruce", streaming: true }],
    "https://pbs-karaoke.com",
  );
  assert.equal(h.url, "https://pbs-karaoke.com/song/2012");
  assert.equal(h.match, "yes");
  assert.equal(h.detail, "streaming");
});

test("vbsongs: venue org ids are pinned (a wrong id fails silently with a different catalog)", () => {
  // Checked 2026-12-09; see PLAN.md. Change only if the venue's own site changes.
  assert.equal(vb.VOICEBOX.organization, "d00d11e681934f4688fdce9cebd5afce");
  assert.equal(vb.PUNCHBOWL.organization, "9cc5d9e233cf44a09e1075432dfc54f6");
  assert.notEqual(vb.VOICEBOX.organization, vb.PUNCHBOWL.organization);
});

test("KaraFun: parses song rows from search HTML", () => {
  const html = `
    <div class="song flex gap-3"><a href="https://www.karafun.com/karaoke/bruce-springsteen/dancing-in-the-dark/"><figure><img alt="x"/></figure></a>
      <div><a href="https://www.karafun.com/karaoke/bruce-springsteen/dancing-in-the-dark/" class="text4">Dancing in the Dark</a></div>
      <div><a href="https://www.karafun.com/karaoke/bruce-springsteen/">Bruce Springsteen</a></div></div>
    <div class="song flex gap-3">
      <div><a href="https://www.karafun.com/karaoke/rihanna/dancing-in-the-dark/">Dancing in the Dark</a></div>
      <div><a href="https://www.karafun.com/karaoke/rihanna/">Rihanna (Home)</a></div></div>
    <div class="artist"><a href="https://www.karafun.com/karaoke/joji/">Joji</a></div>`;
  const rows = kf.parseSearch(html);
  assert.deepEqual(rows, [
    {
      title: "Dancing in the Dark",
      artist: "Bruce Springsteen",
      url: "https://www.karafun.com/karaoke/bruce-springsteen/dancing-in-the-dark/",
    },
    {
      title: "Dancing in the Dark",
      artist: "Rihanna (Home)",
      url: "https://www.karafun.com/karaoke/rihanna/dancing-in-the-dark/",
    },
  ]);
  assert.deepEqual(
    kf.toHits(song, rows).map((h) => h.match),
    ["yes", "no"],
  );
});

test("YouTube: decodes titles; karaoke videos of the song are maybe, never yes", () => {
  const item = (videoId: string, title: string) => ({ id: { videoId }, snippet: { title, channelTitle: "Sing King" } });
  const hits = yt.toHits(song, [
    item("a1", "Bruce Springsteen - Dancing in the Dark (Karaoke Version)"),
    item("b2", "Bruce Springsteen - Dancing In The Dark (Official Video)"),
    item("c3", "Don&#39;t Stop Believin&#39; karaoke"),
  ]);
  assert.deepEqual(
    hits.map((h) => h.match),
    ["maybe", "no", "no"],
  );
  assert.equal(hits[0].url, "https://www.youtube.com/watch?v=a1");
  assert.equal(hits[2].title, "Don't Stop Believin' karaoke");
});

test("YouTube: no API key → error, not a crash", async () => {
  const saved = process.env.YOUTUBE_API_KEY;
  delete process.env.YOUTUBE_API_KEY;
  try {
    const r = await yt.youtube.check(song);
    assert.equal(r.status, "error");
    assert.match(r.note ?? "", /YOUTUBE_API_KEY/);
  } finally {
    if (saved !== undefined) process.env.YOUTUBE_API_KEY = saved;
  }
});

test("MusicBrainz: groups recordings into songs by title + primary artist", () => {
  const rec = (id: string, title: string, artist: string, date?: string) => ({
    id,
    title,
    "first-release-date": date,
    "artist-credit": [{ name: artist }],
  });
  const songs = groupRecordings([
    rec("live", "Dancing in the Dark", "Bruce Springsteen", "1985"),
    rec("orig", "Dancing in the Dark", "Bruce Springsteen", "1984"),
    rec("estreet", "Dancing in the Dark", "Bruce Springsteen", "2014"),
    rec("sinatra", "Dancing in the Dark", "Frank Sinatra", "1959"),
  ]);
  assert.equal(songs.length, 2);
  assert.equal(songs[0].artist, "Bruce Springsteen");
  assert.equal(songs[0].recordings, 3);
  assert.equal(songs[0].mbid, "orig");
  assert.equal(buildQuery('Say "Hi"', "X"), 'recording:"Say \\"Hi\\"" AND artist:"X"');
});

test("services: derived services point at a real checker", () => {
  const ids = new Set(SERVICES.filter((s) => !isDerived(s)).map((s) => s.id));
  for (const s of SERVICES) if (isDerived(s)) assert.ok(ids.has(s.sameAs), `${s.id} → ${s.sameAs}`);
});

test("KaraFun: 'Not yet available' suggestion rows become unavailable hits with no link", () => {
  const html = `
    <div class="song flex gap-3 song--suggest"><a class="suggest-vote" id="410637" href="/my/login.html"><svg></svg></a>
      <div><div><p class="text4 text-label-title truncate block">Call the Ships to Port</p></div>
      <div><span class="text5 text-label-subtitle truncate">Covenant</span> - <span class="text5 whitespace-nowrap">
        Not yet available
      </span></div></div></div>`;
  const rows = kf.parseSearch(html);
  assert.deepEqual(rows, [{ title: "Call the Ships to Port", artist: "Covenant", unavailable: true }]);
  const hits = kf.toHits({ title: "Call the Ships to Port", artist: "Covenant" }, rows);
  assert.equal(hits[0].match, "yes");
  assert.equal(hits[0].unavailable, true);
  assert.equal(hits[0].url, undefined);
  assert.equal(hits[0].detail, "Not yet available");
});

test("status: singable beats unavailable; unavailable beats no", () => {
  const h = (match: "yes" | "maybe" | "no", unavailable = false) => ({
    title: "t",
    artist: "a",
    match,
    score: 1,
    unavailable,
  });
  assert.equal(statusFromHits([h("yes", true)]), "unavailable");
  assert.equal(statusFromHits([h("yes", true), h("maybe")]), "maybe");
  assert.equal(statusFromHits([h("yes", true), h("yes")]), "yes");
  assert.equal(statusFromHits([h("no", true)]), "no");
  assert.equal(statusFromAccepted([h("yes", true)]), "unavailable");
  assert.equal(statusFromAccepted([h("yes", true), h("maybe")]), "yes");
  assert.equal(statusFromAccepted([]), "no");
  assert.deepEqual(
    keepLikely([h("yes", true), h("maybe")]).map((x) => x.unavailable),
    [false, true],
  );
});
