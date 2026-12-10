// Open the browser once per launch, not once per restart.
// `npm run gui` runs the server under `node --watch`, which restarts it (a new process) whenever a file in src/
// changes. The watcher itself stays the same process, so the server's parent pid identifies the launch:
// remember it, and only open the browser when it's new. Without --watch, every run has a new parent.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** True the first time this is called for `launchId` (the parent pid); false on restarts within that launch. */
export function firstStart(markerFile: string, launchId: number): boolean {
  const id = String(launchId);
  if (existsSync(markerFile) && readFileSync(markerFile, "utf8").trim() === id) return false;
  mkdirSync(dirname(markerFile), { recursive: true });
  writeFileSync(markerFile, id + "\n");
  return true;
}
