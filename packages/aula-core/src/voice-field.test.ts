// The voice field of defineProject (#934): one of `voices`, and "aula-voice" when it is left out.
// The type rejects another name, and defineProject rejects it at run time (a project in
// JavaScript, or a bundle) with `voice-unknown` at the defineProject call.
import { expect, test } from "vitest";

import { AulaError } from "./errors.ts";
import { defineProject, voices } from "./index.ts";
import { diagnosticOf, v8Frames } from "./run.ts";

test("the default voice is aula-voice", () => {
  expect(defineProject({ title: "No voice", music: false, chapters: [] }).voice).toBe("aula-voice");
  expect(voices).toContain("aula-voice");
  for (const voice of voices) {
    expect(defineProject({ title: "Voice", music: false, chapters: [], voice }).voice).toBe(voice);
  }
});

/** What `f` throws. */
function thrownBy(f: () => unknown): unknown {
  try {
    f();
  } catch (e) {
    return e;
  }
  return undefined;
}

/** A project of this file whose voice is "nope", and the frame of the line of its call. */
// @ts-expect-error "nope" is not a voice.
const nope = (): unknown => defineProject({ title: "Nope", music: false, chapters: [], voice: "nope" });
const nopeLine = v8Frames(new Error("the line of nope"))[0]?.line ?? 0;

test("a voice that is not in the list is voice-unknown at the defineProject call", () => {
  const thrown = thrownBy(nope);
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(thrown, "", { frames: v8Frames, name: (file) => file, exists: () => true });
  expect(diagnostic.code).toBe("voice-unknown");
  expect(diagnostic.message).toContain('"nope"');
  expect(diagnostic.hint).toContain('"aula-voice"');
  expect(diagnostic.location?.line).toBe(nopeLine - 1);
});
