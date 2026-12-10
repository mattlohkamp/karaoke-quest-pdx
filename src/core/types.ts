// Core types shared by the resolver, the service checkers and the front ends.

/** A song the user confirmed (from MusicBrainz). */
export type Song = {
  title: string;
  artist: string;
  mbid?: string;
  firstDate?: string;
  recordings?: number;
  /** The album it's from (MusicBrainz release group): the original album, not a compilation, where there is one. */
  album?: string;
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
  /** The service lists the song but it can't be sung yet (KaraFun "Not yet available"). */
  unavailable?: boolean;
};

/** `unavailable`: the service lists the song, but it can't be sung yet. */
export type Status = "yes" | "maybe" | "unavailable" | "no" | "error";

/** What one service check found, before the user signs off. */
export type Result = {
  serviceId: string;
  status: Status;
  hits: Hit[];
  /** A link to the service's own search for this song, when there is one. */
  searchUrl?: string;
  note?: string;
  /** A kept result of a showOnly service (YouTube): its hits weren't stored, only the status and search link. */
  hitsNotKept?: boolean;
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

/** Best status among hits: an available yes → yes, available maybe → maybe, a listed-but-unavailable match → unavailable, else no. */
export function statusFromHits(hits: Hit[]): Status {
  const singable = hits.filter((h) => !h.unavailable);
  if (singable.some((h) => h.match === "yes")) return "yes";
  if (singable.some((h) => h.match === "maybe")) return "maybe";
  if (hits.some((h) => h.unavailable && h.match !== "no")) return "unavailable";
  return "no";
}

/** Status of the hits the user accepted: any singable → yes, only unavailable ones → unavailable, none → no. */
export function statusFromAccepted(accepted: Hit[]): Status {
  if (accepted.some((h) => !h.unavailable)) return "yes";
  return accepted.length ? "unavailable" : "no";
}

/** Keep likely hits only, best first; singable before unavailable. */
export function keepLikely(hits: Hit[], max = 15): Hit[] {
  return hits
    .filter((h) => h.match !== "no")
    .toSorted((a, b) => Number(!!a.unavailable) - Number(!!b.unavailable) || b.score - a.score)
    .slice(0, max);
}
