// HTTP helpers: one User-Agent, timeouts, retry on rate limiting, and a per-API request count (core/usage.ts).

import { errorMessage } from "./errors.ts";
import { recordRequest } from "./usage.ts";

// MusicBrainz asks for "AppName/version ( contact )"; the public repo is the contact (user, 2026-12-09).
export const USER_AGENT = "karaoke-quest-pdx/0.1 ( https://github.com/mattlohkamp/karaoke-quest-pdx )";
const TIMEOUT_MS = 15_000;

/**
 * Space out requests to an API: each call waits for its turn, at least `gapMs` after the previous one started.
 * MusicBrainz allows about 1 request per second per IP; a pasted list would otherwise fire them back to back.
 */
export function makeThrottle(gapMs: number): () => Promise<void> {
  let next = 0;
  return async () => {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + gapMs;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  };
}
const THROTTLES: Record<string, () => Promise<void>> = { MusicBrainz: makeThrottle(1100) };

/** Errors carry only the host, never the full URL (which may hold an API key). */
export async function request(url: string, label: string, headers: Record<string, string> = {}): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    await THROTTLES[label]?.();
    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, ...headers },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      recordRequest(label);
      // fetch's own message is just "fetch failed"; the reason (DNS, refused, timeout) is in its cause.
      const cause = e instanceof Error && e.cause !== undefined ? errorMessage(e.cause) : errorMessage(e);
      throw new Error(`${label}: ${cause}`, { cause: e });
    }
    const limited = res.status === 503 || res.status === 429;
    recordRequest(label, limited);
    if (limited && attempt <= 3) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || attempt * 1500;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
    return res;
  }
}

export async function getJson<T>(url: string, label: string): Promise<T> {
  // The caller names the shape it expects from that API; there's no checking it here.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (await request(url, label, { Accept: "application/json" })).json() as Promise<T>;
}

export async function getText(url: string, label: string): Promise<string> {
  return (await request(url, label)).text();
}
