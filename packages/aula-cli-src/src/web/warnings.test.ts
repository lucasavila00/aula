// A chapter with a slow move: its timing warning reaches the `aula web` terminal, and the page
// markup has no `.warnings` box for it (#612).

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import {
  defineChapter,
  defineProject,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
} from "@beff/aula";
import { loadEngine } from "@beff/aula/run";
import { chapterNarration, narrationScript, renderDiagnostic } from "@beff/aula/text";

import type {
  ClockCapability,
  FsCapability,
  LogCapability,
  WatchCapability,
  WeightsCapability,
} from "../capabilities.ts";
import { serve } from "./server.ts";

const theme: m.Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

describe("aula web timing warnings", () => {
  test("a slow move prints its warning in the CLI; the page markup has no .warnings box", async () => {
    const markup = await fs.readFile(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../aula-app/src/markup.ts"),
      "utf8",
    );
    expect(markup).not.toMatch(/class="warnings"/);

    const project = defineProject({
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
    expect(warning?.location?.file).toBeTruthy();
    expect(warning?.location?.line).toBeGreaterThan(0);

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
      const response = await fetch(`${url}/warnings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([text]),
      });
      expect(response.status).toBe(204);
      expect(lines.slice(before)).toEqual([text]);
      // Unchanged rebuild: no second print.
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
