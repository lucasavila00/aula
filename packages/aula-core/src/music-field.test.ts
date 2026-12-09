// The music field of defineProject (#758): `false`, or `{ seed }` with a seed that is not empty.
// The type rejects the wrong forms, and defineProject rejects them at run time (a project in
// JavaScript, or a bundle).
import { expect, test } from "vitest";

import { defineProject } from "./index.ts";

test("music is false or a seed", () => {
  expect(defineProject({ id: "off", title: "Off", music: false, chapters: [] }).music).toBe(false);
  expect(defineProject({ id: "on", title: "On", music: { seed: "my-video" }, chapters: [] }).music).toEqual({
    seed: "my-video",
  });
  const seed: string = "from-a-variable";
  expect(defineProject({ id: "on", title: "On", music: { seed }, chapters: [] }).music).toEqual({ seed });
});

test("a project with no music field is an error", () => {
  // @ts-expect-error The music field is required.
  expect(() => defineProject({ id: "no-music", title: "No music", chapters: [] })).toThrow(
    "defineProject: the music field is required",
  );
});

test("music that is not false or { seed } is an error", () => {
  // @ts-expect-error An empty object has no seed.
  expect(() => defineProject({ id: "empty", title: "Empty", music: {}, chapters: [] })).toThrow(
    "defineProject: music must be false or { seed: string }",
  );
  // @ts-expect-error true is not a form of music.
  expect(() => defineProject({ id: "true", title: "True", music: true, chapters: [] })).toThrow(
    "defineProject: music must be false or { seed: string }",
  );
  // @ts-expect-error A bare string is not a form of music.
  expect(() => defineProject({ id: "string", title: "String", music: "my-video", chapters: [] })).toThrow(
    "defineProject: music must be false or { seed: string }",
  );
  expect(() =>
    // @ts-expect-error music takes only the seed.
    defineProject({ id: "more", title: "More", music: { seed: "a", volume: 1 }, chapters: [] }),
  ).toThrow("defineProject: music must be false or { seed: string }");
});

test("an empty seed is an error", () => {
  // @ts-expect-error The seed must not be empty.
  expect(() => defineProject({ id: "empty-seed", title: "Empty seed", music: { seed: "" }, chapters: [] })).toThrow(
    "defineProject: the seed of music is empty",
  );
  expect(() => defineProject({ id: "blank-seed", title: "Blank seed", music: { seed: "   " }, chapters: [] })).toThrow(
    "defineProject: the seed of music is empty",
  );
});
