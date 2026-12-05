import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineChapter, defineProject, m, paragraph, say, show } from "@beff/aula";
import { importUserModule } from "@beff/aula-core/run";
import type { Theme } from "@beff/aula-core/text";
import { britishPhonemizer, KOKORO_VOCAB, speakAulaVoice, timeAulaVoice } from "@beff/aula-narration";
import { diagnosticsOf } from "@beff/aula-project";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
  RenderCapability,
} from "./capabilities.ts";
import { check, preview, timeline } from "./commands.ts";
import unloaded from "./fixtures/unloaded/index.ts";
import { createLocks } from "./locks.ts";
import { host, loadProject } from "./project.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** `aula check` on the fixture project, whose chapter 2 does not load: its result and output. */
async function checkUnloaded(only: readonly string[]): Promise<{ ok: boolean; out: string[] }> {
  const out: string[] = [];
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-unloaded-check-"));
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
        // A clock of 17 characters a second, with no word times.
        narrator: {
          speak: () => Promise.reject(new Error("check does not speak")),
          time: (words) => Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, words: null }),
        },
      }),
    );
    const ok = await check(capabilities, ROOT, unloaded, only);
    return { ok, out };
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

test("check of a chapter by name: it prints the findings of that chapter, and only the counts of the chapter that does not load", async () => {
  expect(await checkUnloaded(["01-good"])).toMatchSnapshot();
});

