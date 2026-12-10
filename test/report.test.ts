import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildRow,
  deleteResults,
  fillDerived,
  readResults,
  restoreResults,
  writeCsv,
  type Final,
} from "../src/core/report.ts";
import { parseCsv } from "../src/core/csv.ts";
import { firstStart } from "../src/core/launch.ts";
import { makeThrottle } from "../src/core/http.ts";
import { quotaDay, readUsage, recordRequest, usageSummary } from "../src/core/usage.ts";
import type { Hit, Service } from "../src/core/types.ts";

const hit = (url: string): Hit => ({ title: "Jolene", artist: "Dolly Parton", url, match: "yes", score: 8 });
const services: Service[] = [
  { id: "karafun", name: "KaraFun", check: async () => ({ serviceId: "karafun", status: "no", hits: [] }) },
  { id: "hallway", name: "Hallway PDX", sameAs: "karafun" },
  {
    id: "youtube",
    name: "YouTube",
    showOnly: true,
    check: async () => ({ serviceId: "youtube", status: "no", hits: [] }),
  },
];
const song = { title: "Jolene", artist: "Dolly Parton", mbid: "abc" };

function finals(): Map<string, Final> {
  const f = new Map<string, Final>([
    ["karafun", { status: "yes", preferred: hit("https://kf/1"), alternates: [hit("https://kf/2")] }],
    [
      "youtube",
      {
        status: "yes",
        preferred: hit("https://www.youtube.com/watch?v=aaa"),
        alternates: [hit("https://www.youtube.com/watch?v=bbb")],
        searchUrl: "https://www.youtube.com/results?search_query=jolene",
      },
    ],
  ]);
  fillDerived(services, f);
  return f;
}

test("buildRow: links for normal services, derived copies its source", () => {
  const row = buildRow(services, { title: "jolene", artist: "" }, song, finals());
  assert.equal(row.karafun, "yes");
  assert.equal(row.karafun_url, "https://kf/1");
  assert.equal(row.karafun_alts, "https://kf/2");
  assert.equal(row.hallway, "yes");
  assert.equal(row.hallway_url, "https://kf/1");
});

test("buildRow: showOnly services store the verdict and search link, never hit links", () => {
  const row = buildRow(services, { title: "jolene", artist: "" }, song, finals());
  assert.equal(row.youtube, "yes");
  assert.equal(row.youtube_url, "https://www.youtube.com/results?search_query=jolene");
  assert.equal(row.youtube_alts, "");
  assert.ok(!Object.values(row).some((v) => v.includes("watch?v=")));
});

