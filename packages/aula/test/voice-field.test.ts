// The narrator of the theme (#934, #1157): the voice of a run that gives none. One of the voices
// of the engine's catalog, and "aula/aula" when no part gives it. A theme with another id is
// written with no run (at import); the run rejects it with `voice-unknown` at the AulaVideo call
// when it resolves the video.
import { expect, test } from "vitest";

import {
  AulaError,
  catalogVoice,
  diagnosticOf,
  getCatalogMemoized,
  getG2pMemoized,
  runUserCode,
  stackFrames,
} from "aula-engine";
import { AulaVideo } from "../src/video.ts";
import { AulaThumbnail } from "../src/thumbnail.ts";
import { m, resolveVideo, videoRun } from "../src/index.ts";
import { say } from "../src/engine.ts";
import { EN, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());
/** The engine's catalog, and the id of each voice in it. */
const catalog = await getCatalogMemoized(await nodeEngine());
const voices = catalog.voices.map((voice) => voice.id);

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

test("the catalog has the facts of each voice", () => {
  expect(catalogVoice(catalog, "phonon/hugh")).toMatchObject({
    provider: "phonon",
    locale: "en-GB",
    name: "Hugh",
    gender: "male",
  });
  expect(catalogVoice(catalog, "phonon/zoey")).toMatchObject({ provider: "phonon", locale: "en-US" });
  expect(catalogVoice(catalog, "aula/aula")).toMatchObject({ provider: "aula", locale: "en-GB" });
});

test("every id is <provider>/<voice>, with the provider of its row", () => {
  for (const voice of catalog.voices) {
    const [provider, name, ...rest] = voice.id.split("/");
    expect(rest).toEqual([]);
    expect(name).toMatch(/^[a-z0-9-]+$/);
    expect(provider).toBe(voice.provider);
  }
});

test("an old id that has no provider is not a voice", () => {
  expect(voices).not.toContain("aula-voice");
});

/** A project of this file whose voice is "nope", and the frame of the line of its call. */
const nope = () =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "nope",
    title: say`Nope`,
    music: false,
    chapters: [],
    theme: { narration: { narrator: "nope" } },
  });
const nopeLine = stackFrames(engine, new Error("the line of nope"))[0]?.line ?? 0;

test("a theme part with any narrator is written with no run, as a module does at import", () => {
  expect(m.mergeTheme(m.theme, { narration: { narrator: "phonon/maeve" } }).narration.narrator).toBe("phonon/maeve");
  expect(m.mergeTheme(m.theme, { narration: { narrator: "nope" } }).narration.narrator).toBe("nope");
});

test("a voice that is not in the list is voice-unknown at the AulaVideo call, when the run resolves it", async () => {
  await using opened = await videoRun(await nodeEngine());
  const run = runUserCode(nope);
  if (run._tag === "Left") throw new Error("the AulaVideo call of nope throws");
  const video = run.right;
  const resolved = runUserCode(() => resolveVideo(video, EN));
  const thrown = resolved._tag === "Left" ? resolved.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(engine, thrown, "", {
    frames: (made: Error) => stackFrames(engine, made),
    name: (file) => file,
    exists: () => true,
  });
  expect(diagnostic.code).toBe("voice-unknown");
  expect(diagnostic.message).toContain('"nope"');
  expect(diagnostic.hint).toContain('"aula/aula"');
  expect(diagnostic.location?.line).toBe(nopeLine - 8);
});
