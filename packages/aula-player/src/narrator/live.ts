// The one way to the code of the voices that the browser speaks (live-voices.ts). A prebuilt page only
// plays files: it never loads this code, and `aula build --prebuilt` leaves its files out of the site
// (vite.ts, `voices` of `.player.json`).

import type { Capabilities } from "@beff/diy";
import { fault } from "aula-engine";

import type { FilesCapability } from "../capabilities.ts";

/** The code of the voices that the browser speaks. An error on a prebuilt page: there, a voice that is
 * not a file is a bug, and no other voice takes its place. */
export async function liveVoices(
  capabilities: Capabilities<FilesCapability>,
): Promise<typeof import("./live-voices.ts")> {
  if ((await capabilities.files.files()?.prebuilt()) != null)
    fault("the page is prebuilt, but the player asked the browser for speech", "report it");
  return capabilities.files.voices();
}
