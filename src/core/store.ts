// What the user signed off on, remembered so they don't decide the same thing twice.
// Personal choices only ("I accepted this KaraFun entry for this song"), keyed by user so a hosted version can reuse the shape.
// Kept behind the Store interface: the server talks to it, the UI and the adapters never do (PLAN: hosted service).
// YouTube (showOnly) keeps only its verdict, never hits (PLAN Decisions: YouTube stores no API data).

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { coreArtist, norm } from "./match.ts";
import { OUT_DIR } from "./report.ts";
import type { Hit, Result, Song, Status } from "./types.ts";

export type Decision = "accepted" | "rejected";

/** One service's remembered sign-off for one song. */
export type ServiceMemory = {
  status: Status;
  decidedAt: string;
  /** hitKey → decision. Empty for showOnly services. */
  hits: Record<string, Decision>;
  /** Accepted hit keys, preferred first. */
  order: string[];
};

export type SongMemory = { song: Song; decidedAt: string; services: Record<string, ServiceMemory> };

/** What the front end sends for one service when saving. `rejected` is empty when the user didn't decide on the hits. */
export type SignOff = { status: Status; accepted: Hit[]; rejected: Hit[]; showOnly?: boolean };

/**
 * A song's last full check, as the services answered it (before the user's decisions are applied), so its review
 * view can be reopened without checking again. showOnly services (YouTube) are kept without their hits.
 */
export type KeptCheck = { song: Song; checkedAt: string; results: Result[] };

/** A named list of songs (by songKey), in the order they were added. */
export type Playlist = { id: string; name: string; songs: string[] };
/** The user's favorite songs and playlists (songKeys). */
export type Lists = { favorites: string[]; playlists: Playlist[] };

/** Everything forget() dropped for one song, so it can be put back (undo a delete). */
export type Forgotten = {
  key: string;
  memory?: SongMemory;
  check?: KeptCheck;
  favorite: boolean;
  /** The playlists it was in, and where. */
  lists: { id: string; index: number }[];
};

export interface Store {
  get(user: string, song: Song): SongMemory | undefined;
  record(user: string, song: Song, signOffs: Record<string, SignOff>): void;
  /** Drop everything remembered about the song, including favorite and playlist entries; returns what was dropped. */
  forget(user: string, song: Pick<Song, "title" | "artist">): Forgotten;
  /** Put back what forget() dropped. Lists deleted since are skipped; anything there again is left alone. */
  restore(user: string, songs: Forgotten[]): void;
  lists(user: string): Lists;
  setFavorite(user: string, key: string, on: boolean): void;
  createPlaylist(user: string, name: string): Playlist;
  renamePlaylist(user: string, id: string, name: string): boolean;
  deletePlaylist(user: string, id: string): boolean;
  /** Add or remove songs (one key or several); false when there's no such playlist. */
  setInPlaylist(user: string, id: string, keys: string | string[], on: boolean): boolean;
  /** Keep a check's results; with `merge`, only the services given are replaced (one service checked again). */
  keepCheck(user: string, song: Song, results: Result[], merge?: boolean): void;
  kept(user: string, key: string): KeptCheck | undefined;
  /** Every song the store knows (remembered or kept), by key. */
  knownSongs(user: string): Map<string, Song>;
}

export const LOCAL_USER = "local";

/** Same song whatever recording MusicBrainz picked: artist + full title, normalized. */
export function songKey(song: Pick<Song, "title" | "artist">): string {
  return `${coreArtist(song.artist)}|${norm(song.title)}`;
}

const slugPart = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "x";
/** The song's address in the page: "billy-joel/you-may-be-right" (from the song key, so versions share it). */
export function songSlug(song: Pick<Song, "title" | "artist">): string {
  return `${slugPart(coreArtist(song.artist))}/${slugPart(norm(song.title))}`;
}

/** A service entry's identity: its own page when it has one, else its normalized title, artist and detail. */
export function hitKey(h: Pick<Hit, "title" | "artist" | "url" | "detail">): string {
  return h.url || `~${norm(h.title)}|${coreArtist(h.artist)}|${h.detail ?? ""}`;
}

