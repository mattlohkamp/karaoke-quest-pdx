// Load .env (git-ignored: YOUTUBE_API_KEY, PORT) into process.env, if there is one.
// The GUI server imports this first instead of using `node --env-file-if-exists=.env`: under `node --watch-path=src`
// that flag makes the watcher react to every file change in the project (out/usage.json is written on each API
// request), restarting the server in the middle of requests. Variables already set in the environment win.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".env");
if (existsSync(file)) process.loadEnvFile(file);
