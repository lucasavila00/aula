// The notes of `aula check` (#495): one for each word whose reading is not clear.
import { fileURLToPath } from "node:url";

import type { Voice } from "@beff/aula-core";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { ClockCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { check } from "./commands.ts";
import notes from "./fixtures/notes/index.ts";
import { oneNarrator } from "@beff/aula-narration";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURE = "packages/aula-cli-src/src/fixtures/notes";

/** `aula check` on the fixture project, with the voice `voice` of the run when given: its result and its output. */
async function checkNotes(
  only: readonly string[],
  json = false,
  voice?: Voice,
): Promise<{ ok: boolean; out: string[] }> {
  const out: string[] = [];
  const capabilities = Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out),
    // A clock of 17 characters a second, with no word times: enough for timing warnings.
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: () => Promise.reject(new Error("check does not time the sound")),
      tryTime: () => Promise.reject(new Error("check does not time the sound")),
      predict: async (_capabilities, words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
      }),
    }),
  });
  const ok = await check(capabilities, ROOT, notes, only, json, voice);
  return { ok, out };
}

test("check prints one note for each unclear word, after the findings, and it still passes", async () => {
  expect(await checkNotes([])).toEqual({
    ok: true,
    out: [
      // "Vello" in the title and "vello" are one word. The project lexicon decides "Lottie",
      // in the heading too, but its reading has phonemes and no say, so it also gets a note for
      // phonon (#1385), in this run as in a run with a Phonon voice.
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

test("check of a chapter by name prints only the notes of that chapter", async () => {
  expect(await checkNotes(["decided"])).toEqual({
    ok: true,
    out: [
      `note: "vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/ (1 use, at ${FIXTURE}/decided.ts:9)`,
      "1 note: a note is not an error. Give each word its reading with pronounce or in the video lexicon",
      "notes: 0 errors, 0 warnings, 0 open moves",
    ],
  });
});

test("check --json prints one JSON object with the counts, the findings and the same notes", async () => {
  const { ok, out } = await checkNotes([], true);
  expect(ok).toBe(true);
  expect(out).toHaveLength(1);
  expect(JSON.parse(out[0] ?? "")).toEqual({
    name: "notes",
    errors: 0,
    warnings: 0,
    openMoves: 0,
    others: { errors: 0, warnings: 0 },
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

test("check gives the same notes with a voice of aula and with a Phonon voice (#1385)", async () => {
  const aula = await checkNotes([], false, "aula/aula");
  const phonon = await checkNotes([], false, "phonon/maeve");
  expect(phonon).toEqual(aula);
  expect(aula.out).toContain(
    `note: "Lottie": it has no reading for phonon, so the voices of phonon say it as written. Give its reading a say: { say: "…", phonemes: … } (2 uses, the first at ${FIXTURE}/words.ts:6)`,
  );
});