// favorites and playlists are optional: files written before they existed don't have them.
type UserData = {
  songs: Record<string, SongMemory>;
  favorites?: string[];
  playlists?: Playlist[];
  /** songKey → the song's last full check (absent for songs checked before checks were kept). */
  checks?: Record<string, KeptCheck>;
};
type StoreFile = { version: 1; users: Record<string, UserData> };

/** A playlist name: trimmed, one line, at most 80 characters. Empty means not allowed. */
export function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 80);
}

export class JsonStore implements Store {
  private file: string;
  constructor(file = join(OUT_DIR, "store.json")) {
    this.file = file;
  }

  private load(): StoreFile {
    if (!existsSync(this.file)) return { version: 1, users: {} };
    // Our own file, written by save().
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return JSON.parse(readFileSync(this.file, "utf8")) as StoreFile;
  }

  private save(data: StoreFile): void {
    mkdirSync(dirname(this.file), { recursive: true });
    // Write then rename, so a crash mid-write can't leave half a file.
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
    renameSync(tmp, this.file);
  }

  get(user: string, song: Song): SongMemory | undefined {
    return this.load().users[user]?.songs[songKey(song)];
  }

  record(user: string, song: Song, signOffs: Record<string, SignOff>): void {
    const data = this.load();
    const songs = (data.users[user] ??= { songs: {} }).songs;
    const now = new Date().toISOString();
    const mem: SongMemory = songs[songKey(song)] ?? { song, decidedAt: now, services: {} };
    mem.song = { title: song.title, artist: song.artist, mbid: song.mbid };
    mem.decidedAt = now;
    for (const [id, s] of Object.entries(signOffs)) {
      // Decisions on hits not shown this time are kept; this time's decisions win.
      const hits = s.showOnly ? {} : { ...mem.services[id]?.hits };
      if (!s.showOnly) {
        for (const h of s.rejected) hits[hitKey(h)] = "rejected";
        for (const h of s.accepted) hits[hitKey(h)] = "accepted";
      }
      const order = s.showOnly ? [] : s.accepted.map(hitKey);
      mem.services[id] = { status: s.status, decidedAt: now, hits, order };
    }
    songs[songKey(song)] = mem;
    this.save(data);
  }

  forget(user: string, song: Pick<Song, "title" | "artist">): Forgotten {
    const key = songKey(song);
    const data = this.load();
    const u = data.users[user];
    if (!u) return { key, favorite: false, lists: [] };
    const gone: Forgotten = {
      key,
      memory: u.songs[key],
      check: u.checks?.[key],
      favorite: !!u.favorites?.includes(key),
      lists: (u.playlists ?? []).flatMap((p) =>
        p.songs.includes(key) ? [{ id: p.id, index: p.songs.indexOf(key) }] : [],
      ),
    };
    delete u.songs[key];
    if (u.checks) delete u.checks[key];
    u.favorites = u.favorites?.filter((k) => k !== key);
    for (const p of u.playlists ?? []) p.songs = p.songs.filter((k) => k !== key);
    this.save(data);
    return gone;
  }

  restore(user: string, songs: Forgotten[]): void {
    this.update(user, (u) => {
      for (const f of songs) {
        if (f.memory && !u.songs[f.key]) u.songs[f.key] = f.memory;
        if (f.check && !u.checks?.[f.key]) (u.checks ??= {})[f.key] = f.check;
        if (f.favorite && !u.favorites?.includes(f.key)) u.favorites = [...(u.favorites ?? []), f.key];
        // Lowest place first, so each song lands where it was among the others put back.
        for (const at of f.lists.toSorted((a, b) => a.index - b.index)) {
          const p = u.playlists?.find((x) => x.id === at.id);
          if (p && !p.songs.includes(f.key)) p.songs.splice(Math.min(at.index, p.songs.length), 0, f.key);
        }
      }
    });
  }

  keepCheck(user: string, song: Song, results: Result[], merge = false): void {
    this.update(user, (u) => {
      const key = songKey(song);
      const before = merge ? (u.checks?.[key]?.results ?? []) : [];
      const ids = new Set(results.map((r) => r.serviceId));
      (u.checks ??= {})[key] = {
        song: { title: song.title, artist: song.artist, mbid: song.mbid, firstDate: song.firstDate, album: song.album },
        checkedAt: new Date().toISOString(),
        results: [...before.filter((r) => !ids.has(r.serviceId)), ...results],
      };
    });
  }

