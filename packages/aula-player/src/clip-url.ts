// The URLs of the clips (`embed`) that the page plays: each clip file is read one time, and its URL
// lives as long as the page.

import type { Capabilities } from "@beff/diy";
import { CLIP_TYPES, once, type RunStorageCapability } from "aula-engine";
import type { Either } from "aula-contract/either";

/** The media type of a clip file, from its extension: the type of the blob that the page plays. */
const mime = (name: string): string =>
  Object.entries(CLIP_TYPES).find(([extension]) => name.endsWith(`.${extension}`))?.[1] ?? "application/octet-stream";

/** The blob URL of the saved file `name` of a clip, or the Left of `read`, which reads its bytes. */
export function getClipUrlMemoized(
  capabilities: Capabilities<RunStorageCapability>,
  name: string,
  read: (name: string) => Promise<Either<unknown, Uint8Array>>,
): Promise<Either<unknown, string>> {
  return once(capabilities, `clip-url:${name}`, async (): Promise<Either<unknown, string>> => {
    const got = await read(name);
    if (got._tag === "Left") return got;
    const url = URL.createObjectURL(new Blob([new Uint8Array(got.right)], { type: mime(name) }));
    return { _tag: "Right", right: url };
  });
}
