// The files of the saved videos (`MIX_FOLDER` of the contract), from the host of the page. Each name is the
// SHA-256 of the bytes, so the HTTP cache of the browser keeps a scene or a picture for the player, the article and the
// slides. It keeps no sound (`partRequest`).

import type { Capabilities } from "@beff/diy";
import { fault, once, type RunStorageCapability, type SceneFile } from "aula-engine";
import { settled } from "aula-contract/either";
import type { HttpCapability } from "aula-engine/capability";
import { readVideoTimes, type SavedScene, type VideoTimes } from "aula-contract";
import { FileError } from "aula-ui/crash";
import { countText } from "aula-ui/numbers";

/** The request of the bytes `first` to `last` of a file. It does not use the HTTP cache: when the cache has some parts of
 * a file, and the player asks for two parts at one time, Chromium can end an answer too soon, with no error. */
const partRequest = (first: number, last: number) =>
  ({ headers: { Range: `bytes=${String(first)}-${String(last)}` }, cache: "no-store" }) as const;

/** Reads the file at `url`: the bytes `first` to `last` of a part, or all its `last + 1` bytes with `first` null. `take`
 * gets the bytes as they come. The host answers a range with only these bytes: no other answer is taken, so a host that
 * gives the full file is an error. It ends also when `signal` stopped it. */
export async function readFile(
  capabilities: Capabilities<HttpCapability>,
  url: string,
  { first, last }: { first: number | null | undefined; last: number },
  signal: AbortSignal | null | undefined,
  take: (bytes: Uint8Array<ArrayBuffer>) => void,
): Promise<void> {
  const read = async (): Promise<void> => {
    const answer = await capabilities.http(url, { ...(first == null ? null : partRequest(first, last)), signal });
    if (answer.status !== (first == null ? 200 : 206) || answer.body == null) {
      await answer.body?.cancel();
      const status = `HTTP ${String(answer.status)}`;
      throw new Error(answer.ok ? `${status}: the web host must answer range requests with 206` : status);
    }
    let left = last + 1 - (first ?? 0);
    for (const reader = answer.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      left -= value.length;
      take(value);
    }
    if (left !== 0)
      throw new Error(
        `the answer has not the ${countText(last + 1 - (first ?? 0), { language: "en" })} bytes of the file`,
      );
  };
  const done = await settled(read());
  // A new version of a static site does not have the files of the version before it (ADR 43).
  if (done._tag === "Left" && signal?.aborted !== true) throw new FileError(url, done.left);
}

/** The bytes of the full file at `url`. */
async function wholeFile(capabilities: Capabilities<HttpCapability>, url: string): Promise<ArrayBuffer> {
  const read = async (): Promise<ArrayBuffer> => {
    const answer = await capabilities.http(url);
    if (!answer.ok) throw new Error(`HTTP ${String(answer.status)}`);
    return answer.arrayBuffer();
  };
  const done = await settled(read());
  if (done._tag === "Left") throw new FileError(url, done.left);
  return done.right;
}

/** The scene in its file `bytes`: a scene is saved with gzip. */
export async function unpacked(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The scene `saved` with its pictures, from the files of `folder`. */
export async function readScene(
  capabilities: Capabilities<HttpCapability>,
  folder: string,
  { scene, pictures }: SavedScene,
): Promise<SceneFile> {
  const read = async (name: string): Promise<Uint8Array<ArrayBuffer>> =>
    new Uint8Array(await wholeFile(capabilities, folder + name));
  const [bytes, ...files] = await Promise.all([
    read(scene.name).then(unpacked),
    ...pictures.map(async ({ name }) => ({ name, bytes: await read(name) })),
  ]);
  return { bytes, pictures: files };
}

/** The times of a video by a voice, and the bytes of their file, which the sampler reads too. */
export interface TimesFile {
  times: VideoTimes;
  bytes: Uint8Array;
}

/** The times of a video by a voice: the file `name` of `folder`, read one time. */
export const getTimesMemoized = (
  capabilities: Capabilities<HttpCapability | RunStorageCapability>,
  folder: string,
  name: string,
): Promise<TimesFile> =>
  once(capabilities, `times:${name}`, async () => {
    const bytes = new Uint8Array(await wholeFile(capabilities, folder + name));
    const read = readVideoTimes(new TextDecoder().decode(bytes));
    return "refused" in read ? fault(read.refused, "build the site again") : { times: read.value, bytes };
  });
