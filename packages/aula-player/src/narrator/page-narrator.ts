// The narrator of the page. On a prebuilt page, the final sound of a chapter by a voice is a file of the
// host or of the site, and so are the times of a video by the voice: the page reads them, with no worker. On
// another page, the browser speaks each sentence (live-voices.ts).

import type { Capabilities } from "@beff/diy";
import { fault, type RunStorageCapability } from "aula-engine";
import type { PrebuiltSite } from "aula-engine/contract";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { FileError } from "aula-ui/crash";

import type { FilesCapability, PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";
import { liveVoices } from "./live.ts";
import type { PageVoice } from "./serve.ts";

/** What the narrator of the page uses. */
type NarratorCapabilities = Capabilities<
  | ClockCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** The narrator of the page. */
export function pageNarrator(capabilities: NarratorCapabilities): PageVoice {
  return {
    read: (name) => mixFile(capabilities, name),
    times: async (video, voice) => {
      const { videos } = await prebuilt(capabilities);
      return mixFile(
        capabilities,
        videos[video]?.times[voice] ?? fault(`no times of ${video} by ${voice}`, "report it"),
      );
    },
    speak: async (...request) => (await liveVoices(capabilities)).speak(capabilities, ...request),
  };
}

/** The data of the prebuilt page. */
async function prebuilt(capabilities: Capabilities<FilesCapability>): Promise<PrebuiltSite> {
  return (await capabilities.files.files()?.prebuilt()) ?? fault("the page is not prebuilt", "report it");
}

/** The bytes of the file `name` of the folder of the final sounds. */
async function mixFile(
  capabilities: Capabilities<FilesCapability | HttpCapability>,
  name: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const url = new URL(name, (await prebuilt(capabilities)).mixFolder).href;
  const file = await capabilities.http(url);
  // A new version of a static site does not have the files of the version before it (ADR 43).
  if (!file.ok) throw new FileError(url, new Error(`HTTP ${String(file.status)}`));
  return new Uint8Array(await file.arrayBuffer());
}