test("writeCsv: header once, quotes cells with commas", () => {
  const dir = mkdtempSync(join(tmpdir(), "kqp-test-"));
  try {
    const row = { a: "x", b: "y, z" };
    const file = writeCsv(row, dir);
    writeCsv(row, dir);
    assert.equal(readFileSync(file, "utf8"), 'a,b\nx,"y, z"\nx,"y, z"\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildRow: an unavailable song links the service's search", () => {
  const f = finals();
  f.set("karafun", {
    status: "unavailable",
    preferred: { ...hit(""), url: undefined, unavailable: true },
    alternates: [],
    searchUrl: "https://kf/search?q=x",
  });
  fillDerived(services, f);
  const row = buildRow(services, { title: "x", artist: "" }, song, f);
  assert.equal(row.karafun, "unavailable");
  assert.equal(row.karafun_url, "https://kf/search?q=x");
  assert.equal(row.hallway, "unavailable");
});

test("parseCsv: quotes, commas, doubled quotes, newlines, CRLF", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi"""\n"two\nlines",\n'), [
    ["a", "b"],
    ["x, y", 'say "hi"'],
    ["two\nlines", ""],
  ]);
});

test("readResults: reads every results*.csv, round-trips writeCsv", () => {
  const dir = mkdtempSync(join(tmpdir(), "kqp-test-"));
  try {
    writeCsv({ a: "1", b: "x, y" }, dir);
    writeCsv({ a: "2", c: "new column" }, dir); // header differs → second file
    const rows = readResults(dir);
    assert.equal(rows.length, 2);
    assert.deepEqual({ a: rows[0].a, b: rows[0].b }, { a: "1", b: "x, y" });
    assert.equal(rows[1].c, "new column");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("deleteResults: removes only the named checks, keeps the header, ignores files that aren't ours", () => {
  const dir = mkdtempSync(join(tmpdir(), "kqp-test-"));
  try {
    const row = (t: string, title: string) => ({ checked_at: t, song_title: title, note: "a, b" });
    const file = writeCsv(row("2026-12-09T01:00:00.000Z", "Jolene"), dir);
    writeCsv(row("2026-12-09T02:00:00.000Z", "Valerie"), dir);
    writeCsv(row("2026-12-09T03:00:00.000Z", "Jolene"), dir);
    const removed = deleteResults(
      [
        { file: "results.csv", checked_at: "2026-12-09T01:00:00.000Z" },
        { file: "results.csv", checked_at: "2026-12-09T03:00:00.000Z" },
        { file: "../results.csv", checked_at: "2026-12-09T02:00:00.000Z" },
      ],
      dir,
    );
    assert.deepEqual(
      removed.map((r) => r.song_title),
      ["Jolene", "Jolene"],
    );
    assert.equal(readFileSync(file, "utf8"), 'checked_at,song_title,note\n2026-12-09T02:00:00.000Z,Valerie,"a, b"\n');
    assert.deepEqual(deleteResults([{ file: "results.csv", checked_at: "nope" }], dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("usage: counts per API per Pacific day, rate-limited separately, resets on a new day", () => {
  const dir = mkdtempSync(join(tmpdir(), "kqp-test-"));
  const file = join(dir, "sub", "usage.json");
  try {
    // 2026-12-10 07:59 UTC is still 2026-12-09 in Pacific (UTC-8); 08:00 UTC is the next quota day.
    const late = new Date("2026-12-10T07:59:00Z"),
      next = new Date("2026-12-10T08:00:00Z");
    assert.equal(quotaDay(late), "2026-12-09");
    assert.equal(quotaDay(next), "2026-12-10");
    recordRequest("YouTube", false, file, late);
    recordRequest("YouTube", false, file, late);
    recordRequest("MusicBrainz", true, file, late);
    recordRequest("MusicBrainz", false, file, late);
    const u = usageSummary(file, late);
    assert.deepEqual(u.youtube, { requests: 2, limited: 0, units: 200, limit: 10_000 });
    assert.deepEqual(u.musicbrainz, { requests: 2, limited: 1 });
    assert.deepEqual(readUsage(file, next).apis, {});
    recordRequest("YouTube", false, file, next);
    assert.equal(usageSummary(file, next).youtube.requests, 1);
    // First-ever file: partial day, says since when. Rolled over to a new day: whole day, no since.
    assert.equal(usageSummary(file, late).since, undefined); // file now holds the next day
    assert.equal(usageSummary(file, next).since, undefined);
    const fresh = join(dir, "fresh.json");
    recordRequest("YouTube", false, fresh, late);
    assert.equal(usageSummary(fresh, late).since, late.toISOString());
    assert.equal(usageSummary(fresh, next).since, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("firstStart: true once per launch id, false on restarts, true again for a new launch", () => {
  const dir = mkdtempSync(join(tmpdir(), "kqp-test-"));
  try {
    const marker = join(dir, "sub", ".gui-launch");
    assert.equal(firstStart(marker, 100), true);
    assert.equal(firstStart(marker, 100), false);
    assert.equal(firstStart(marker, 100), false);
    assert.equal(firstStart(marker, 200), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("makeThrottle: calls start at least the gap apart, in order", async () => {
  const wait = makeThrottle(40);
  const t0 = Date.now();
  const starts: number[] = [];
  await Promise.all(
    [1, 2, 3].map(async () => {
      await wait();
      starts.push(Date.now() - t0);
    }),
  );
  assert.ok(starts[0] < 20, `first call shouldn't wait (${starts[0]} ms)`);
  assert.ok(starts[1] >= 35 && starts[2] >= 75, `spaced out: ${starts.join(", ")} ms`);
});

test("restoreResults: deleted rows go back into their file; twice adds nothing; a bad file name isn't used", () => {
  const dir = mkdtempSync(join(tmpdir(), "kqp-test-"));
  try {
    const row = (t: string, title: string) => ({ checked_at: t, song_title: title, note: "a, b" });
    writeCsv(row("2026-12-09T01:00:00.000Z", "Jolene"), dir);
    writeCsv(row("2026-12-09T02:00:00.000Z", "Valerie"), dir);
    const removed = deleteResults([{ file: "results.csv", checked_at: "2026-12-09T01:00:00.000Z" }], dir);
    assert.equal(restoreResults(removed, dir), 1);
    assert.equal(restoreResults(removed, dir), 0);
    assert.deepEqual(
      readResults(dir).map((r) => [r.file, r.song_title, r.note]),
      [
        ["results.csv", "Valerie", "a, b"],
        ["results.csv", "Jolene", "a, b"],
      ],
    );
    assert.equal(restoreResults([{ ...row("2026-12-09T05:00:00.000Z", "Hello"), file: "../evil.csv" }], dir), 1);
    assert.deepEqual(readResults(dir).at(-1)?.file, "results.csv");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
