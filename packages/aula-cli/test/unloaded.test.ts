import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, say, show, videoRun } from "@beff/aula";
import { oneNarrator } from "aula-voice";
import type { Narrator } from "aula-voice";
import { Capabilities } from "@beff/diy";
import { fakePool, poolRun, renderReply } from "./fixtures/test-pool.ts";
import { expect, test } from "vitest";

import type { EnvCapability, NarratorCapability, ThreadCapability } from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeNarrator, testFs } from "./fixtures/capabilities.ts";
import { check, preview, timeline } from "../src/commands.ts";
import unloaded from "./fixtures/unloaded/index.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** `aula check` on the fixture project, whose chapter 2 does not load: its result and output. */
async function checkUnloaded(only: readonly string[]): Promise<{ ok: boolean; out: string[] }> {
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
    ...tested,
    clock: stillClock,
    fs: testFs,
    log: collectingLog(out, out),
    // A clock of 17 characters a second, with no word times.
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
  const ok = await check(capabilities, ROOT, ROOT, await resolvedVideo(unloaded), only, false, []);
  return { ok, out };
}

test("check of a chapter by number: it prints the findings of that chapter, and does not run the chapter that does not load", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(await checkUnloaded(["1"])).toMatchSnapshot();
});

test("check of the whole video: it reports the chapter that does not load, and checks the others", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(await checkUnloaded([])).toMatchSnapshot();
});

const theme: m.ThemePart = {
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

/** The fake narrator, recording every cue that it timed. */
function recordingNarrator(timed: string[]): Narrator {
  const base = fakeNarrator(1200);
  return {
    speak: (words, text) => base.speak(words, text),
    time: (words, text) => {
      timed.push(words.join(" "));
      return base.time(words, text);
    },
    tryTime: (words, text) => {
      timed.push(words.join(" "));
      return base.tryTime(words, text);
    },
    predict: (words, text) => {
      timed.push(words.join(" "));
      return base.predict(words, text);
    },
  };
}

test("preview and timeline of a named chapter succeed when another chapter does not load, without timing the other chapters", async () => {
  await using run = await videoRun(await nodeEngine());
  await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-unloaded-preview-"));
  const work = workFolder.path;
  const out: string[] = [];
  const timed: string[] = [];
  const capabilities = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | EnvCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | ThreadCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    env: { variables: {}, temp: work, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    log: collectingLog(out, out),
    narrator: oneNarrator(recordingNarrator(timed)),
    ...poolRun(fakePool(renderReply).pool),
  });

  const outDir = path.join(work, "out");
  expect(await preview(capabilities, ROOT, ROOT, await resolvedVideo(unloaded), outDir, ["1"], false)).toBe(true);
  expect(timed).toEqual(["Good.", "A square appears."]);
  // It writes only pictures, and ends with the count line of `check`.
  expect(out.slice(-2)).toEqual([
    path.join(outDir, "good", "motion", "sheet-00.png"),
    "unloaded: 0 errors, 1 warnings, 0 open moves",
  ]);

  const timelineOut: string[] = [];
  const timelineTimed: string[] = [];
  const timelineCaps = Capabilities.create<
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
    narrator: oneNarrator(recordingNarrator(timelineTimed)),
    log: collectingLog(timelineOut, timelineOut),
  });
  expect(await timeline(timelineCaps, ROOT, ROOT, await resolvedVideo(unloaded), ["1"], false)).toBe(true);
  expect(timelineTimed).toEqual(["Good.", "A square appears."]);
  expect(timelineOut.join("")).toContain("## good");
  expect(timelineOut.join("")).toMatch(/\nunloaded: 0 errors, 1 warnings, 0 open moves\n$/);
});

test("timeline of the whole video prints the chapter that does not load with its error, and no items", async () => {
  await using run = await videoRun(await nodeEngine());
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
    ...tested,
    clock: stillClock,
    fs: testFs,
    narrator: oneNarrator(recordingNarrator([])),
    log: collectingLog(out, null),
  });
  expect(await timeline(capabilities, ROOT, ROOT, await resolvedVideo(unloaded), [], false)).toBe(false);
  const text = out.join("");
  const broken = text.slice(text.indexOf("## broken"));
  expect(broken.split("\n").slice(0, 3)).toEqual([
    "## broken",
    "              error[type-error]: video unloaded, chapter 2: m.Nothing is not a function",
    "                --> packages/aula-cli/test/fixtures/unloaded/broken.ts:10:11",
  ]);
  // With an error, nothing is timed: the items of the good chapter have no second, and there is no pace.
  expect(text).toMatch(/^ +\d+ +- paragraph$/m);
  expect(text).not.toContain("Pace:");
  expect(text.endsWith("unloaded: 1 errors, 1 warnings, 0 open moves\n")).toBe(true);
});

