// The Container of a build runs `npm ci` and one `aula build`. A video with no thumbnail path, or
// a missing PNG, fails the build.

import { expect, test } from "vitest";

import { readVideoThumbnails, STEPS, THUMBNAILS } from "../src/build-steps.ts";

test("the site step runs npm ci and aula build only", () => {
  expect(STEPS.map(([name]) => name)).toEqual(["npm ci", "aula build"]);
  expect(STEPS[0]?.[1]).toEqual(["npm", "ci"]);
  expect(STEPS[1]?.[1]).toEqual([
    "./node_modules/.bin/aula",
    "build",
    "dist",
    "--json-metadata",
    "aula-build.json",
    "--thumbnails",
    THUMBNAILS,
  ]);
});

const video = {
  id: "one",
  narrator: "aula/george",
  preNarrators: ["aula/george"],
  title: "One",
  description: null,
  chapters: 1,
  page: "one/",
  thumbnail: "/tmp/aula-thumbnails/one.png",
};

test("a video with no thumbnail, or a missing thumbnail file, fails the build", async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  expect(await readVideoThumbnails([{ ...video, thumbnail: null }], async () => png)).toEqual({
    refused: "the video one has no thumbnail",
  });
  expect(await readVideoThumbnails([video], async () => null)).toEqual({
    refused: "the Container has no thumbnail file of one",
  });
});

test("the name of a thumbnail has the hash of its bytes, in the video and in the file", async () => {
  // `printf abc | sha256sum` starts with ba7816bf.
  const png = new TextEncoder().encode("abc");
  expect(await readVideoThumbnails([video], async () => png)).toEqual({
    videos: [{ ...video, thumbnail: "one-ba7816bf.png" }],
    files: [{ name: "one-ba7816bf.png", png }],
  });
});
