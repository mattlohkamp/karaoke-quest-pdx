// HTTP helpers: one User-Agent, timeouts, retry on rate limiting, and a per-API request count (core/usage.ts).

import { recordRequest } from "./usage.ts";

// MusicBrainz asks for "AppName/version ( contact )"; the public repo is the contact (user, 2026-12-09).
export const USER_AGENT = "karaoke-quest-pdx/0.1 ( https://github.com/mattlohkamp/karaoke-quest-pdx )";
const TIMEOUT_MS = 15_000;

/** Errors carry only the host, never the full URL (which may hold an API key). */
export async function request(url: string, label: string, headers: Record<string, string> = {}): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, ...headers },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      recordRequest(label);
      const cause = (e as Error & { cause?: Error }).cause?.message ?? (e as Error).message;
      throw new Error(`${label}: ${cause}`);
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
  return (await request(url, label, { Accept: "application/json" })).json() as Promise<T>;
}

export async function getText(url: string, label: string): Promise<string> {
  return (await request(url, label)).text();
}
