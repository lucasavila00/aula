// The notes of `aula check` (#495): one for each word whose reading is not clear.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  say,
  show,
  resolveChapters,
  resolveVideo,
  type VideoInputs,
  videoRun,
} from "@beff/aula";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { check } from "../src/commands.ts";
import notes from "./fixtures/notes/index.ts";
import { EN, lazy, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";
import type { AssetsCapability, RunStorageCapability, PinnedFile, TexCapability } from "aula-engine";

/** The root bag of a test. */
const tested = await pageEngine();

// The root bag of the tests, with the hosted files of the taggers of the captions of pt-BR and es
// videos from the data of their crate.
const taggerData = new URL("../../../crates/aula-voice-g2p/data/", import.meta.url);
const withTaggers = {
  ...tested,
  assets: {
    ...tested.assets,
    hosted: (file: PinnedFile) =>
      readFile(new URL(file.name.replace(/-[0-9a-f]{8}(?=\.)/, ""), taggerData)).then((bytes) => ({
        _tag: "Right" as const,
        right: bytes,
      })),
  },
};

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURE = "packages/aula-cli/test/fixtures/notes";

/** `aula check` on `project` (the fixture project by default): its result and its output. `check`
 * has no voice of the run (#1384), so a test that varies the voice varies the narrator of the theme. */
async function checkNotes(
  only: readonly string[],
  json: boolean,
  project: AulaVideo,
  inputs: VideoInputs,
): Promise<{ ok: boolean; out: string[] }> {
  const out: string[] = [];
  const capabilities = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | TexCapability
  >({
    ...withTaggers,
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, out),
    // A clock of 17 characters a second, with no word times: enough for timing warnings.
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: () => Promise.reject(new Error("check does not time the sound")),
      tryTime: () => Promise.reject(new Error("check does not time the sound")),
      predict: async (words) => ({
        tag: "timing" as const,
        val: { samples: words.join(" ").length * 6, sampleRate: 100 },
      }),
    }),
  });
  const ok = await check(
    capabilities,
    ROOT,
    ROOT,
    inputs === EN ? await resolvedVideo(project) : await resolveChapters(resolveVideo(project, inputs)),
    only,
    json,
    [],
  );
  return { ok, out };
}

test("check prints one note for each unclear word, after the findings, and it still passes", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await checkNotes([], false, notes, EN)).toEqual({
    ok: true,
    out: [
      // "Vello" in the title and "vello" are one word. The project lexicon decides "Lottie",
      // in the heading too, but its reading has phonemes and no say, so it also gets a note for
      // text (#1385), in each run.
      `note[unknown]: "vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/`,
      "fix: give the word its reading with pronounce or in the video lexicon",
      `${FIXTURE}/words.ts`,
      `  6 note[reader]: "Lottie": it has no say, so a voice that reads text says it as written`,
      `  10 note[unknown]: "Manim": no dictionary has it, and eSpeak NG says /mˈanɪm/`,
      `  10 note[ambiguous]: "sin": the context decides its reading, and the lexicon says "sine"`,
      `  16 note[ambiguous]: "GB": the context decides its reading, and the lexicon says "gigabytes"`,
      "notes: 0 errors, 0 warnings, 0 open moves, 5 notes",
      "next: aula timeline --video notes",
    ],
  });
});

test("check of a chapter by number prints only the notes of that chapter", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await checkNotes(["2"], false, notes, EN)).toEqual({
    ok: true,
    out: [
      `${FIXTURE}/decided.ts`,
      `  9 note[unknown]: "vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/`,
      "    fix: give the word its reading with pronounce or in the video lexicon",
      "notes: 0 errors, 0 warnings, 0 open moves, 1 notes",
      "next: aula timeline --video notes",
    ],
  });
});

