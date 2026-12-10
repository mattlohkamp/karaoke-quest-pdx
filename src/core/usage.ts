// Counts our outgoing API requests per day and per API, in out/usage.json (git-ignored). Every request
// made through core/http.ts is counted, retries included; `limited` counts 429/503 (rate-limited) replies.
// The day is the YouTube quota day (midnight Pacific), so the YouTube count lines up with its daily quota.
// MusicBrainz has no daily quota, only ~1 request/s; for it, `limited` is the number to watch.
// These are this app's own counts (CLI and GUI); the Google Cloud console is the source of truth for YouTube.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { OUT_DIR } from "./report.ts";

// The default quota is 10,000 units a day; search.list (the only YouTube call we make) costs 100: 100 searches.
export const YT_DAILY_SEARCHES = 100;
const FILE = join(OUT_DIR, "usage.json");

export type Counter = { requests: number; limited: number };
/**
 * `since`: when counting started, if partway through `day` (the very first run, or after out/usage.json was
 * deleted). Missing = the whole day is counted: a new day that rolls over from an existing file starts at midnight.
 */
export type Usage = { day: string; since?: string; apis: Record<string, Counter> };
export type UsageSummary = {
  day: string;
  since?: string;
  /** `limit`: searches a day. */
  youtube: Counter & { limit: number };
  musicbrainz: Counter;
  apis: Record<string, Counter>;
};

/** The quota day a moment falls in: its date in Pacific time, YYYY-MM-DD. */
export function quotaDay(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Today's counts; counts from an earlier day read as empty (and complete: counting ran through midnight). */
export function readUsage(file = FILE, at = new Date()): Usage {
  const day = quotaDay(at);
  let u: Usage;
  try {
    // Our own file, written by recordRequest.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    u = JSON.parse(readFileSync(file, "utf8")) as Usage;
  } catch {
    return { day, since: at.toISOString(), apis: {} }; // missing or unreadable: counting starts now
  }
  if (u.day === day && u.apis && typeof u.apis === "object")
    return { day, ...(u.since ? { since: u.since } : {}), apis: u.apis };
  return { day, apis: {} };
}

/** Count one request to an API (by its label, e.g. "YouTube"). Never throws: counting must not break a check. */
export function recordRequest(api: string, limited = false, file = FILE, at = new Date()): void {
  try {
    const u = readUsage(file, at);
    const c = u.apis[api] ?? { requests: 0, limited: 0 };
    u.apis[api] = { requests: c.requests + 1, limited: c.limited + (limited ? 1 : 0) };
    if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(u) + "\n");
  } catch {
    // ignore
  }
}

export function usageSummary(file = FILE, at = new Date()): UsageSummary {
  const u = readUsage(file, at);
  const zero = { requests: 0, limited: 0 };
  const yt = u.apis.YouTube ?? zero;
  return {
    day: u.day,
    ...(u.since ? { since: u.since } : {}),
    youtube: { ...yt, limit: YT_DAILY_SEARCHES },
    musicbrainz: u.apis.MusicBrainz ?? zero,
    apis: u.apis,
  };
}
