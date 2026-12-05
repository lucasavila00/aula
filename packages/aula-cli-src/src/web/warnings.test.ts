// A chapter with a slow move: its timing warning appears in `aula check`, and the page markup has
// no `.warnings` box (#612). Timing warnings are not reported through `aula web`.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import { defineChapter, defineProject, m, paragraph, say, show } from "@beff/aula";

import type {
  ClockCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
} from "../capabilities.ts";
import { check } from "../commands.ts";
import { createLocks } from "../locks.ts";

const theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

/** A project with one slow move: a 0.3 s FadeIn on 25% of a long say (~1.5 s). */
function slowProject() {
  return defineProject({
    title: "Slow",
    theme,
    chapters: [
      defineChapter({
        heading: "Slow",
        metaphor: "a clock",
        rows: () => [
          paragraph(),
          say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
          show`a square``25%`((s) => s.play(m.FadeIn(m.Square(), { runTime: 0.3 }))),
          say`It stays.`,
        ],
      }),
    ],
  });
}

/** Narrator clock: 0.3 s a word at 1000 samples/s (same as packages/aula-core/src/sync.test.ts). */
function fakeClock() {
  return {
    speak: () => Promise.reject(new Error("does not speak")),
    time: (words: readonly string[]) =>
      Promise.resolve({
        samples: words.length * 300,
        sampleRate: 1000,
        words: words.map((text, i) => ({ text, start: i * 0.3, end: (i + 1) * 0.3 })),
      }),
  };
}

describe("aula check timing warnings", () => {
  test("a slow move warns in aula check; the page has no .warnings", async () => {
    const markup = await fs.readFile(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../aula-app/src/markup.ts"),
      "utf8",
    );
    expect(markup).not.toMatch(/class="warnings"/);

    const project = slowProject();
    const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-timing-check-"));
    const checkOut: string[] = [];
    try {
      const base = Capabilities.create<ClockCapability | FsCapability | LogCapability>({
        clock: { now: () => 0, timeout: () => new AbortController().signal },
        fs: { ...fs, existsSync, statSync, readFileSync },
        log: {
          out: (line) => void checkOut.push(line),
          write: (text) => void checkOut.push(text),
          err: (line) => void checkOut.push(line),
        },
      });
      const capabilities = Capabilities.extend(
        base,
        Capabilities.create<LocksCapability | NarratorCapability>({
          locks: createLocks(base, path.join(work, "heavy.lock")),
          narrator: fakeClock(),
        }),
      );
      expect(await check(capabilities, work, project, [])).toBe(true);
    } finally {
      await fs.rm(work, { recursive: true, force: true });
    }
    const checkText = checkOut.join("\n");
    expect(checkText).toMatch(/it moves slowly/);
    expect(checkText).toMatch(/:\d+:\d+/);
    expect(checkText).toMatch(/0 errors, 1 warnings/);
  });
});
