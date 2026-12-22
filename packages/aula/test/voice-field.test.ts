// The narrator of the theme (#934, #1157): the voice of a run that gives none. One of the voices
// of the engine's catalog, and the default voice of the language when no part gives it. A theme with another id is
// written with no run (at import); the recommendation is data of the video, and `aula check`
// reports it with `voice-unknown` at the AulaVideo call.
import path from "node:path";

import { expect, test } from "vitest";

import { catalogVoice, getCatalogMemoized, stackFrames } from "aula-engine";
import { AulaVideo } from "../src/video.ts";
import { AulaThumbnail } from "../src/thumbnail.ts";
import { checkNarrator, m, resolveVideo, videoRun } from "../src/index.ts";
import { say } from "../src/engine.ts";
import { EN, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

test("the default voice is the default voice of the language", async () => {
  await using _run = await videoRun(await pageEngine());
  const catalog = await getCatalogMemoized(await pageEngine());
  const voices = catalog.voices.map((voice) => voice.id);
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
  ).toBe("aula/george");
  expect(voices).toContain("aula/george");
  expect(
    (
      await resolvedVideo(
        AulaVideo({
          thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
          id: "no-voice-pt",
          title: say`No voice`,
          music: false,
          chapters: [],
        }),
        { ...EN, language: "pt-br" },
      )
    ).theme.narration.narrator,
  ).toBe("aula/dora-pt");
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

test("the catalog has the facts of each voice", async () => {
  await using _run = await videoRun(await pageEngine());
  const catalog = await getCatalogMemoized(await pageEngine());
  expect(catalogVoice(catalog, "phonon/hugh")).toMatchObject({
    provider: "phonon",
    locale: "en-GB",
    name: "Hugh",
    gender: "male",
  });
  expect(catalogVoice(catalog, "phonon/zoey")).toMatchObject({ provider: "phonon", locale: "en-US" });
  expect(catalogVoice(catalog, "aula/george")).toMatchObject({ provider: "aula", locale: "en-GB", name: "George" });
  expect(catalogVoice(catalog, "aula/dora-pt")).toMatchObject({ provider: "aula", locale: "pt-BR", name: "Dora" });
  expect(catalogVoice(catalog, "aula/dora-es")).toMatchObject({ provider: "aula", locale: "es-419", name: "Dora" });
  expect(catalog.voices.map((voice) => voice.id)).not.toContain("aula/retired");
});

test("every id is <provider>/<voice>, with the provider of its row", async () => {
  await using _run = await videoRun(await pageEngine());
  const catalog = await getCatalogMemoized(await pageEngine());
  for (const voice of catalog.voices) {
    const [provider, name, ...rest] = voice.id.split("/");
    expect(rest).toEqual([]);
    expect(name).toMatch(/^[a-z0-9-]+$/);
    expect(provider).toBe(voice.provider);
  }
});

test("an old id that has no provider is not a voice", async () => {
  await using _run = await videoRun(await pageEngine());
  const catalog = await getCatalogMemoized(await pageEngine());
  expect(catalog.voices.map((voice) => voice.id)).not.toContain("aula-voice");
});

test("a theme part with any narrator is written with no run, as a module does at import", () => {
  expect(m.mergeTheme(m.theme, { narration: { narrator: "phonon/maeve" } }).narration.narrator).toBe("phonon/maeve");
  expect(m.mergeTheme(m.theme, { narration: { narrator: "nope" } }).narration.narrator).toBe("nope");
});

test("a voice that is not in the list stays the recommendation of the video, for aula check to report", async () => {
  await using _opened = await videoRun(await pageEngine());
  const video = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "nope",
    title: say`Nope`,
    music: false,
    chapters: [],
    theme: { narration: { narrator: "nope" } },
  });
  const resolved = resolveVideo(video, EN);
  expect(resolved.theme.narration.narrator).toBe("nope");
});

const makeNarratorVideo = (narrator: string, preNarrators?: string[] | null | undefined): AulaVideo =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "narrator",
    title: say`Narrator`,
    music: false,
    chapters: [],
    theme: { narration: preNarrators == null ? { narrator } : { narrator, preNarrators } },
  });

test("checkNarrator reports voice-unknown and voice-language at the AulaVideo call", async () => {
  await using _run = await videoRun(await pageEngine());
  const host = {
    frames: (made: Error) => stackFrames(tested, made),
    name: (file: string) => path.basename(file),
    exists: () => true,
  };
  const hostVoice = "cloud-custom/name";
  const check = async (ids: string[]) =>
    checkNarrator(await resolvedVideo(makeNarratorVideo(hostVoice, ids)), { host });
  expect(await check([hostVoice, "aula/george"])).toEqual([]);
  expect(await check(["aula/george"])).toMatchObject([{ code: "narrator-not-pre-narrated" }]);
  expect(await check([hostVoice, "cloud-x/", "phonon/debora"])).toMatchObject([
    { code: "voice-unknown" },
    { code: "voice-language" },
  ]);
  const unknown = checkNarrator(await resolvedVideo(makeNarratorVideo("nope")), { host });
  expect(unknown).toEqual([
    expect.objectContaining({
      code: "voice-unknown",
      message: 'AulaVideo: theme.narration.narrator: "nope" is not a voice of aula',
      hint: expect.stringContaining('"aula/george"'),
      location: { file: "voice-field.test.ts", line: expect.any(Number), col: expect.any(Number) },
    }),
  ]);
  const wrong = checkNarrator(await resolvedVideo(makeNarratorVideo("phonon/debora")), { host });
  expect(wrong).toEqual([
    expect.objectContaining({
      code: "voice-language",
      message: 'AulaVideo: theme.narration.narrator: "phonon/debora" cannot speak a en video',
      hint: expect.stringContaining('"phonon/maeve"'),
      location: { file: "voice-field.test.ts", line: expect.any(Number), col: expect.any(Number) },
    }),
  ]);
  expect(checkNarrator(await resolvedVideo(makeNarratorVideo("aula/george")), { host })).toEqual([]);
  const extra = checkNarrator(await resolvedVideo(makeNarratorVideo("aula/george"), { ...EN, language: "pt-br" }), {
    host,
  });
  expect(extra).toEqual([
    expect.objectContaining({
      code: "voice-language",
      message: 'AulaVideo: theme.narration.narrator: "aula/george" cannot speak a pt-BR video',
      hint: expect.stringContaining('"aula/dora-pt"'),
    }),
  ]);
});
