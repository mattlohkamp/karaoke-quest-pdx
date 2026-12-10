import assert from "node:assert/strict";
import { test } from "node:test";

// @ts-expect-error -- plain browser JS module without types
import { exportTable, importLines, parseCsv, toCsv, toMarkdown } from "../web/exchange.js";

const services = [
  { id: "karafun", name: "KaraFun" },
  { id: "youtube", name: "YouTube" },
];
const rows = [
  {
    song_key: "dolly parton|jolene",
    song_title: "Jolene",
    song_artist: "Dolly Parton",
    karafun: "yes",
    karafun_url: "https://www.karafun.com/song/1",
    youtube: "maybe",
    youtube_url: "https://www.youtube.com/results?search_query=a+b",
    checked_at: "2026-12-09T19:18:18.772Z",
  },
  {
    song_key: "crosby, stills & nash|suite: judy blue eyes",
    song_title: 'Suite: "Judy Blue Eyes"',
    song_artist: "Crosby, Stills & Nash",
    karafun: "no",
    youtube: "maybe",
    checked_at: "2026-12-10T08:00:00.000Z",
  },
];
const opts = {
  favorite: (k: string) => k.startsWith("dolly"),
  listNames: (k: string) => (k.startsWith("dolly") ? ["Duets", "Country | Western"] : []),
};

test("exportTable: one row per song, status per service, date only", () => {
  const t = exportTable(rows, services, opts);
  assert.deepEqual(t[0], ["Song", "Artist", "Favorite", "Lists", "KaraFun", "YouTube", "Checked"]);
  assert.deepEqual(t[1], ["Jolene", "Dolly Parton", "yes", "Duets, Country | Western", "yes", "maybe", "2026-12-09"]);
  const withLinks = exportTable(rows, services, { ...opts, links: true });
  assert.deepEqual(withLinks[0].slice(4, 8), ["KaraFun", "KaraFun link", "YouTube", "YouTube link"]);
  assert.equal(withLinks[2][5], "");
});

test("toCsv: quotes commas and quotes; parseCsv reads it back", () => {
  const t = exportTable(rows, services, opts);
  const csv = toCsv(t);
  assert.match(csv, /"Suite: ""Judy Blue Eyes""","Crosby, Stills & Nash"/);
  assert.deepEqual(parseCsv(csv), t);
});

test("toMarkdown: escapes pipes, links cells", () => {
  const md = toMarkdown(exportTable(rows, services, opts), (r: number, c: number) =>
    r === 0 && c === 4 ? rows[0].karafun_url : "",
  );
  const lines = md.trim().split("\n");
  assert.equal(lines[0], "| Song | Artist | Favorite | Lists | KaraFun | YouTube | Checked |");
  assert.equal(lines[1], "| --- | --- | --- | --- | --- | --- | --- |");
  assert.match(lines[2], /Country \\\| Western/);
  assert.match(lines[2], /\[yes\]\(https:\/\/www\.karafun\.com\/song\/1\)/);
});

test("importLines: our own CSV and Markdown exports load back as title + artist", () => {
  const t = exportTable(rows, services, opts);
  const want = ["Jolene Dolly Parton", 'Suite: "Judy Blue Eyes" Crosby, Stills & Nash'];
  assert.deepEqual(importLines(String.fromCharCode(0xfeff) + toCsv(t), "songs.csv"), want);
  assert.deepEqual(
    importLines(
      toMarkdown(t, () => "https://x.test/a"),
      "songs.md",
    ),
    want,
  );
  assert.deepEqual(importLines(toCsv(t), "pasted.txt"), want, "a CSV with a Song header, whatever the name");
});

test("importLines: results.csv columns, other headers, plain text", () => {
  assert.deepEqual(importLines("checked_at,song_title,song_artist\nx,Hey Ya,OutKast\n", "results.csv"), [
    "Hey Ya OutKast",
  ]);
  assert.deepEqual(importLines("Artist,Title\nQueen,Bohemian Rhapsody\n", "a.csv"), ["Bohemian Rhapsody Queen"]);
  assert.deepEqual(importLines("Jolene,Dolly Parton\nHey Ya,OutKast", "a.csv"), [
    "Jolene Dolly Parton",
    "Hey Ya OutKast",
  ]);
  assert.deepEqual(importLines("1. Jolene\r\n\r\n- Hey Ya, OutKast\n", "list.txt"), ["1. Jolene", "- Hey Ya, OutKast"]);
});
