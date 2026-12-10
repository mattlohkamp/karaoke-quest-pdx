// What the user signed off on, remembered so they don't decide the same thing twice.
// Personal choices only ("I accepted this KaraFun entry for this song"), keyed by user so a hosted version can reuse the shape.
// Kept behind the Store interface: the server talks to it, the UI and the adapters never do (PLAN: hosted service).
// YouTube (showOnly) keeps only its verdict, never hits (PLAN Decisions: YouTube stores no API data).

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

export interface Store {
  get(user: string, song: Song): SongMemory | undefined;
  record(user: string, song: Song, signOffs: Record<string, SignOff>): void;
  /** Drop everything remembered about the song. */
  forget(user: string, song: Pick<Song, "title" | "artist">): void;
}

export const LOCAL_USER = "local";

/** Same song whatever recording MusicBrainz picked: artist + full title, normalized. */
export function songKey(song: Pick<Song, "title" | "artist">): string {
  return `${coreArtist(song.artist)}|${norm(song.title)}`;
}

/** A service entry's identity: its own page when it has one, else its normalized title, artist and detail. */
export function hitKey(h: Pick<Hit, "title" | "artist" | "url" | "detail">): string {
  return h.url || `~${norm(h.title)}|${coreArtist(h.artist)}|${h.detail ?? ""}`;
}

type StoreFile = { version: 1; users: Record<string, { songs: Record<string, SongMemory> }> };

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

  forget(user: string, song: Pick<Song, "title" | "artist">): void {
    const data = this.load();
    const songs = data.users[user]?.songs;
    if (!songs || !(songKey(song) in songs)) return;
    delete songs[songKey(song)];
    this.save(data);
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
