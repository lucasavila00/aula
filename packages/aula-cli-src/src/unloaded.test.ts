import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AulaChapter, AulaVideo, m, paragraph, say, show } from "@beff/aula";
import { importUserModule } from "@beff/aula-core/run";
import type { Theme } from "@beff/aula-core/text";
import { britishPhonemizer, KOKORO_VOCAB, speakAulaVoice, timingOf, tryTimeAulaVoice } from "@beff/aula-narration";
import type { Narrator } from "@beff/aula-narration/node";
import { diagnosticsOf } from "@beff/aula-video";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  LogCapability,
  NarratorCapability,
  RenderCapability,
} from "./capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { check, preview, timeline } from "./commands.ts";
import unloaded from "./fixtures/unloaded/index.ts";
import { host, loadVideo } from "./video.ts";
import { oneNarrator } from "@beff/aula-narration";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** `aula check` on the fixture project, whose chapter 2 does not load: its result and output. */
async function checkUnloaded(only: readonly string[]): Promise<{ ok: boolean; out: string[] }> {
  const out: string[] = [];
  const capabilities = Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void out.push(line),
    },
    // A clock of 17 characters a second, with no word times.
    narrator: oneNarrator({
      speak: () => Promise.reject(new Error("check does not speak")),
      time: (words) =>
        Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null }),
      tryTime: async (_capabilities, words) => ({
        _tag: "Right" as const,
        right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
      }),
    }),
  });
  const ok = await check(capabilities, ROOT, unloaded, only);
  return { ok, out };
}

test("check of a chapter by name: it prints the findings of that chapter, and only the counts of the chapter that does not load", async () => {
  expect(await checkUnloaded(["good"])).toMatchSnapshot();
});

test("check of the whole video: it reports the chapter that does not load, and checks the others", async () => {
  expect(await checkUnloaded([])).toMatchSnapshot();
});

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

const phonemize = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));

const durations = (ids: readonly number[]): number[] => ids.map((token) => (token === 0 ? 20 : 2));

/** A narrator that runs the real `speakAulaVoice` and `timesOfWords` pipeline on a deterministic
 * duration table, recording every cue that it timed. */
function realPipelineNarrator(timed: string[]): Narrator {
  const model = {
    speak: (ids: readonly number[]) => ({
      audio: new Float32Array(durations(ids).length * 600).fill(0.25),
      durations: durations(ids),
    }),
  };
  return {
    speak: (words, text) => speakAulaVoice({ model, phonemize }, words, text),
    time: async (words, text) => {
      timed.push(words.join(" "));
      return timingOf(await speakAulaVoice({ model, phonemize }, words, text));
    },
    tryTime: (capabilities, words, text) => {
      timed.push(words.join(" "));
      return tryTimeAulaVoice(capabilities, { model, phonemize }, words, text);
    },
  };
}

test("preview and timeline of a named chapter succeed when another chapter does not load, without timing the other chapters", async () => {
  await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-unloaded-preview-"));
  const work = workFolder.path;
  const out: string[] = [];
  const timed: string[] = [];
  const capabilities = Capabilities.create<
    ClockCapability | EnvCapability | FsCapability | LogCapability | NarratorCapability | RenderCapability
  >({
    clock: stillClock,
    env: { variables: {}, temp: work, parallelism: 2 },
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void out.push(line),
    },
    narrator: oneNarrator(realPipelineNarrator(timed)),
    render: {
      pictures: ({ out: folder, groups }) =>
        Promise.resolve(groups.map((g) => path.join(folder, g.folder, "sheet-00.png"))),
      clip: () => Promise.resolve(),
    },
  });

  const outDir = path.join(work, "out");
  expect(await preview(capabilities, ROOT, unloaded, outDir, ["good"])).toBe(true);
  expect(timed).toEqual(["Good.", "A square appears."]);
  // It writes only pictures, and ends with the count line of `check`.
  expect(out.slice(-3)).toEqual([
    path.join(outDir, "good", "motion", "sheet-00.png"),
    "other chapters: 1 errors, 0 warnings",
    "unloaded: 0 errors, 1 warnings, 0 open moves",
  ]);

  const timelineOut: string[] = [];
  const timelineTimed: string[] = [];
  const timelineCaps = Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: { ...fs, existsSync, statSync, readFileSync },
    narrator: oneNarrator(realPipelineNarrator(timelineTimed)),
    log: {
      out: (line) => void timelineOut.push(line),
      write: (text) => void timelineOut.push(text),
      err: (line) => void timelineOut.push(line),
    },
  });
  expect(await timeline(timelineCaps, ROOT, unloaded, ["good"])).toBe(true);
  expect(timelineTimed).toEqual(["Good.", "A square appears."]);
  expect(timelineOut.join("")).toContain("## good");
  expect(timelineOut.join("")).toMatch(
    /other chapters: 1 errors, 0 warnings\nunloaded: 0 errors, 1 warnings, 0 open moves\n$/,
  );
});

