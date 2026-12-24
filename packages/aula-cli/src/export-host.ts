// The host of `aula export --host-url` (contract 2, docs/contracts/build-play.md): it gives the
// speech of the run, and it keeps the video of each chapter. A chapter whose video it keeps
// is not drawn.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import { type AssetsCapability, fault, getEngineMemoized, type RunStorageCapability } from "aula-engine";
import type { HttpCapability } from "aula-engine/capability";
import { SPEECH_FOLDER } from "aula-engine/contract";
import type { Narrator } from "aula-voice";
import type { FsCapability } from "aula-voice/program";

/** The requests to the host at the same time: a long video has more than a thousand sentences. */
const AT_ONCE = 8;

/** The host of one `aula export`. */
export interface ExportHost {
  /** The narrator of `voice`: each speech is a file of the host. */
  narrator(voice: string, language: NarrationLanguage): Pick<Narrator, "speak">;
  /** Writes the video of the chapter `hash` to `file`: false when the host does not keep it. */
  readChapter(hash: string, file: string): Promise<boolean>;
  /** Sends the video `file` of the chapter `hash` to the host. */
  keepChapter(hash: string, file: string): Promise<void>;
}

/** The error of a request that the host refused. */
async function refused(what: string, response: Response): Promise<never> {
  const body = (await response.text()).trim();
  return fault(
    `${what} failed: HTTP ${String(response.status)}${body === "" ? "" : `: ${body}`}`,
    "fix the host of --host-url, and export again",
  );
}

/** The host at the base URL `url`. */
export function exportHost(
  capabilities: Capabilities<AssetsCapability | FsCapability | HttpCapability | RunStorageCapability>,
  url: string,
): ExportHost {
  const base = url.replace(/\/$/, "");
  const lanes: Promise<unknown>[] = [];
  let next = 0;
  /** Runs `request` after the requests before it in its lane: there are `AT_ONCE` lanes. */
  const inLane = <R>(request: () => Promise<R>): Promise<R> => {
    const lane = next++ % AT_ONCE;
    const ran = (lanes[lane] ?? Promise.resolve()).then(request);
    lanes[lane] = ran;
    return ran;
  };
  const chapterUrl = (hash: string): string => `${base}/chapter/${hash}`;
  return {
    narrator: (voice, language) => ({
      speak: async (sentence) => {
        const { tts } = await getEngineMemoized(capabilities);
        const hash = tts.speechHash(voice, language, sentence);
        const bytes = await inLane(async () => {
          const response = await capabilities.http(`${base}/${SPEECH_FOLDER}${hash}`);
          const speech = `speech of "${sentence.plain}" by ${voice}`;
          if (response.status === 404)
            return fault(`the host has no ${speech}`, `make ${hash} with aula narrate, and export again`);
          if (!response.ok) return refused(`the ${speech}`, response);
          return new Uint8Array(await response.arrayBuffer());
        });
        return tts.readSpeech(bytes);
      },
    }),
    readChapter: (hash, file) =>
      inLane(async () => {
        const response = await capabilities.http(chapterUrl(hash));
        if (response.status === 404) {
          await response.arrayBuffer();
          return false;
        }
        if (!response.ok) return refused(`GET /chapter/${hash}`, response);
        await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
        await capabilities.fs.writeFile(file, new Uint8Array(await response.arrayBuffer()));
        return true;
      }),
    keepChapter: (hash, file) =>
      inLane(async () => {
        const response = await capabilities.http(chapterUrl(hash), {
          method: "PUT",
          headers: { "Content-Type": "video/mp4" },
          body: new Uint8Array(await capabilities.fs.readFile(file)),
        });
        if (!response.ok) await refused(`PUT /chapter/${hash}`, response);
        await response.arrayBuffer();
      }),
  };
}
