// The notes of `aula check` (#495): one for each word whose reading is not clear.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type {
  ClockCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
} from "./capabilities.ts";
import { check } from "./commands.ts";
import notes from "./fixtures/notes/index.ts";
import { createLocks } from "./locks.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURE = "packages/aula-cli-src/src/fixtures/notes";

/** `aula check` on the fixture project: its result and its output. */
async function checkNotes(only: readonly string[], json = false): Promise<{ ok: boolean; out: string[] }> {
  const out: string[] = [];
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-notes-check-"));
  try {
    const base = Capabilities.create<ClockCapability | FsCapability | LogCapability>({
      clock: { now: () => 0, timeout: () => new AbortController().signal },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: {
        out: (line) => void out.push(line),
        write: (text) => void out.push(text),
        err: (line) => void out.push(line),
      },
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<LocksCapability | NarratorCapability>({
        locks: createLocks(base, path.join(work, "heavy.lock")),
        // A clock of 17 characters a second, with no word times: enough for timing warnings.
        narrator: {
          speak: () => Promise.reject(new Error("check does not speak")),
          time: (words) => Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, words: null }),
        },
      }),
    );
    const ok = await check(capabilities, ROOT, notes, only, json);
    return { ok, out };
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

test("check prints one note for each unclear word, after the findings, and it still passes", async () => {
  expect(await checkNotes([])).toEqual({
    ok: true,
    out: [
      // "Vello" in the title and "vello" are one word. The project lexicon decides "Lottie",
      // in the heading too.
      `note: "vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/ (3 uses, the first at the title)`,
      `note: "Manim": no dictionary has it, and eSpeak NG says /mˈanɪm/ (2 uses, the first at ${FIXTURE}/words.ts:8)`,
      `note: "sin": the context decides its reading, and the lexicon says "sine" (1 use, at ${FIXTURE}/words.ts:8)`,
      `note: "GB": the context decides its reading, and the lexicon says "gigabytes" (1 use, at ${FIXTURE}/words.ts:14)`,
      "4 notes: a note is not an error. Give each word its reading with pronounce or in the project lexicon",
      "notes: 0 errors, 0 warnings, 0 open moves",
    ],
  });
});

test("check of a chapter by name prints only the notes of that chapter", async () => {
  expect(await checkNotes(["02-decided"])).toEqual({
    ok: true,
    out: [
      `note: "vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/ (1 use, at ${FIXTURE}/decided.ts:7)`,
      "1 note: a note is not an error. Give each word its reading with pronounce or in the project lexicon",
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
      { word: "Manim", kind: "unknown", reading: "mˈanɪm", uses: 2, place: `${FIXTURE}/words.ts:8` },
      { word: "sin", kind: "ambiguous", reading: "sine", uses: 1, place: `${FIXTURE}/words.ts:8` },
      { word: "GB", kind: "ambiguous", reading: "gigabytes", uses: 1, place: `${FIXTURE}/words.ts:14` },
    ],
  });
});
