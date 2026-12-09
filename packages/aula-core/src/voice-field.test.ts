// The recommendedNarrator field of defineProject (#934): the voice of a run that gives none. One
// of `voices`, and "aula-voice" when it is left out.
// The type rejects another name, and defineProject rejects it at run time (a project in
// JavaScript, or a bundle) with `voice-unknown` at the defineProject call.
import { expect, test } from "vitest";

import { AulaError } from "./errors.ts";
import { defineProject, voices } from "./index.ts";
import { diagnosticOf, v8Frames } from "./run.ts";
import { runUserCode } from "./user-code.ts";

test("the default voice is aula-voice", () => {
  expect(defineProject({ id: "no-voice", title: "No voice", music: false, chapters: [] }).recommendedNarrator).toBe(
    "aula-voice",
  );
  expect(voices).toContain("aula-voice");
  for (const voice of voices) {
    expect(
      defineProject({ id: "voice", title: "Voice", music: false, chapters: [], recommendedNarrator: voice })
        .recommendedNarrator,
    ).toBe(voice);
  }
});

/** A project of this file whose voice is "nope", and the frame of the line of its call. */
const nope = (): unknown =>
  // @ts-expect-error "nope" is not a voice.
  defineProject({ id: "nope", title: "Nope", music: false, chapters: [], recommendedNarrator: "nope" });
const nopeLine = v8Frames(new Error("the line of nope"))[0]?.line ?? 0;

test("a voice that is not in the list is voice-unknown at the defineProject call", () => {
  const run = runUserCode(nope);
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(thrown, "", { frames: v8Frames, name: (file) => file, exists: () => true });
  expect(diagnostic.code).toBe("voice-unknown");
  expect(diagnostic.message).toContain('"nope"');
  expect(diagnostic.hint).toContain('"aula-voice"');
  expect(diagnostic.location?.line).toBe(nopeLine - 1);
});