test("parallel previews of separate chapters on one project succeed while a third chapter is broken", async () => {
  await using run = await videoRun(await nodeEngine());
  await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-parallel-preview-"));
  const work = workFolder.path;
  const alpha = AulaChapter({
    id: "alpha",
    heading: say`Alpha`,
    metaphor: "a square",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Alpha draws a square.`,
      show`square``25%`((s) => s.play(m.FadeIn(m.Square()))),
    ],
  });
  const beta = AulaChapter({
    id: "beta",
    heading: say`Beta`,
    metaphor: "a circle",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Beta draws a circle.`,
      show`circle``25%`((s) => s.play(m.FadeIn(m.Circle()))),
    ],
  });
  const broken = AulaChapter({
    id: "editing",
    heading: say`Editing`,
    metaphor: "a draft",
    camera: "off",
    timeline: () => {
      throw new ReferenceError("halfEditedSymbol is not defined");
    },
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "parallel",
      music: false,
      title: say`Parallel`,
      theme,
      chapters: [lazy(alpha), lazy(beta), lazy(broken)],
    }),
  );
  const outDir = path.join(work, "out");

  const runPreview = async (chapter: string) => {
    const out: string[] = [];
    const timed: string[] = [];
    const capabilities = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | EnvCapability
      | FsCapability
      | RunStorageCapability
      | LogCapability
      | NarratorCapability
      | ThreadCapability
      | TexCapability
    >({
      ...tested,
      clock: stillClock,
      env: { variables: {}, temp: work, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
      fs: testFs,
      log: collectingLog(out, out),
      narrator: oneNarrator(recordingNarrator(timed)),
      ...poolRun(fakePool(renderReply).pool),
    });
    const ok = await preview(capabilities, ROOT, ROOT, project, outDir, [chapter], false);
    return { ok, out, timed };
  };

  const [first, second] = await Promise.all([runPreview("1"), runPreview("2")]);
  expect(first.ok).toBe(true);
  expect(second.ok).toBe(true);
  expect(first.timed).toEqual(["Alpha.", "Alpha draws a square."]);
  expect(second.timed).toEqual(["Beta.", "Beta draws a circle."]);
  expect(first.out).toContain(path.join(outDir, "alpha", "stills", "sheet-00.png"));
  expect(second.out).toContain(path.join(outDir, "beta", "stills", "sheet-00.png"));
  expect(existsSync(path.join(outDir, "alpha", "moves.md"))).toBe(false);
});

test("check of a chapter by number does not call the timeline of another chapter", async () => {
  await using run = await videoRun(await nodeEngine());
  let called = 0;
  const named = AulaChapter({
    id: "named",
    heading: say`Named`,
    metaphor: "a square",
    camera: "off",
    timeline: () => [paragraph({}, {}), say`A square appears.`, show`square``25%`((s) => s.play(m.FadeIn(m.Square())))],
  });
  const other = AulaChapter({
    id: "other",
    heading: say`Other`,
    metaphor: "a draft",
    camera: "off",
    timeline: () => {
      called++;
      throw new ReferenceError("halfEditedSymbol is not defined");
    },
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "lazy",
      music: false,
      title: say`Lazy`,
      theme,
      chapters: [lazy(named), lazy(other)],
    }),
  );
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
    ...tested,
    clock: stillClock,
    fs: testFs,
    narrator: oneNarrator(recordingNarrator([])),
    log: collectingLog(out, out),
  });
  expect(await check(capabilities, ROOT, ROOT, project, ["1"], false, [])).toBe(true);
  expect(called).toBe(0);
  expect(out.at(-1)).toBe("lazy: 0 errors, 0 warnings, 0 open moves");
});

test("timeline on a chapter with an unpronounceable paragraph prints the error under its item, with no seconds", async () => {
  await using run = await videoRun(await nodeEngine());
  const silent = AulaChapter({
    id: "silent",
    heading: say`Silent`,
    metaphor: "a box",
    camera: "off",
    timeline: () => [paragraph({}, {}), say`...`, show`box``25%`],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "silent",
      music: false,
      title: say`Silent`,
      theme,
      chapters: [lazy(silent)],
    }),
  );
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
    ...tested,
    clock: stillClock,
    fs: testFs,
    narrator: oneNarrator(recordingNarrator([])),
    log: collectingLog(out, null),
  });
  expect(await timeline(capabilities, ROOT, ROOT, project, ["1"], false)).toBe(false);
  const lines = out.join("").split("\n");
  // The three items are on one line of this file: the error goes to the last of them.
  const printed = lines.filter((line) => /^ +\d+ +- /.test(line));
  expect(printed.map((line) => line.replace(/^ +\d+ +- +/, ""))).toEqual(["paragraph", "say  ...", "open box (25%)"]);
  const open = lines.indexOf(printed[2] ?? "");
  expect(lines[open + 1]).toBe('              error[paragraph-no-spoken]: paragraph "..." has no spoken words');
  expect(lines.at(-2)).toMatch(/^silent: 1 errors, \d+ warnings, 1 open moves$/);
});
