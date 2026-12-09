// Core types shared by the resolver, the service checkers and the front ends.

/** A song the user confirmed (from MusicBrainz). */
export type Song = {
  title: string;
  artist: string;
  mbid?: string;
  firstDate?: string;
  recordings?: number;
};

/** How well one service entry matches the song. */
export type Match = "yes" | "maybe" | "no";

/** One entry a service returned for the song. */
export type Hit = {
  title: string;
  artist: string;
  url?: string;
  match: Match;
  score: number;
  /** Service-specific extra, e.g. "main room + private rooms". */
  detail?: string;
};

export type Status = "yes" | "maybe" | "no" | "error";

/** What one service check found, before the user signs off. */
export type Result = {
  serviceId: string;
  status: Status;
  hits: Hit[];
  /** A link to the service's own search for this song, when there is one. */
  searchUrl?: string;
  note?: string;
};

/** A service we query. */
export type Checker = {
  id: string;
  name: string;
  /** Hits may be shown but never stored: saved results keep only the status and searchUrl (YouTube's 30-day API data rule). */
  showOnly?: boolean;
  check(song: Song): Promise<Result>;
};

/** A venue that runs another service's catalog (e.g. Hallway PDX runs KaraFun). */
export type Derived = {
  id: string;
  name: string;
  sameAs: string;
};

export type Service = Checker | Derived;

export function isDerived(s: Service): s is Derived {
  return "sameAs" in s;
}

/** Best status among hits: any yes → yes, any maybe → maybe, else no. */
export function statusFromHits(hits: Hit[]): Status {
  if (hits.some((h) => h.match === "yes")) return "yes";
  if (hits.some((h) => h.match === "maybe")) return "maybe";
  return "no";
}

/** Keep likely hits only, best first. */
export function keepLikely(hits: Hit[], max = 15): Hit[] {
  return hits.filter((h) => h.match !== "no").sort((a, b) => b.score - a.score).slice(0, max);
}
