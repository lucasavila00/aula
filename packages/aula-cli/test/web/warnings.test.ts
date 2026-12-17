// A chapter with a slow move: the warning of a rule of the clock appears in `aula check`, and the
// page markup has no `.warnings` box (#612). Timing warnings are not reported through `aula web`.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Narrator } from "aula-voice";
import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, say, show, videoRun } from "@beff/aula";

import type { NarratorCapability } from "../../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "../fixtures/clock.ts";
import { collectingLog, testFs } from "../fixtures/capabilities.ts";
import { clock } from "../fixtures/rules.ts";
import { check } from "../../src/commands.ts";
import { oneNarrator } from "aula-voice";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { lazy, resolvedVideo } from "../test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const theme = {
  ruleSet: [clock],
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

/** A project with one slow move: a 0.3 s FadeIn on 25% of a long say (~1.5 s). */
function slowProject() {
  return AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "slow",
    music: false,
    title: say`Slow`,
    theme,
    chapters: [
      lazy(
        AulaChapter({
          id: "slow",
          heading: say`Slow`,
          metaphor: "a clock",
          camera: "off",
          timeline: () => [
            paragraph({}, {}),
            say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
            show`a square``25%`((s) => s.play(m.FadeIn(m.Square(), { runTime: 0.3 }))),
            say`It stays.`,
          ],
        }),
      ),
    ],
  });
}

/** Narrator clock: 0.3 s a word at 1000 samples/s (same as packages/aula/test/sync.test.ts). */
function fakeTiming(words: readonly string[]) {
  return {
    samples: words.length * 300,
    sampleRate: 1000,
    sentences: null,
    words: words.map((_, i) => i * 300),
  };
}

function fakeClock(): Narrator {
  return {
    speak: () => Promise.reject(new Error("does not speak")),
    time: (words) => Promise.resolve(fakeTiming(words)),
    tryTime: async (words) => ({ _tag: "Right" as const, right: fakeTiming(words) }),
    predict: async (words) => ({ _tag: "Right" as const, right: fakeTiming(words) }),
  };
}

describe("aula check timing warnings", () => {
  test("a rule of the clock warns in aula check; the page has no .warnings", async () => {
    await using run = await videoRun(await nodeEngine());
    const markup = await fs.readFile(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../aula-player/src/markup.ts"),
      "utf8",
    );
    expect(markup).not.toMatch(/class="warnings"/);

    const project = slowProject();
    await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-timing-check-"));
    const work = workFolder.path;
    const checkOut: string[] = [];
    const capabilities = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | FsCapability
      | RunStorageCapability
      | LogCapability
      | NarratorCapability
      | TexCapability
    >({
      ...tested,
      clock: stillClock,
      fs: testFs,
      log: collectingLog(checkOut, checkOut),
      narrator: oneNarrator(fakeClock()),
    });
    expect(await check(capabilities, work, work, await resolvedVideo(project), [], false, [])).toBe(true);
    const checkText = checkOut.join("\n");
    // The move runs 1.5 s, a quarter of its say, for 0.3 s in Manim.
    expect(checkText).toMatch(/warning\[test-clock\]: the move runs 1\.5 s, 0\.3 s in Manim/);
    expect(checkText).toMatch(/:\d+:\d+/);
    expect(checkText).toMatch(/0 errors, 2 warnings/);
  });
});