test("timeline of the whole video prints the chapter that does not load with its error, and no rows", async () => {
  const out: string[] = [];
  const capabilities = Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: { ...fs, existsSync, statSync, readFileSync },
    narrator: oneNarrator(realPipelineNarrator([])),
    log: { out: (line) => void out.push(line), write: (text) => void out.push(text), err: () => undefined },
  });
  expect(await timeline(capabilities, ROOT, unloaded, [])).toBe(false);
  const text = out.join("");
  const broken = text.slice(text.indexOf("## broken"));
  expect(broken.split("\n").slice(0, 3)).toEqual([
    "## broken",
    "              error[type-error]: m.Nothing is not a function",
    "                --> packages/aula-cli-src/src/fixtures/unloaded/broken.ts:10:11",
  ]);
  // With an error, nothing is timed: the rows of the good chapter have no second, and there is no pace.
  expect(text).toMatch(/^ +\d+ +- paragraph$/m);
  expect(text).not.toContain("Pace:");
  expect(text.endsWith("unloaded: 1 errors, 1 warnings, 0 open moves\n")).toBe(true);
});

test("parallel previews of separate chapters on one project succeed while a third chapter is broken", async () => {
  await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-parallel-preview-"));
  const work = workFolder.path;
  const alpha = AulaChapter({
    id: "alpha",
    heading: say`Alpha`,
    metaphor: "a square",
    camera: "off",
    rows: () => [paragraph(), say`Alpha draws a square.`, show`square``25%`((s) => s.play(m.FadeIn(m.Square())))],
  });
  const beta = AulaChapter({
    id: "beta",
    heading: say`Beta`,
    metaphor: "a circle",
    camera: "off",
    rows: () => [paragraph(), say`Beta draws a circle.`, show`circle``25%`((s) => s.play(m.FadeIn(m.Circle())))],
  });
  const broken = AulaChapter({
    id: "editing",
    heading: say`Editing`,
    metaphor: "a draft",
    camera: "off",
    rows: () => {
      throw new ReferenceError("halfEditedSymbol is not defined");
    },
  });
  const project = AulaVideo({
    id: "parallel",
    music: false,
    title: say`Parallel`,
    theme,
    chapters: [alpha, beta, broken],
  });
  const outDir = path.join(work, "out");

  const runPreview = async (chapter: string) => {
    const out: string[] = [];
    const timed: string[] = [];
    const capabilities = Capabilities.create<
      ClockCapability | EnvCapability | FsCapability | LogCapability | NarratorCapability | RenderCapability
    >({
      clock: stillClock,
      env: { variables: {}, temp: work, parallelism: 2 },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: {
        out: (line) => void out.push(line),
        write: (text) => void out.push(text),
        err: (line) => void out.push(line),
      },
      narrator: oneNarrator(realPipelineNarrator(timed)),
      render: {
        pictures: ({ out: folder, groups }) =>
          Promise.resolve(groups.map((g) => path.join(folder, g.folder, "sheet-00.png"))),
        clip: () => Promise.resolve(),
      },
    });
    const ok = await preview(capabilities, ROOT, project, outDir, [chapter]);
    return { ok, out, timed };
  };

  const [first, second] = await Promise.all([runPreview("alpha"), runPreview("beta")]);
  expect(first.ok).toBe(true);
  expect(second.ok).toBe(true);
  expect(first.timed).toEqual(["Alpha.", "Alpha draws a square."]);
  expect(second.timed).toEqual(["Beta.", "Beta draws a circle."]);
  expect(first.out).toContain(path.join(outDir, "alpha", "stills", "sheet-00.png"));
  expect(second.out).toContain(path.join(outDir, "beta", "stills", "sheet-00.png"));
  expect(existsSync(path.join(outDir, "alpha", "moves.md"))).toBe(false);
});

