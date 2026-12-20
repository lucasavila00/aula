// The Container of a build runs `npm ci` and one `aula site`. A video with no thumbnail path, or
// a missing PNG, fails the build.

import { expect, test } from "vitest";

import { readVideoThumbnails, STEPS, THUMBNAILS } from "../src/build-steps.ts";

test("the pipeline runs npm ci and aula site only", () => {
  expect(STEPS.map(([name]) => name)).toEqual(["npm ci", "aula site"]);
  expect(STEPS[0]?.[1]).toEqual(["npm", "ci"]);
  expect(STEPS[1]?.[1]).toEqual([
    "./node_modules/.bin/aula",
    "site",
    "dist",
    "--narration",
    "--narrator-url",
    "http://narration",
    "--json-metadata",
    "aula-build.json",
    "--thumbnails",
    THUMBNAILS,
  ]);
});

test("a video with no thumbnail, or a missing thumbnail file, fails the build", async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  expect(
    await readVideoThumbnails(
      [{ id: "one", title: "One", description: null, chapters: 1, page: "one/", thumbnail: null }],
      async () => png,
    ),
  ).toEqual({ refused: "the video one has no thumbnail" });
  expect(
    await readVideoThumbnails(
      [
        {
          id: "one",
          title: "One",
          description: null,
          chapters: 1,
          page: "one/",
          thumbnail: "/tmp/aula-thumbnails/one.png",
        },
      ],
      async () => null,
    ),
  ).toEqual({ refused: "the Container has no thumbnail file of one" });
  expect(
    await readVideoThumbnails(
      [
        {
          id: "one",
          title: "One",
          description: null,
          chapters: 1,
          page: "one/",
          thumbnail: "/tmp/aula-thumbnails/one.png",
        },
      ],
      async () => png,
    ),
  ).toEqual({ files: [{ id: "one", png }] });
});
