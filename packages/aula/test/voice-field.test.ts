// The narrator of the theme (#934, #1157): the voice of a run that gives none. One of `voices`,
// and "aula/aula" when no part gives it.
// The type rejects another name, and AulaVideo rejects it at run time (a project in
// JavaScript, or a bundle) with `voice-unknown` at the AulaVideo call.
import { expect, test } from "vitest";

import {
  AulaError,
  diagnosticOf,
  getG2pMemoized,
  isVoice,
  type Narrator,
  NARRATORS,
  runUserCode,
  stackFrames,
  voices,
} from "aula-engine";
import { AulaVideo } from "../src/video.ts";
import { AulaThumbnail } from "../src/thumbnail.ts";
import { m, videoRun } from "../src/index.ts";
import { say } from "../src/engine.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

test("the default voice is aula/aula", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(
    (
      await resolvedVideo(
        AulaVideo({
          thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
          id: "no-voice",
          title: say`No voice`,
          music: false,
          chapters: [],
        }),
      )
    ).theme.narration.narrator,
  ).toBe("aula/aula");
  expect(voices).toContain("aula/aula");
  for (const voice of voices) {
    expect(
      (
        await resolvedVideo(
          AulaVideo({
            thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
            id: "voice",
            title: say`Voice`,
            music: false,
            chapters: [],
            theme: { narration: { narrator: voice } },
          }),
        )
      ).theme.narration.narrator,
    ).toBe(voice);
  }
});

test("NARRATORS has the facts of each voice, and the type Narrator rejects an id that is not in it", async () => {
  await using run = await videoRun(await nodeEngine());
  const hugh: Narrator = "phonon/hugh";
  expect(NARRATORS[hugh]).toMatchObject({ provider: "phonon", language: "en-gb", name: "Hugh", gender: "male" });
  expect(NARRATORS["phonon/zoey"]).toMatchObject({ provider: "phonon", language: "en-us" });
  expect(NARRATORS["aula/aula"]).toMatchObject({ provider: "aula", language: "en-gb" });
  // @ts-expect-error "phonon/nobody" is not an id of NARRATORS.
  const nobody: Narrator = "phonon/nobody";
  expect(isVoice(nobody)).toBe(false);
});

test("every id is <provider>/<voice>, with the provider of its row", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(voices.length).toBe(Object.keys(NARRATORS).length);
  for (const voice of voices) {
    const [provider, name, ...rest] = voice.split("/");
    expect(rest).toEqual([]);
    expect(name).toMatch(/^[a-z0-9-]+$/);
    expect(provider).toBe(NARRATORS[voice].provider);
  }
});

test("an old id that has no provider is not a voice", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(isVoice("aula-voice")).toBe(false);
  // @ts-expect-error "aula-voice" is not an id of NARRATORS.
  const old: Narrator = "aula-voice";
  expect(voices).not.toContain(old);
});

/** A project of this file whose voice is "nope", and the frame of the line of its call. */
const nope = (): unknown =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "nope",
    title: say`Nope`,
    music: false,
    chapters: [],
    // @ts-expect-error "nope" is not a voice.
    theme: { narration: { narrator: "nope" } },
  });
const nopeLine = stackFrames(engine, new Error("the line of nope"))[0]?.line ?? 0;

test("a voice that is not in the list is voice-unknown at the AulaVideo call", async () => {
  await using opened = await videoRun(await nodeEngine());
  const run = runUserCode(nope);
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(engine, thrown, "", {
    frames: (made: Error) => stackFrames(engine, made),
    name: (file) => file,
    exists: () => true,
  });
  expect(diagnostic.code).toBe("voice-unknown");
  expect(diagnostic.message).toContain('"nope"');
  expect(diagnostic.hint).toContain('"aula/aula"');
  expect(diagnostic.location?.line).toBe(nopeLine - 9);
});
