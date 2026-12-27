// The narrator of the theme (#934, #1157): the voice of a run that gives none. One of the voices
// of the engine's catalog, and the default voice of the language when no part gives it. A theme with another id is
// written with no run (at import); the recommendation is data of the video, and `aula check`
// reports it with `voice-unknown` at the AulaVideo call.
import { expect, test } from "vitest";

import { catalogVoice, getCatalogMemoized } from "aula-engine";
import { AulaVideo } from "../src/video.ts";
import { AulaThumbnail } from "../src/thumbnail.ts";
import { m, resolveVideo, videoRun } from "../src/index.ts";
import { say } from "../src/engine.ts";
import { EN, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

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
        { ...EN, language: "pt-BR" },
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
    locale: "en-GB",
    name: "Hugh",
    gender: "male",
  });
  expect(catalogVoice(catalog, "phonon/zoey")).toMatchObject({ locale: "en-US" });
  expect(catalogVoice(catalog, "aula/george")).toMatchObject({ locale: "en-GB", name: "George" });
  expect(catalogVoice(catalog, "aula/dora-pt")).toMatchObject({ locale: "pt-BR", name: "Dora" });
  expect(catalogVoice(catalog, "aula/dora-es")).toMatchObject({ locale: "es-419", name: "Dora" });
});

test("every id is <family>/<speaker>", async () => {
  await using _run = await videoRun(await pageEngine());
  const catalog = await getCatalogMemoized(await pageEngine());
  for (const voice of catalog.voices) {
    expect(voice.id).toMatch(/^(aula|phonon)\/[a-z0-9-]+$/);
  }
});

test("a theme part with any narrator is written with no run, as a module does at import", () => {
  const kit: m.ThemePart = { narration: { narrator: "phonon/maeve" } };
  expect(m.mergeTheme(kit, { captions: { on: false } }).narration?.narrator).toBe("phonon/maeve");
  expect(m.mergeTheme(kit, { narration: { narrator: "nope" } }).narration?.narrator).toBe("nope");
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
