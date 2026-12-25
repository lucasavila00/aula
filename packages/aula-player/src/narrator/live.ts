// The one way to the code that only a dynamic page has (live-voices.ts): the engine and the voices that the browser
// speaks. A prebuilt page only plays files: it never loads this code, and `aula build --prebuilt` leaves its files out of
// the site (vite.ts, `dynamic` of `.player.json`).

import type { Capabilities } from "@beff/diy";
import { fault, type RunStorageCapability } from "aula-engine";

import type { DocumentCapability, FilesCapability } from "../capabilities.ts";
import type { Card } from "../splash/card.ts";

/** The code of a dynamic page. An error on a prebuilt page: there, a voice that is not a file is a bug, and no other
 * voice takes its place. */
export async function liveVoices(
  capabilities: Capabilities<FilesCapability>,
): Promise<typeof import("./live-voices.ts")> {
  if ((await capabilities.files.files()?.prebuilt()) != null)
    fault("the page is prebuilt, but the player asked for the engine or for speech", "report it");
  return capabilities.files.voices();
}

/** Tells the loading card of a dynamic page what loaded, with `tell`. A prebuilt page has no card. */
export async function tellCard(
  capabilities: Capabilities<DocumentCapability | FilesCapability | RunStorageCapability>,
  tell: (card: Card) => void,
): Promise<void> {
  (await liveVoices(capabilities)).tellCard(capabilities, tell);
}
