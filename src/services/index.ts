// All services, in report column order.
// Capitol (Karanook platform) is left out until its API host is reachable again; see PLAN.md.

import type { Service } from "../core/types.ts";
import { babyKetten } from "./babyketten.ts";
import { karafun } from "./karafun.ts";
import { punchbowl, voicebox } from "./vbsongs.ts";
import { youtube } from "./youtube.ts";

export const SERVICES: Service[] = [
  babyKetten,
  punchbowl,
  voicebox,
  karafun,
  { id: "hallway", name: "Hallway PDX", sameAs: "karafun" },
  youtube,
];