test("check --json prints one JSON object with the counts, the findings and the same notes", async () => {
  await using _run = await videoRun(await pageEngine());
  const { ok, out } = await checkNotes([], true, notes, EN);
  expect(ok).toBe(true);
  expect(out).toHaveLength(1);
  expect(JSON.parse(out[0] ?? "")).toEqual({
    name: "notes",
    errors: 0,
    warnings: 0,
    openMoves: 0,
    findings: [],
    notes: [
      { word: "vello", kind: "unknown", reading: "vˈɛlQ", uses: 3, place: null },
      { word: "Lottie", kind: "reader", reading: "text", uses: 2, place: `${FIXTURE}/words.ts:6` },
      { word: "Manim", kind: "unknown", reading: "mˈanɪm", uses: 2, place: `${FIXTURE}/words.ts:10` },
      { word: "sin", kind: "ambiguous", reading: "sine", uses: 1, place: `${FIXTURE}/words.ts:10` },
      { word: "GB", kind: "ambiguous", reading: "gigabytes", uses: 1, place: `${FIXTURE}/words.ts:16` },
    ],
  });
});

test("check of a pt-BR video gives the missing-data note and the reader notes (#1462)", async () => {
  await using _run = await videoRun(await pageEngine());
  const ptChapter = AulaChapter({
    id: "casa",
    heading: say`A casa`,
    metaphor: "a casa",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`O Docker chega em casa.`,
      show`a casa aparece``25%`((s) => {
        s.play(m.FadeIn(m.Square({ sideLength: 1 })));
      }),
    ],
  });
  const ptVideo = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "notes-pt",
    music: false,
    title: say`Título`,
    theme: m.mergeTheme(notes.theme, {
      narration: { lexicon: { Docker: { phonemes: { aula: "dˈɔker" } } } },
    }),
    chapters: [lazy(ptChapter)],
  });
  const { ok, out } = await checkNotes([], false, ptVideo, { ...EN, language: "pt-br" });
  expect(ok).toBe(true);
  expect(out).toContain(
    'note[missing-data]: "pt-BR": aula has no ambiguous list and no dictionary to miss for pt-BR, so a word whose reading the context decides gets no note here',
  );
  expect(
    out.some((line) =>
      line.includes('note[reader]: "Docker": it has no say, so a voice that reads text says it as written'),
    ),
  ).toBe(true);
  expect(out).toContain("notes-pt: 0 errors, 0 warnings, 0 open moves, 2 notes");
  expect(out.at(-1)).toBe("next: aula timeline --video notes-pt");
});

test("check gives the same notes whatever narrator the theme recommends (#1385, #1384)", async () => {
  await using _run = await videoRun(await pageEngine());
  // `check` has no voice of the run (#1384): the two runs are the fixture as written (the errors
  // theme, aula-voice) and the same project with `phonon/maeve` in its theme. The notes are the
  // reader notes of the two readers in each run (#1385), so both runs give them.
  const phononTheme: AulaVideo = {
    ...notes,
    theme: m.mergeTheme(notes.theme, { narration: { narrator: "phonon/maeve" } }),
  };
  const aula = await checkNotes([], false, notes, EN);
  const phonon = await checkNotes([], false, phononTheme, EN);
  expect(phonon).toEqual(aula);
  expect(aula.out).toContain(
    `  6 note[reader]: "Lottie": it has no say, so a voice that reads text says it as written`,
  );
});

test("check gives the same lines when the initial narrator changes from the default aula voice to a non-commercial voice", async () => {
  await using _run = await videoRun(await pageEngine());
  const chapter = AulaChapter({
    id: "casa",
    heading: say`A casa`,
    metaphor: "a casa",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`O Docker chega em casa.`,
      show`a casa aparece``25%`((s) => {
        s.play(m.FadeIn(m.Square({ sideLength: 1 })));
      }),
    ],
  });
  const video = AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "notes-voice",
    music: false,
    title: say`Título`,
    theme: m.mergeTheme(notes.theme, { narration: { narrator: "aula/dora-pt" } }),
    chapters: [lazy(chapter)],
  });
  const nonCommercial: AulaVideo = {
    ...video,
    theme: m.mergeTheme(video.theme, { narration: { narrator: "phonon/debora" } }),
  };
  const inputs = { ...EN, language: "pt-br" as const };
  const aula = await checkNotes([], false, video, inputs);
  const noticed = await checkNotes([], false, nonCommercial, inputs);
  expect(noticed).toEqual(aula);
  expect(aula.out).toContain("notes-voice: 0 errors, 0 warnings, 0 open moves, 1 notes");
  expect(aula.out.at(-1)).toBe("next: aula timeline --video notes-voice");
});
