// The two commands of a cloud build, and the thumbnails that `aula build` writes. The Worker
// reads each PNG from the path in the metadata file.

import type { BuildVideo } from "aula-cloud-core";

import { hex } from "./hosted.ts";
import type { StoredVideo } from "./site.ts";

/** The folder in the Container where `aula build --thumbnails` writes each PNG. */
export const THUMBNAILS = "/tmp/aula-thumbnails";

/** The metadata file of the build, in the repository folder. */
const METADATA = "aula-build.json";

/** The steps of a build, in the repository: each must pass. */
export const STEPS: readonly (readonly [string, readonly string[]])[] = [
  ["npm ci", ["npm", "ci"]],
  [
    "aula build",
    ["./node_modules/.bin/aula", "build", "dist", "--json-metadata", METADATA, "--thumbnails", THUMBNAILS],
  ],
];

/** The name of the thumbnail of `video` with the bytes `png`: `<video>-<hash>.png`, where the hash
 * is the first 8 hex digits of the SHA-256 of the bytes. */
const thumbnailName = async (video: string, png: Uint8Array): Promise<string> =>
  `${video}-${hex(await crypto.subtle.digest("SHA-256", png)).slice(0, 8)}.png`;

/** The videos of the metadata, each with the name of its thumbnail in place of the path in the
 * Container, and the PNG of each name; or the refusal of a missing path or file. */
export async function readVideoThumbnails(
  videos: readonly BuildVideo[],
  read: (path: string) => Promise<Uint8Array | null | undefined>,
): Promise<
  | { readonly refused: string }
  | {
      readonly videos: readonly StoredVideo[];
      readonly files: readonly { readonly name: string; readonly png: Uint8Array }[];
    }
> {
  const named: StoredVideo[] = [];
  const files: { name: string; png: Uint8Array }[] = [];
  for (const video of videos) {
    if (video.thumbnail == null || video.thumbnail === "") {
      return { refused: `the video ${video.id} has no thumbnail` };
    }
    const png = await read(video.thumbnail);
    if (png == null) return { refused: `the Container has no thumbnail file of ${video.id}` };
    const name = await thumbnailName(video.id, png);
    named.push({ ...video, thumbnail: name });
    files.push({ name, png });
  }
  return { videos: named, files };
}
