// The URLs of the clips (`embed`) that the page plays: each clip file is read one time, and its URL
// lives as long as the page.

import type { Capabilities } from "@beff/diy";
import { type Either, once, type RunStorageCapability } from "aula-engine";

/** The media type of each kind of clip (an `embed` plays a video or a sound), by its extension:
 * the type of the blob that the page plays. */
const CLIP_TYPES: ReadonlyMap<string, string> = new Map([
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
  ["wav", "audio/wav"],
  ["mp3", "audio/mpeg"],
]);

/** The media type of a clip file, from its extension. */
const mime = (path: string): string =>
  CLIP_TYPES.get(path.slice(path.lastIndexOf(".") + 1).toLowerCase()) ?? "application/octet-stream";

/** The blob URL of the clip file at `path`, null when there is no such file, or the Left of `read`,
 * which reads its bytes. */
export function getClipUrlMemoized(
  capabilities: Capabilities<RunStorageCapability>,
  path: string,
  read: (path: string) => Promise<Either<unknown, Uint8Array | null | undefined>>,
): Promise<Either<unknown, string | null | undefined>> {
  return once(capabilities, `clip-url:${path}`, async (): Promise<Either<unknown, string | null | undefined>> => {
    const got = await read(path);
    if (got._tag === "Left") return got;
    const bytes = got.right;
    const url = bytes ? URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime(path) })) : null;
    return { _tag: "Right", right: url };
  });
}