test("when a module-level error in another chapter stops loading the project, the diagnostic names that chapter", async () => {
  await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-load-other-"));
  const work = workFolder.path;
  await fs.writeFile(
    path.join(work, "good.ts"),
    `export default { id: "good-chapter", heading: "Good chapter", metaphor: "a box", rows: () => [] };\n`,
  );
  // The load error path reads the id of each chapter module from its source.
  await fs.writeFile(
    path.join(work, "editing.ts"),
    `throw new ReferenceError("wipSymbol is not defined");\nexport default { id: "cafe-resume", heading: "Café résumé!", metaphor: "a box", rows: () => [] };\n`,
  );
  await fs.writeFile(
    path.join(work, "index.ts"),
    `import good from "./good.ts";\nimport editing from "./editing.ts";\nexport default { chapters: [good, editing] };\n`,
  );
  const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
  const h = host(capabilities, work);

  const other = await importUserModule(() => loadVideo(capabilities, work, work, ["good-chapter"]));
  const otherDiag = other._tag === "Left" ? diagnosticsOf(other.left, h)[0] : undefined;
  expect(otherDiag?.message).toBe("stopped by an error in cafe-resume: wipSymbol is not defined");
  expect(otherDiag?.location?.file).toBe("editing.ts");

  const own = await importUserModule(() => loadVideo(capabilities, work, work, ["cafe-resume"]));
  const ownDiag = own._tag === "Left" ? diagnosticsOf(own.left, h)[0] : undefined;
  expect(ownDiag?.message).toBe("wipSymbol is not defined");

  // Plain Node TypeScript syntax error in another chapter module via `cli.ts`.
  await fs.writeFile(
    path.join(work, "editing.ts"),
    `const broken = ;\nexport default { id: "cafe-resume", heading: "Café résumé!", metaphor: "a box", rows: () => [] };\n`,
  );
  const cli = fileURLToPath(new URL("cli.ts", import.meta.url));
  const ran = spawnSync("node", [cli, "check", work, "good-chapter"], { cwd: work, encoding: "utf8" });
  expect(ran.status).toBe(1);
  expect(ran.stderr).toContain("error[syntax-error]: stopped by an error in cafe-resume: syntax error:");
  expect(ran.stderr).toContain("--> editing.ts:1");
});

test("timeline on a chapter with an unpronounceable paragraph prints the error under its row, with no seconds", async () => {
  const silent = AulaChapter({
    id: "silent",
    heading: say`Silent`,
    metaphor: "a box",
    camera: "off",
    rows: () => [paragraph(), say`...`, show`box``25%`],
  });
  const project = AulaVideo({ id: "silent", music: false, title: say`Silent`, theme, chapters: [silent] });
  const out: string[] = [];
  const capabilities = Capabilities.create<ClockCapability | FsCapability | LogCapability | NarratorCapability>({
    clock: stillClock,
    fs: { ...fs, existsSync, statSync, readFileSync },
    narrator: oneNarrator(realPipelineNarrator([])),
    log: { out: (line) => void out.push(line), write: (text) => void out.push(text), err: () => undefined },
  });
  expect(await timeline(capabilities, ROOT, project, ["silent"])).toBe(false);
  const lines = out.join("").split("\n");
  // The three rows are on one line of this file: the error goes to the last of them.
  const rows = lines.filter((line) => /^ +\d+ +- /.test(line));
  expect(rows.map((line) => line.replace(/^ +\d+ +- +/, ""))).toEqual(["paragraph", "say  ...", "open box (25%)"]);
  const open = lines.indexOf(rows[2] ?? "");
  expect(lines[open + 1]).toBe('              error[paragraph-no-spoken]: paragraph "..." has no spoken words');
  expect(lines.at(-2)).toMatch(/^silent: 1 errors, \d+ warnings, 1 open moves$/);
});