  kept(user: string, key: string): KeptCheck | undefined {
    return this.load().users[user]?.checks?.[key];
  }

  knownSongs(user: string): Map<string, Song> {
    const u = this.load().users[user];
    const all = new Map<string, Song>();
    for (const [k, m] of Object.entries(u?.songs ?? {})) all.set(k, m.song);
    for (const [k, c] of Object.entries(u?.checks ?? {})) all.set(k, c.song);
    return all;
  }

  private hasPlaylist(user: string, id: string): boolean {
    return this.lists(user).playlists.some((p) => p.id === id);
  }

  /** Load, change one user's data, save. */
  private update<T>(user: string, fn: (u: UserData) => T): T {
    const data = this.load();
    const result = fn((data.users[user] ??= { songs: {} }));
    this.save(data);
    return result;
  }

  lists(user: string): Lists {
    const u = this.load().users[user];
    return { favorites: u?.favorites ?? [], playlists: u?.playlists ?? [] };
  }

  setFavorite(user: string, key: string, on: boolean): void {
    this.update(user, (u) => {
      const favs = (u.favorites ?? []).filter((k) => k !== key);
      u.favorites = on ? [...favs, key] : favs;
    });
  }

  createPlaylist(user: string, name: string): Playlist {
    const clean = cleanName(name);
    if (!clean) throw new Error("A list needs a name.");
    return this.update(user, (u) => {
      const p: Playlist = { id: randomUUID(), name: clean, songs: [] };
      (u.playlists ??= []).push(p);
      return p;
    });
  }

  renamePlaylist(user: string, id: string, name: string): boolean {
    const clean = cleanName(name);
    if (!clean) throw new Error("A list needs a name.");
    if (!this.hasPlaylist(user, id)) return false; // nothing to change: don't write
    return this.update(user, (u) => {
      const p = u.playlists?.find((x) => x.id === id);
      if (p) p.name = clean;
      return !!p;
    });
  }

  deletePlaylist(user: string, id: string): boolean {
    if (!this.hasPlaylist(user, id)) return false;
    return this.update(user, (u) => {
      const before = u.playlists?.length ?? 0;
      u.playlists = (u.playlists ?? []).filter((p) => p.id !== id);
      return u.playlists.length < before;
    });
  }

  setInPlaylist(user: string, id: string, keys: string | string[], on: boolean): boolean {
    if (!this.hasPlaylist(user, id)) return false;
    const list = typeof keys === "string" ? [keys] : keys;
    return this.update(user, (u) => {
      const p = u.playlists?.find((x) => x.id === id);
      if (!p) return false;
      // Adding a song that's already there keeps its place (an import re-adds songs it skipped).
      if (on) p.songs = [...p.songs, ...list.filter((k, i) => !p.songs.includes(k) && list.indexOf(k) === i)];
      else p.songs = p.songs.filter((k) => !list.includes(k));
      return true;
    });
  }
}

/** A check result with the user's earlier decisions attached. */
export type RememberedResult = Omit<Result, "hits"> & {
  remembered?: { status: Status; decidedAt: string };
  hits: (Hit & { decision?: Decision })[];
};

/**
 * Mark each hit with the earlier decision, and put earlier accepted hits first (preferred first),
 * so they're among the hits the GUI shows.
 */
export function applyMemory(r: Result, mem: ServiceMemory | undefined): RememberedResult {
  if (!mem) return r;
  const hits = r.hits.map((h) => ({ ...h, decision: mem.hits[hitKey(h)] }));
  const rank = (h: Hit) => {
    const i = mem.order.indexOf(hitKey(h));
    return i < 0 ? Infinity : i;
  };
  const sorted = hits
    .map((h, i) => ({ h, i }))
    .toSorted((a, b) => rank(a.h) - rank(b.h) || a.i - b.i)
    .map((x) => x.h);
  return { ...r, hits: sorted, remembered: { status: mem.status, decidedAt: mem.decidedAt } };
}