test("check of the whole project: it reports the chapter that does not load, and checks the others", async () => {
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

/** A narrator that runs the real `timeAulaVoice` and `timesOfWords` pipeline on a deterministic
 * duration table, recording every cue that it timed. */
function realPipelineNarrator(timed: string[]) {
  const model = {
    speak: (ids: readonly number[]) => ({
      audio: new Float32Array(durations(ids).length * 600),
      durations: durations(ids),
    }),
    durations: (ids: readonly number[]) => durations(ids),
  };
  return {
    speak: (words: readonly string[]) => speakAulaVoice({ model, phonemize }, words),
    time: (words: readonly string[]) => {
      timed.push(words.join(" "));
      return timeAulaVoice({ model, phonemize }, words);
    },
  };
}

test("preview and timeline of a named chapter succeed when another chapter does not load, without timing the other chapters", async () => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-unloaded-preview-"));
  try {
    const out: string[] = [];
    const timed: string[] = [];
    const base = Capabilities.create<ClockCapability | FsCapability | LogCapability>({
      clock: { now: () => 0, timeout: () => new AbortController().signal },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: {
        out: (line) => void out.push(line),
        write: (text) => void out.push(text),
        err: (line) => void out.push(line),
      },
    });
    const locks = createLocks(base, path.join(work, "heavy.lock"));
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<EnvCapability | LocksCapability | NarratorCapability | RenderCapability>({
        env: { variables: {}, temp: work, parallelism: 2 },
        locks,
        narrator: realPipelineNarrator(timed),
        render: {
          pictures: ({ out: folder, groups }) =>
            Promise.resolve(groups.map((g) => path.join(folder, g.folder, "sheet-00.png"))),
          clip: () => Promise.resolve(),
        },
      }),
    );

    const outDir = path.join(work, "out");
    expect(await preview(capabilities, ROOT, unloaded, outDir, ["01-good"])).toBe(true);
    expect(timed).toEqual(["Good.", "A square appears."]);
    expect(out).toContain("other chapters: 1 errors, 0 warnings");
    expect(out).toContain(path.join(outDir, "01-good", "moves.md"));

    const timelineOut: string[] = [];
    const timelineTimed: string[] = [];
    const timelineCaps = Capabilities.create<FsCapability | LogCapability | NarratorCapability>({
      fs: { ...fs, existsSync, statSync, readFileSync },
      narrator: realPipelineNarrator(timelineTimed),
      log: {
        out: (line) => void timelineOut.push(line),
        write: (text) => void timelineOut.push(text),
        err: (line) => void timelineOut.push(line),
      },
    });
    expect(await timeline(timelineCaps, ROOT, unloaded, ["01-good"])).toBe(true);
    expect(timelineTimed).toEqual(["Good.", "A square appears."]);
    expect(timelineOut.join("")).toContain("## 01-good");
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
});

test("parallel previews of separate chapters on one project succeed while a third chapter is broken", async () => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-parallel-preview-"));
  try {
    const alpha = defineChapter({
      heading: "Alpha",
      metaphor: "a square",
      rows: () => [paragraph(), say`Alpha draws a square.`, show`square``25%`((s) => s.play(m.FadeIn(m.Square())))],
    });
    const beta = defineChapter({
      heading: "Beta",
      metaphor: "a circle",
      rows: () => [paragraph(), say`Beta draws a circle.`, show`circle``25%`((s) => s.play(m.FadeIn(m.Circle())))],
    });
    const broken = defineChapter({
      heading: "Editing",
      metaphor: "a draft",
      rows: () => {
        throw new ReferenceError("halfEditedSymbol is not defined");
      },
    });
    const project = defineProject({ title: "Parallel", theme, chapters: [alpha, beta, broken] });
    const lockFile = path.join(work, "heavy.lock");
    const outDir = path.join(work, "out");
    let now = 0;

    const runPreview = async (chapter: string) => {
      const out: string[] = [];
      const timed: string[] = [];
      const base = Capabilities.create<ClockCapability | FsCapability | LogCapability>({
        clock: {
          now: () => (now += 10),
          timeout: () => new AbortController().signal,
        },
        fs: { ...fs, existsSync, statSync, readFileSync },
        log: {
          out: (line) => void out.push(line),
          write: (text) => void out.push(text),
          err: (line) => void out.push(line),
        },
      });
      const capabilities = Capabilities.extend(
        base,
        Capabilities.create<EnvCapability | LocksCapability | NarratorCapability | RenderCapability>({
          env: { variables: {}, temp: work, parallelism: 2 },
          locks: createLocks(base, lockFile),
          narrator: realPipelineNarrator(timed),
          render: {
            pictures: ({ out: folder, groups }) =>
              Promise.resolve(groups.map((g) => path.join(folder, g.folder, "sheet-00.png"))),
            clip: () => Promise.resolve(),
          },
        }),
      );
      const ok = await preview(capabilities, ROOT, project, outDir, [chapter]);
      return { ok, out, timed };
    };

    const [first, second] = await Promise.all([runPreview("01-alpha"), runPreview("02-beta")]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(first.timed).toEqual(["Alpha.", "Alpha draws a square."]);
    expect(second.timed).toEqual(["Beta.", "Beta draws a circle."]);
    expect(existsSync(path.join(outDir, "01-alpha", "moves.md"))).toBe(true);
    expect(existsSync(path.join(outDir, "02-beta", "moves.md"))).toBe(true);
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
});

test("when a module-level error in another chapter stops loading the project, the diagnostic names that chapter", async () => {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-load-other-"));
  try {
    await fs.writeFile(
      path.join(work, "good.ts"),
      `export default { heading: "Good chapter", metaphor: "a box", rows: () => [] };\n`,
    );
    await fs.writeFile(
      path.join(work, "editing.ts"),
      `throw new ReferenceError("wipSymbol is not defined");\nexport default { heading: "Half edited", metaphor: "a box", rows: () => [] };\n`,
    );
    await fs.writeFile(
      path.join(work, "index.ts"),
      `import good from "./good.ts";\nimport editing from "./editing.ts";\nexport default { chapters: [good, editing] };\n`,
    );
    const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });
    const h = host(capabilities, work);

    const other = await importUserModule(() => loadProject(capabilities, work, work, ["01-good-chapter"]));
    const otherDiag = other._tag === "Left" ? diagnosticsOf(other.left, h)[0] : undefined;
    expect(otherDiag?.message).toBe("stopped by an error in 02-half-edited: wipSymbol is not defined");
    expect(otherDiag?.location?.file).toBe("editing.ts");

    const own = await importUserModule(() => loadProject(capabilities, work, work, ["02-half-edited"]));
    const ownDiag = own._tag === "Left" ? diagnosticsOf(own.left, h)[0] : undefined;
    expect(ownDiag?.message).toBe("wipSymbol is not defined");

    // Plain Node TypeScript syntax error in another chapter module via `cli.ts`.
    await fs.writeFile(
      path.join(work, "editing.ts"),
      `const broken = ;\nexport default { heading: "Half edited", metaphor: "a box", rows: () => [] };\n`,
    );
    const cli = fileURLToPath(new URL("cli.ts", import.meta.url));
    const ran = spawnSync("node", [cli, "check", work, "01-good-chapter"], { cwd: work, encoding: "utf8" });
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain("error: stopped by an error in 02-half-edited: syntax error:");
    expect(ran.stderr).toContain("--> editing.ts:1");
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
});

test("timeline on a chapter with an unpronounceable paragraph reports the chapter, the text and the line", async () => {
  const silent = defineChapter({
    heading: "Silent",
    metaphor: "a box",
    rows: () => [paragraph(), say`...`, show`box``25%`],
  });
  const project = defineProject({ title: "Silent", theme, chapters: [silent] });
  const capabilities = Capabilities.create<FsCapability | LogCapability | NarratorCapability>({
    fs: { ...fs, existsSync, statSync, readFileSync },
    narrator: realPipelineNarrator([]),
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
  });
  const result = await importUserModule(() => timeline(capabilities, ROOT, project, ["01-silent"]));
  const diag = result._tag === "Left" ? diagnosticsOf(result.left, host(capabilities, ROOT))[0] : undefined;
  expect(diag?.message).toBe('cannot narrate paragraph in 01-silent: "..." has no spoken words');
  expect(diag?.location?.file).toBe("packages/aula-cli-src/src/unloaded.test.ts");
});
