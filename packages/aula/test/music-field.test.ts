// The music field of AulaVideo (#758): `false`, or `{ seed }` with a seed that is not empty.
// The type rejects the wrong forms, and AulaVideo rejects them at run time (a project in
// JavaScript, or a bundle).
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, say, videoRun } from "../src/index.ts";
import { pageEngine } from "aula-engine/test";

test("music is false or a seed", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "off",
      title: say`Off`,
      music: false,
      chapters: [],
    }).music,
  ).toBe(false);
  expect(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "on",
      title: say`On`,
      music: { seed: "my-video" },
      chapters: [],
    }).music,
  ).toEqual({
    seed: "my-video",
  });
  const seed: string = "from-a-variable";
  expect(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "on",
      title: say`On`,
      music: { seed },
      chapters: [],
    }).music,
  ).toEqual({ seed });
});

test("a project with no music field is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    // @ts-expect-error The music field is required.
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "no-music",
      title: say`No music`,
      chapters: [],
    }),
  ).toThrow("AulaVideo: the music field is required");
});

test("music that is not false or { seed } is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "empty",
      title: say`Empty`,
      // @ts-expect-error An empty object has no seed.
      music: {},
      chapters: [],
    }),
  ).toThrow("AulaVideo: music must be false or { seed: string }");
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "true",
      title: say`True`,
      // @ts-expect-error true is not a form of music.
      music: true,
      chapters: [],
    }),
  ).toThrow("AulaVideo: music must be false or { seed: string }");
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "string",
      title: say`String`,
      // @ts-expect-error A bare string is not a form of music.
      music: "my-video",
      chapters: [],
    }),
  ).toThrow("AulaVideo: music must be false or { seed: string }");
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "more",
      title: say`More`,
      // @ts-expect-error music takes only the seed.
      music: { seed: "a", volume: 1 },
      chapters: [],
    }),
  ).toThrow("AulaVideo: music must be false or { seed: string }");
});

test("an empty seed is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "empty-seed",
      title: say`Empty seed`,
      // @ts-expect-error The seed must not be empty.
      music: { seed: "" },
      chapters: [],
    }),
  ).toThrow("AulaVideo: the seed of music is empty");
  expect(() =>
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "blank-seed",
      title: say`Blank seed`,
      music: { seed: "   " },
      chapters: [],
    }),
  ).toThrow("AulaVideo: the seed of music is empty");
});
