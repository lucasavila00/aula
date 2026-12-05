// A chapter with a slow move: its timing warning appears in `aula check` and in the `aula web`
// terminal, and the page markup has no `.warnings` box (#612).

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import { defineChapter, defineProject, m, paragraph, readChapter, renderChapter, say, show } from "@beff/aula";
import { loadEngine } from "@beff/aula/run";
import { chapterNarration, narrationScript, renderDiagnostic, type Theme } from "@beff/aula/text";

import type {
  ClockCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
  WatchCapability,
  WeightsCapability,
} from "../capabilities.ts";
import { check } from "../commands.ts";
import { createLocks } from "../locks.ts";
import { serve } from "./server.ts";

const theme: Theme = {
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

/** Narrator clock: 0.3 s a word at 1000 samples/s (same as packages/aula/src/sync.test.ts). */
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

describe("aula check and aula web timing warnings", () => {
  test("a slow move warns in aula check and the aula web terminal; the page has no .warnings", async () => {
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

    // Same chapter, same warning text as the build worker would POST to aula web.
    const read = readChapter(project, 1);
    if (read.value === undefined) throw new Error("the chapter did not read");
    const cues = narrationScript(project, [read.value])[1] ?? [];
    const spoken = cues.map((cue) => ({
      samples: cue.words.length * 300,
      starts: Float64Array.from(cue.words, (_, i) => i * 0.3),
    }));
    const narration = chapterNarration(cues, spoken, 1000);
    const drawn = renderChapter(project, 1, { narration });
    const warning = drawn.diagnostics.find((d) => d.severity === "warning");
    expect(warning?.message).toMatch(/it moves slowly/);
    await loadEngine();
    const text = renderDiagnostic(warning!);
    expect(text).toMatch(/moves slowly/);
    expect(text).toMatch(/:\d+:\d+/);

    const root = await fs.mkdtemp(path.join(os.tmpdir(), "aula-web-warn-"));
    await fs.writeFile(
      path.join(root, "index.ts"),
      'import { defineProject } from "@beff/aula";\nexport default defineProject({ title: "Demo", chapters: [] });\n',
    );
    const lines: string[] = [];
    const stop = new AbortController();
    const capabilities = Capabilities.create<
      ClockCapability | FsCapability | LogCapability | WatchCapability | WeightsCapability
    >({
      clock: { now: () => 0, timeout: () => new AbortController().signal },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: { out: (line) => lines.push(line), write: () => undefined, err: () => undefined },
      watch: () => ({ close: () => undefined }),
      weights: () => Promise.resolve(new Uint8Array([1, 2])),
    });
    const running = serve(capabilities, { root, port: 0, stop: stop.signal });
    while (lines.length === 0) await new Promise((r) => setTimeout(r, 10));
    const url = /http:\/\/127\.0\.0\.1:\d+/.exec(lines[0] ?? "")?.[0];
    expect(url).toBeDefined();
    try {
      const before = lines.length;
      expect(
        (
          await fetch(`${url}/warnings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify([text]),
          })
        ).status,
      ).toBe(204);
      expect(lines.slice(before)).toEqual([text]);
      expect(
        (
          await fetch(`${url}/warnings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify([text]),
          })
        ).status,
      ).toBe(204);
      expect(lines.slice(before)).toEqual([text]);
    } finally {
      stop.abort();
      await running;
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
