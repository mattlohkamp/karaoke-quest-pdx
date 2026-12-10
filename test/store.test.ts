import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyMemory, hitKey, JsonStore, songKey, songSlug } from "../src/core/store.ts";
import type { Hit, Result } from "../src/core/types.ts";

const hit = (title: string, url?: string, artist = "Dolly Parton"): Hit => ({
  title,
  artist,
  url,
  match: "yes",
  score: 8,
});
const song = { title: "Jolene", artist: "Dolly Parton", mbid: "abc" };

function withStore(fn: (s: JsonStore, file: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "kq-store-"));
  try {
    fn(new JsonStore(join(dir, "store.json")), join(dir, "store.json"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("songKey: same song whatever the spelling or recording", () => {
  assert.equal(
    songKey({ title: "Jolene", artist: "Dolly Parton" }),
    songKey({ title: "JOLENE", artist: "Parton, Dolly" }),
  );
  assert.notEqual(
    songKey({ title: "Jolene", artist: "Dolly Parton" }),
    songKey({ title: "Jolene", artist: "The White Stripes" }),
  );
});

test("hitKey: url when there is one, else title + artist + detail", () => {
  assert.equal(hitKey(hit("Jolene", "https://kf/1")), "https://kf/1");
  assert.equal(hitKey(hit("Jolene")), hitKey({ title: "jolene", artist: "Parton, Dolly" }));
  assert.notEqual(hitKey({ ...hit("Jolene"), detail: "private rooms" }), hitKey(hit("Jolene")));
});

test("record + get: accepted order, rejections, other users kept apart", () =>
  withStore((store) => {
    const a = hit("Jolene", "https://kf/1"),
      b = hit("Jolene (Live)", "https://kf/2"),
      c = hit("Jolene", "https://kf/3", "Cake");
    store.record("local", song, { karafun: { status: "yes", accepted: [b, a], rejected: [c] } });
    const mem = store.get("local", { title: "jolene", artist: "dolly parton" })!;
    assert.deepEqual(mem.services.karafun.order, ["https://kf/2", "https://kf/1"]);
    assert.equal(mem.services.karafun.hits["https://kf/3"], "rejected");
    assert.equal(store.get("someone-else", song), undefined);
  }));

test("record: a later save wins per hit, decisions on hits not shown again are kept", () =>
  withStore((store) => {
    const a = hit("Jolene", "https://kf/1"),
      b = hit("Jolene (Live)", "https://kf/2");
    store.record("local", song, { karafun: { status: "yes", accepted: [a, b], rejected: [] } });
    store.record("local", song, { karafun: { status: "no", accepted: [], rejected: [a] } });
    const k = store.get("local", song)!.services.karafun;
    assert.equal(k.status, "no");
    assert.equal(k.hits["https://kf/1"], "rejected");
    assert.equal(k.hits["https://kf/2"], "accepted");
    assert.deepEqual(k.order, []);
  }));

test("record: showOnly services keep only the verdict, nothing from the hits", () =>
  withStore((store, file) => {
    const v = hit("Jolene karaoke", "https://www.youtube.com/watch?v=aaa");
    store.record("local", song, { youtube: { status: "yes", accepted: [v], rejected: [], showOnly: true } });
    const y = store.get("local", song)!.services.youtube;
    assert.equal(y.status, "yes");
    assert.deepEqual(y.hits, {});
    assert.deepEqual(y.order, []);
    assert.ok(!readFileSync(file, "utf8").includes("watch?v="));
  }));

test("applyMemory: marks decisions and moves earlier accepted hits first, preferred first", () => {
  const hits = [hit("A", "u1"), hit("B", "u2"), hit("C", "u3"), hit("D", "u4")];
  const r: Result = { serviceId: "karafun", status: "yes", hits };
  const out = applyMemory(r, {
    status: "yes",
    decidedAt: "2026-12-09T00:00:00Z",
    hits: { u3: "accepted", u4: "accepted", u1: "rejected" },
    order: ["u4", "u3"],
  });
  assert.deepEqual(
    out.hits.map((h) => h.url),
    ["u4", "u3", "u1", "u2"],
  );
  assert.deepEqual(
    out.hits.map((h) => h.decision),
    ["accepted", "accepted", "rejected", undefined],
  );
  assert.equal(out.remembered?.status, "yes");
  assert.equal(applyMemory(r, undefined), r);
});

test("forget: drops one song, keeps the others", () =>
  withStore((store) => {
    const other = { title: "Valerie", artist: "Amy Winehouse" };
    store.record("local", song, { karafun: { status: "yes", accepted: [], rejected: [] } });
    store.record("local", other, { karafun: { status: "yes", accepted: [], rejected: [] } });
    store.forget("local", { title: "JOLENE", artist: "Parton, Dolly" });
    assert.equal(store.get("local", song), undefined);
    assert.ok(store.get("local", other));
    store.forget("local", song); // already gone: no error
  }));

test("favorites: star and unstar, no duplicates", () =>
  withStore((store) => {
    store.setFavorite("local", "a", true);
    store.setFavorite("local", "a", true);
    store.setFavorite("local", "b", true);
    assert.deepEqual(store.lists("local").favorites, ["a", "b"]);
    store.setFavorite("local", "a", false);
    assert.deepEqual(store.lists("local").favorites, ["b"]);
    assert.deepEqual(store.lists("nobody"), { favorites: [], playlists: [] });
  }));

test("playlists: create, add/remove songs, rename, delete; names are cleaned and required", () =>
  withStore((store) => {
    const p = store.createPlaylist("local", "  Duets \n night ");
    assert.equal(p.name, "Duets night");
    assert.throws(() => store.createPlaylist("local", "   "), /needs a name/);
    assert.ok(store.setInPlaylist("local", p.id, "a", true));
    assert.ok(store.setInPlaylist("local", p.id, "b", true));
    assert.ok(store.setInPlaylist("local", p.id, "a", true)); // already in: keeps its place, no duplicate
    assert.deepEqual(store.lists("local").playlists[0].songs, ["a", "b"]);
    store.setInPlaylist("local", p.id, "b", false);
    assert.deepEqual(store.lists("local").playlists[0].songs, ["a"]);
    assert.equal(store.setInPlaylist("local", "nope", "a", true), false);
    // several at once: new ones appended in order, ones already there keep their place, repeats once
    assert.ok(store.setInPlaylist("local", p.id, ["c", "a", "d", "c"], true));
    assert.deepEqual(store.lists("local").playlists[0].songs, ["a", "c", "d"]);
    assert.ok(store.setInPlaylist("local", p.id, ["a", "d"], false));
    assert.deepEqual(store.lists("local").playlists[0].songs, ["c"]);
    assert.ok(store.setInPlaylist("local", p.id, "a", true));
    assert.ok(store.renamePlaylist("local", p.id, "Duets"));
    assert.equal(store.lists("local").playlists[0].name, "Duets");
    assert.ok(store.deletePlaylist("local", p.id));
    assert.equal(store.deletePlaylist("local", p.id), false);
    assert.deepEqual(store.lists("local").playlists, []);
  }));

test("forget: also takes the song off favorites and every playlist", () =>
  withStore((store) => {
    const key = songKey(song);
    store.record("local", song, { karafun: { status: "yes", accepted: [], rejected: [] } });
    store.setFavorite("local", key, true);
    store.setFavorite("local", "other", true);
    const p = store.createPlaylist("local", "Mine");
    store.setInPlaylist("local", p.id, key, true);
    store.forget("local", song);
    assert.deepEqual(store.lists("local").favorites, ["other"]);
    assert.deepEqual(store.lists("local").playlists[0].songs, []);
  }));

test("songSlug: artist/title, readable, shared by spellings of the same song", () => {
  assert.equal(songSlug({ title: "You May Be Right", artist: "Billy Joel" }), "billy-joel/you-may-be-right");
  assert.equal(
    songSlug({ title: "Twin Cinema", artist: "The New Pornographers" }),
    songSlug({ title: "twin cinema", artist: "New Pornographers" }),
  );
  assert.match(songSlug({ title: "Hey Ya!", artist: "OutKast" }), /^[a-z0-9-]+\/[a-z0-9-]+$/);
});

test("keepCheck + kept: full check kept; merge replaces one service; forget drops it", () =>
  withStore((store) => {
    const r = (serviceId: string, status: Result["status"], n: number): Result => ({
      serviceId,
      status,
      hits: Array.from({ length: n }, (_, i) => hit(`Jolene ${i}`)),
    });
    store.keepCheck("local", song, [r("karafun", "yes", 2), r("youtube", "maybe", 0)]);
    assert.equal(store.kept("local", songKey(song))?.results.length, 2);
    store.keepCheck("local", song, [r("youtube", "yes", 0)], true);
    const k = store.kept("local", songKey(song));
    assert.deepEqual(
      k?.results.map((x) => [x.serviceId, x.status, x.hits.length]),
      [
        ["karafun", "yes", 2],
        ["youtube", "yes", 0],
      ],
    );
    assert.ok(store.knownSongs("local").has(songKey(song)));
    store.forget("local", song);
    assert.equal(store.kept("local", songKey(song)), undefined);
  }));

test("restore: puts back what forget dropped, list places included; skips deleted lists; twice is harmless", () =>
  withStore((store) => {
    const key = songKey(song);
    store.record("local", song, { karafun: { status: "yes", accepted: [], rejected: [] } });
    store.keepCheck("local", song, []);
    store.setFavorite("local", key, true);
    const a = store.createPlaylist("local", "A");
    const b = store.createPlaylist("local", "B");
    store.setInPlaylist("local", a.id, ["x", key, "y"], true);
    store.setInPlaylist("local", b.id, key, true);
    const gone = store.forget("local", song);
    assert.equal(gone.favorite, true);
    assert.deepEqual(gone.lists, [
      { id: a.id, index: 1 },
      { id: b.id, index: 0 },
    ]);
    store.deletePlaylist("local", b.id);
    store.restore("local", [gone]);
    store.restore("local", [gone]);
    assert.ok(store.get("local", song));
    assert.ok(store.kept("local", key));
    assert.deepEqual(store.lists("local").favorites, [key]);
    assert.deepEqual(
      store.lists("local").playlists.map((p) => p.songs),
      [["x", key, "y"]],
    );
  }));
