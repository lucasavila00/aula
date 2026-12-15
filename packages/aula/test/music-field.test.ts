// The music field of AulaVideo (#758): `false`, or `{ seed }` with a seed that is not empty.
// The type rejects the wrong forms, and AulaVideo rejects them at run time (a project in
// JavaScript, or a bundle).
import { expect, test } from "vitest";

import { AulaVideo, say } from "../src/index.ts";

test("music is false or a seed", () => {
  expect(AulaVideo({ id: "off", title: say`Off`, music: false, chapters: [] }).music).toBe(false);
  expect(AulaVideo({ id: "on", title: say`On`, music: { seed: "my-video" }, chapters: [] }).music).toEqual({
    seed: "my-video",
  });
  const seed: string = "from-a-variable";
  expect(AulaVideo({ id: "on", title: say`On`, music: { seed }, chapters: [] }).music).toEqual({ seed });
});

test("a project with no music field is an error", () => {
  // @ts-expect-error The music field is required.
  expect(() => AulaVideo({ id: "no-music", title: say`No music`, chapters: [] })).toThrow(
    "AulaVideo: the music field is required",
  );
});

test("music that is not false or { seed } is an error", () => {
  // @ts-expect-error An empty object has no seed.
  expect(() => AulaVideo({ id: "empty", title: say`Empty`, music: {}, chapters: [] })).toThrow(
    "AulaVideo: music must be false or { seed: string }",
  );
  // @ts-expect-error true is not a form of music.
  expect(() => AulaVideo({ id: "true", title: say`True`, music: true, chapters: [] })).toThrow(
    "AulaVideo: music must be false or { seed: string }",
  );
  // @ts-expect-error A bare string is not a form of music.
  expect(() => AulaVideo({ id: "string", title: say`String`, music: "my-video", chapters: [] })).toThrow(
    "AulaVideo: music must be false or { seed: string }",
  );
  expect(() =>
    // @ts-expect-error music takes only the seed.
    AulaVideo({ id: "more", title: say`More`, music: { seed: "a", volume: 1 }, chapters: [] }),
  ).toThrow("AulaVideo: music must be false or { seed: string }");
});

test("an empty seed is an error", () => {
  // @ts-expect-error The seed must not be empty.
  expect(() => AulaVideo({ id: "empty-seed", title: say`Empty seed`, music: { seed: "" }, chapters: [] })).toThrow(
    "AulaVideo: the seed of music is empty",
  );
  expect(() => AulaVideo({ id: "blank-seed", title: say`Blank seed`, music: { seed: "   " }, chapters: [] })).toThrow(
    "AulaVideo: the seed of music is empty",
  );
});
