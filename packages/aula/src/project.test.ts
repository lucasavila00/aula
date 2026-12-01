import { expect, test } from "vitest";

import { defineProject, type m } from "./index.ts";

const theme: m.Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

test("a project with no narrator is narrated by tiny-voca M2", () => {
  expect(defineProject({ title: "T", theme, chapters: [] }).narrator).toEqual({ model: "tiny-voca", voice: "M2" });
});

test("a project names its narrator: a model and a voice", () => {
  const narrator = { model: "kokoro-v1.0", voice: "bf_emma" } as const;
  expect(defineProject({ title: "T", theme, chapters: [], narrator }).narrator).toEqual(narrator);
});

test("a narrator that is not in the list is an error with the list", () => {
  // Node strips the types: a project can name any value.
  const narrator: unknown = { model: "kokoro-v1.0", voice: "af_heart" };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the value that a project without types gives
  expect(() => defineProject({ title: "T", theme, chapters: [], narrator: narrator as never })).toThrow(
    'defineProject: no narrator {"model":"kokoro-v1.0","voice":"af_heart"}',
  );
});
