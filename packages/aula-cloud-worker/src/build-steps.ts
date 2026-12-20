// The two commands of a cloud build, and the thumbnails that `aula site` writes. The Worker
// reads each PNG from the path in the metadata file.

import type { BuildVideo } from "aula-cloud-core";

/** The folder in the Container where `aula site --thumbnails` writes each PNG. */
export const THUMBNAILS = "/tmp/aula-thumbnails";

/** The host name of the narration of the voice of aula-cloud in the Container. */
const NARRATION_HOST = "narration";

/** The metadata file of the build, in the repository folder. */
const METADATA = "aula-build.json";

/** The steps of a build, in the repository: each must pass. */
export const STEPS: readonly (readonly [string, readonly string[]])[] = [
  ["npm ci", ["npm", "ci"]],
  [
    "aula site",
    [
      "./node_modules/.bin/aula",
      "site",
      "dist",
      "--narration",
      "--narrator-url",
      `http://${NARRATION_HOST}`,
      "--json-metadata",
      METADATA,
      "--thumbnails",
      THUMBNAILS,
    ],
  ],
];

/** The PNG of each video of the metadata, or the refusal of a missing path or file. */
export async function readVideoThumbnails(
  videos: readonly BuildVideo[],
  read: (path: string) => Promise<Uint8Array | null | undefined>,
): Promise<
  { readonly refused: string } | { readonly files: readonly { readonly id: string; readonly png: Uint8Array }[] }
> {
  const files: { id: string; png: Uint8Array }[] = [];
  for (const video of videos) {
    if (video.thumbnail == null || video.thumbnail === "") {
      return { refused: `the video ${video.id} has no thumbnail` };
    }
    const png = await read(video.thumbnail);
    if (png == null) return { refused: `the Container has no thumbnail file of ${video.id}` };
    files.push({ id: video.id, png });
  }
  return { files };
}
