// The notes of `aula check` (#495): one for each word whose reading is not clear.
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

import type { ClockCapability, LogCapability, NarratorCapability } from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { check } from "../src/commands.ts";
import notes from "./fixtures/notes/index.ts";
import { oneNarrator } from "aula-voice";
import { EN, lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";
import { Lazy, taggers, type EngineCapability, type TaggerCapability, type TexCapability } from "aula-engine";
import { readG2pFile } from "aula-engine/capability";

// The engine of the tests, with the taggers of the captions of pt-BR and es videos from the data
// of their crate. Their scope lives as long as the file.
const taggerData = new URL("../../../crates/aula-voice-g2p/data/", import.meta.url);
const taggerCode = { "pt-BR": "pt", es: "es" } as const;
const getTagger = taggers({
  ...nodeEngine(),
  lazies: Lazy.scope(),
  textFiles: {
    g2pFile: (name) => readG2pFile((url) => readFile(url), name),
    taggerFiles: async (language) => ({
      weights: await readFile(new URL(`tagger_${taggerCode[language]}.bin`, taggerData)),
      labels: await readFile(new URL(`labels_${taggerCode[language]}.txt`, taggerData)),
    }),
  },
});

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
    | EngineCapability
    | ClockCapability
    | FsCapability
    | LogCapability
    | NarratorCapability
    | TaggerCapability
    | TexCapability
  >({
    ...nodeEngine(),
    getTagger,
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, out),
    // A clock of 17 characters a second, with no word times: enough for timing warnings.
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: () => Promise.reject(new Error("check does not time the sound")),
      tryTime: () => Promise.reject(new Error("check does not time the sound")),
      predict: async (words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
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
  await using run = await videoRun(await nodeEngine());
  expect(await checkNotes([], false, notes, EN)).toEqual({
    ok: true,
    out: [
      // "Vello" in the title and "vello" are one word. The project lexicon decides "Lottie",
      // in the heading too, but its reading has phonemes and no say, so it also gets a note for
      // phonon (#1385), in each run.
      `note: "vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/ (3 uses, the first at the title)`,
      `note: "Lottie": it has no reading for phonon, so the voices of phonon say it as written. Give its reading a say: { say: "…", phonemes: … } (2 uses, the first at ${FIXTURE}/words.ts:6)`,
      `note: "Manim": no dictionary has it, and eSpeak NG says /mˈanɪm/ (2 uses, the first at ${FIXTURE}/words.ts:10)`,
      `note: "sin": the context decides its reading, and the lexicon says "sine" (1 use, at ${FIXTURE}/words.ts:10)`,
      `note: "GB": the context decides its reading, and the lexicon says "gigabytes" (1 use, at ${FIXTURE}/words.ts:16)`,
      "5 notes: a note is not an error. Give each word its reading with pronounce or in the video lexicon",
      "notes: 0 errors, 0 warnings, 0 open moves",
    ],
  });
});

test("check of a chapter by number prints only the notes of that chapter", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(await checkNotes(["2"], false, notes, EN)).toEqual({
    ok: true,
    out: [
      `note: "vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/ (1 use, at ${FIXTURE}/decided.ts:9)`,
      "1 note: a note is not an error. Give each word its reading with pronounce or in the video lexicon",
      "notes: 0 errors, 0 warnings, 0 open moves",
    ],
  });
});

test("check --json prints one JSON object with the counts, the findings and the same notes", async () => {
  await using run = await videoRun(await nodeEngine());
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
      { word: "Lottie", kind: "provider", reading: "phonon", uses: 2, place: `${FIXTURE}/words.ts:6` },
      { word: "Manim", kind: "unknown", reading: "mˈanɪm", uses: 2, place: `${FIXTURE}/words.ts:10` },
      { word: "sin", kind: "ambiguous", reading: "sine", uses: 1, place: `${FIXTURE}/words.ts:10` },
      { word: "GB", kind: "ambiguous", reading: "gigabytes", uses: 1, place: `${FIXTURE}/words.ts:16` },
    ],
  });
});

test("check of a pt-BR video gives the missing-data note and the provider notes (#1462)", async () => {
  await using run = await videoRun(await nodeEngine());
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
  const { ok, out } = await checkNotes([], false, ptVideo, { ...EN, language: "pt-BR" });
  expect(ok).toBe(true);
  expect(out).toContain(
    'note: "pt-BR": aula has no ambiguous list and no dictionary to miss for pt-BR, so a word whose reading the context decides gets no note here (3 uses, the first at the title)',
  );
  expect(out.some((line) => line.startsWith('note: "Docker": it has no reading for phonon'))).toBe(true);
  expect(out).toContain(
    "2 notes: a note is not an error. Give each word its reading with pronounce or in the video lexicon",
  );
  expect(out.at(-1)).toBe("notes-pt: 0 errors, 0 warnings, 0 open moves");
});

test("check gives the same notes whatever narrator the theme recommends (#1385, #1384)", async () => {
  await using run = await videoRun(await nodeEngine());
  // `check` has no voice of the run (#1384): the two runs are the fixture as written (the errors
  // theme, aula-voice) and the same project with `phonon/maeve` in its theme. The notes are the
  // provider notes of the two providers in each run (#1385), so both runs give them.
  const phononTheme: AulaVideo = {
    ...notes,
    theme: m.mergeTheme(notes.theme, { narration: { narrator: "phonon/maeve" } }),
  };
  const aula = await checkNotes([], false, notes, EN);
  const phonon = await checkNotes([], false, phononTheme, EN);
  expect(phonon).toEqual(aula);
  expect(aula.out).toContain(
    `note: "Lottie": it has no reading for phonon, so the voices of phonon say it as written. Give its reading a say: { say: "…", phonemes: … } (2 uses, the first at ${FIXTURE}/words.ts:6)`,
  );
});
