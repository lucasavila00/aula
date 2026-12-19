// `aula check` on a repository: its entry module is one video or a series, in the order of `videos`.
// Drafts are skipped with the shared message unless `--include-drafts`; only-drafts exits 0 (#660).
// A series prints progress and a short summary on stderr (#677). Each result prints as its video
// finishes, with its time on stderr; a draft's skip line prints at once (#1367). With
// `--video <id>` (#1426) it checks only that video, loaded from the series module.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { EnvCapability } from "../src/capabilities.ts";
import type { NarratorCapability } from "aula-voice";
import type { SpawnCapability } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import { collectingLog, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { THUMBNAIL_MODULE } from "./fixtures/thumbnail-module.ts";
import { checkRepository } from "../src/commands.ts";
import { runJson } from "../src/problems.ts";
import { commandHelp, parseArgs, usageLine } from "../src/args.ts";
import { checkOptions } from "../src/run.ts";
import { resolveRepositoryProjects, repositoryPartFindings } from "../src/workspace-load.ts";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { stillClock } from "./fixtures/clock.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The line of `aula check` for the draft `wip` that it skips. */
const WIP_SKIPPED = "skipping wip because it is a draft (pass --include-drafts to check it)";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SERIES = path.join(ROOT, "fixtures/series");
const DRAFT = path.join(ROOT, "packages/aula-cli/test/fixtures/draft");
const FAILING = path.join(ROOT, "packages/aula-cli/test/fixtures/check-series");
const STATIC_CHAPTER = path.join(ROOT, "packages/aula-cli/test/fixtures/static-chapter");
const VOICE_LANGUAGE = path.join(ROOT, "packages/aula-cli/test/fixtures/voice-language");
// A series whose `beta` throws when any of its parts loads, and whose `alpha` has a chapter 2
// that throws when it loads.
const ISOLATED = path.join(ROOT, "packages/aula-cli/test/fixtures/isolated");
// The shape of #1426 (in the method package, so its series repository can give the theme of the
// method in its theme.ts, #1433): the repository gives the theme; neither video gives one.
const CHECK_VIDEO = path.join(ROOT, "packages/aula-method/test/check-video");
const PLAYLIST = CHECK_VIDEO;
const STRICT_PLAYLIST = path.join(CHECK_VIDEO, "strict-playlist");
const INTRO = path.join(CHECK_VIDEO, "intro");

type Caps = Capabilities<
  | AssetsCapability
  | ClockCapability
  | NarratorCapability
  | EnvCapability
  | FsCapability
  | RunStorageCapability
  | LogCapability
  | SpawnCapability
  | TexCapability
>;

async function withCaps<T>(
  run: (capabilities: Caps, out: string[], err: string[]) => Promise<T>,
  now: () => number,
  parallelism: number,
): Promise<{ ok: T; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-series-"));
  const work = workFolder.path;
  const base = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | EnvCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | SpawnCapability
    | TexCapability
  >({
    ...tested,
    clock: { ...stillClock, now },
    env: { variables: {}, temp: work, cores: parallelism, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    log: collectingLog(out, err),
    spawn: () => {
      throw new Error("check-series tests do not spawn");
    },
  });
  const capabilities = Capabilities.extend(
    base,
    Capabilities.create<NarratorCapability>({
      narrator: oneNarrator({
        speak: () => Promise.reject(new Error("check does not speak")),
        time: () => Promise.reject(new Error("check does not time the sound")),
        tryTime: () => Promise.reject(new Error("check does not time the sound")),
        predict: async (words) => ({
          tag: "timing" as const,
          val: { samples: words.join(" ").length * 6, sampleRate: 100 },
        }),
      }),
    }),
  );
  return { ok: await run(capabilities, out, err), out, err };
}

/** `aula check --json` on `repository`, as the CLI runs it: its exit code. */
function checkJson(
  capabilities: Capabilities<
    AssetsCapability | ClockCapability | NarratorCapability | FsCapability | RunStorageCapability | LogCapability
  >,
  repository: string,
): Promise<number> {
  return runJson(capabilities, ROOT, "repository", async () =>
    (await checkRepository(capabilities, ROOT, repository, [], true, false, undefined)) ? 0 : 1,
  );
}

function jsonResults(out: string[]): { name: string; errors: number }[] {
  return out
    .filter((line) => line.startsWith("{"))
    .map((line) => {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== "object" || parsed == null) throw new Error("check --json is not an object");
      const name = Reflect.get(parsed, "name");
      const errors = Reflect.get(parsed, "errors");
      if (typeof name !== "string" || typeof errors !== "number") {
        throw new Error("check --json is missing name or errors");
      }
      return { name, errors };
    });
}

/** A repository whose `theme` is a package specifier (#1444): one video at the repository, and a kit linked
 * in its `node_modules` (a link, as a `file:` kit is: Node strips types outside `node_modules`,
 * and a published kit ships built files) whose `package.json` exports `./theme` to its
 * `theme.ts`. The kit theme gives a background and one rule of its own, inline (the folder
 * installs no `@beff/aula-method`), so a check that loads it warns `kit-only-rule`. The caller
 * disposes the folder (`await using`). */
async function kitSpecifierRepository() {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-kit-specifier-"));
  const repository = temp.path;
  await fs.mkdir(path.join(repository, "kit"), { recursive: true });
  await fs.mkdir(path.join(repository, "node_modules"), { recursive: true });
  await fs.writeFile(
    path.join(repository, "kit/package.json"),
    JSON.stringify({ name: "my-kit", exports: { ".": "./theme.ts", "./theme": "./theme.ts" } }),
  );
  await fs.writeFile(
    path.join(repository, "kit/theme.ts"),
    [
      "export default {",
      '  picture: { background: "#102030" },',
      "  rules: {",
      '    "kit-only-rule": {',
      "      options: {},",
      '      create: () => ({ chapter: (_chapter, report) => report({ message: "the kit rule fired" }) }),',
      "    },",
      "  },",
      "};",
      "",
    ].join("\n"),
  );
  await fs.symlink("../kit", path.join(repository, "node_modules/my-kit"));
  // The project installs `@beff/aula` as a link, as a real project does (the test process loads
  // the entry natively, without the CLI's module hooks that remap it in `aula check`).
  await fs.mkdir(path.join(repository, "node_modules/@beff"), { recursive: true });
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(repository, "node_modules/@beff/aula"));
  await fs.writeFile(
    path.join(repository, "aula.json"),
    JSON.stringify({ entry: "./index.ts", theme: "my-kit/theme", language: "en" }),
  );
  await fs.writeFile(
    path.join(repository, "chapter.ts"),
    [
      'import { AulaChapter, paragraph, say } from "@beff/aula";',
      "",
      "export default AulaChapter({",
      '  id: "one",',
      "  heading: say`One`,",
      '  metaphor: "a square.",',
      '  camera: "push-in",',
      "  timeline: () => [paragraph({}, {}), say`A square appears.`],",
      "});",
      "",
    ].join("\n"),
  );
  await fs.writeFile(
    path.join(repository, "index.ts"),
    [
      'import { AulaVideo, say } from "@beff/aula";',
      "",
      'export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "kit-video", music: false, title: say`Kit video`, chapters: [() => import("./chapter.ts")] });',
      "",
    ].join("\n"),
  );
  await fs.writeFile(path.join(repository, "thumbnail.ts"), THUMBNAIL_MODULE);
  return temp;
}

/** A gate for a fake narrator: `wait` settles when the test calls `open`. With `fail`, the gated
 * cue fails once opened. */
interface Gate {
  wait: Promise<void>;
  open: () => void;
  fail?: boolean | null | undefined;
}

const unopened = (): void => undefined;

function gate(fail: boolean): Gate {
  let open = unopened;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open, fail };
}

interface GatedControls {
  waitForErr: (prefix: string) => Promise<void>;
  setNow: (ms: number) => void;
  open: (index: number) => void;
  out: string[];
  err: string[];
}

/** `checkRepository` on `folder` with a mutable fake clock and a gated narrator: the cues of video `i`
 * of the series fixture wait `gates[i]`. `drive` runs while the check is in flight: it waits
 * for stderr lines (promises, no timers), sets the clock and opens gates, so completion order is
 * the test's choice, not the scheduler's. */
async function gatedCheck(
  folder: string,
  gates: readonly Gate[],
  drive: (controls: GatedControls) => Promise<void>,
): Promise<{ ok: boolean; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  let now = 0;
  const waiters = new Map<string, () => void>();
  const waitForErr = (prefix: string): Promise<void> => {
    if (err.some((line) => line.startsWith(prefix))) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waiters.set(prefix, resolve);
    });
  };
  const log = {
    out: (line: string) => void out.push(line),
    write: (text: string) => void out.push(text),
    err: (line: string) => {
      err.push(line);
      for (const [prefix, resolve] of waiters) {
        if (line.startsWith(prefix)) {
          waiters.delete(prefix);
          resolve();
        }
      }
    },
  };
  await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-gated-"));
  const base = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | EnvCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | SpawnCapability
    | TexCapability
  >({
    ...tested,
    clock: { ...stillClock, now: () => now },
    env: { variables: {}, temp: workFolder.path, cores: 4, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    log,
    spawn: () => {
      throw new Error("check-series tests do not spawn");
    },
  });
  /** The gate of the video of a cue of the series fixture: the cues of `01-start-here` say "Start
   * Here" and "A dot appears", those of `02-next-steps` "Next Steps" and "A dot moves". */
  const gateOf = (words: readonly string[]): { wait: Promise<void>; fail: boolean } => {
    const current = gates[words.some((word) => /^(Start|appears)/.test(word)) ? 0 : 1];
    return { wait: current?.wait ?? Promise.resolve(), fail: current?.fail ?? false };
  };
  const capabilities = Capabilities.extend(
    base,
    Capabilities.create<NarratorCapability>({
      narrator: oneNarrator({
        speak: () => Promise.reject(new Error("check does not speak")),
        time: async (words) => {
          const { wait, fail } = gateOf(words);
          await wait;
          if (fail) throw new Error("the cue failed");
          return { samples: words.join(" ").length * 6, sampleRate: 100 };
        },
        tryTime: async (words) => {
          const { wait, fail } = gateOf(words);
          await wait;
          if (fail) throw new Error("the cue failed");
          return {
            tag: "timing" as const,
            val: { samples: words.join(" ").length * 6, sampleRate: 100 },
          };
        },
        // `aula check` times the cues with the predicted clock: it waits at the gate of its video.
        predict: async (words) => {
          const { wait, fail } = gateOf(words);
          await wait;
          if (fail) throw new Error("the cue failed");
          return {
            tag: "timing" as const,
            val: { samples: words.join(" ").length * 6, sampleRate: 100 },
          };
        },
      }),
    }),
  );
  const checking = checkRepository(capabilities, ROOT, folder, [], true, false, undefined);
  await drive({
    waitForErr,
    setNow: (ms) => {
      now = ms;
    },
    open: (index) => gates[index]?.open(),
    out,
    err,
  });
  return { ok: await checking, out, err };
}

const checkArgs = (argv: string[]) => checkOptions("/work", parseArgs("check", argv));

test("check options: the repository, chapters, --video, --json, --include-drafts, --repository", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(checkArgs([])).toEqual({ repository: "/work", only: [], json: false, includeDrafts: false, video: undefined });
  expect(checkArgs(["--repository", "fixtures", "--json", "--include-drafts"])).toEqual({
    repository: "/work/fixtures",
    only: [],
    json: true,
    includeDrafts: true,
    video: undefined,
  });
  expect(checkArgs(["1", "--video", "intro"])).toEqual({
    repository: "/work",
    only: ["1"],
    json: false,
    includeDrafts: false,
    video: "intro",
  });
  // The help shows --video, in the usage of #1426.
  expect(usageLine("check")).toBe("aula check [<chapter> ...] [--video <id>] [--include-drafts] [--json]");
  expect(commandHelp("check").split("\n")[0]).toBe(usageLine("check"));
});

test("--video <id> <chapter> on a series checks only that video and chapter, with the theme of the series repository (#1426, #1433)", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out, err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, PLAYLIST, ["1"], false, false, "intro"),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  const text = out.join("\n");
  // The rule of `method` runs: the repository theme came from the series repository's theme.ts, not from
  // the video (which gives none, so a check of its folder alone has no such rule).
  expect(text).toContain("warning[paragraph-no-move]: the paragraph has no move");
  // Only the chapter `one` of `intro`: not `two` of intro, and not `outro` at all.
  expect(text).toContain("intro/one.ts");
  expect(text).not.toContain("intro/two.ts");
  expect(text).not.toContain("outro");
  expect(out).toContain("intro: 0 errors, 1 warnings, 0 open moves");
  // One video picked: no progress lines, as a single-video run.
  expect(err).toEqual([]);

  const json = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, PLAYLIST, ["1"], true, false, "intro"),
    () => 0,
    4,
  );
  expect(jsonResults(json.out)).toEqual([expect.objectContaining({ name: "intro", errors: 0 })]);
});

test("a series with no --video still checks every video, with no chapters (#1426)", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out, err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, PLAYLIST, [], true, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  expect(
    jsonResults(out)
      .map((r) => r.name)
      .toSorted(),
  ).toEqual(["intro", "outro"]);
  expect(err.filter((line) => line.startsWith("checking "))).toEqual(["checking 1/2 intro", "checking 2/2 outro"]);
  expect(err.at(-1)).toBe("2 passed, 0 failed, 0 skipped, 0.0 s");
});

test("chapters on a series with no --video keep an error, with a hint to give --video and the ids (#1426)", async () => {
  await using run = await videoRun(await nodeEngine());
  await expect(
    withCaps(
      (capabilities) => checkRepository(capabilities, ROOT, PLAYLIST, ["1"], true, false, undefined),
      () => 0,
      4,
    ),
  ).rejects.toMatchObject({
    diagnostics: [
      {
        message: `aula check needs one video for its chapters: ${path.relative(ROOT, PLAYLIST)}/index.ts is a series; give --video <id>`,
        hint: "the ids of the videos: intro, outro",
      },
    ],
  });
});

test("an unknown --video id is an error that lists the ids, on a series and on one video (#1426)", async () => {
  await using run = await videoRun(await nodeEngine());
  await expect(
    withCaps(
      (capabilities) => checkRepository(capabilities, ROOT, PLAYLIST, [], true, false, "nope"),
      () => 0,
      4,
    ),
  ).rejects.toMatchObject({
    diagnostics: [
      {
        message: `aula check: ${path.relative(ROOT, PLAYLIST)}/index.ts has no video nope`,
        hint: "the ids of the videos: intro, outro",
      },
    ],
  });

  // On a folder that gives one video, --video must name that video, as in `timeline`.
  await expect(
    withCaps(
      (capabilities) => checkRepository(capabilities, ROOT, INTRO, [], true, false, "outro"),
      () => 0,
      4,
    ),
  ).rejects.toThrow(`aula check: ${path.relative(ROOT, INTRO)}/index.ts has no video outro`);
});

test("--video naming the one video of a folder works, with only its own theme (#1426, #1433)", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, INTRO, ["1"], false, false, "intro"),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  const text = out.join("\n");
  // The folder of the video alone: no repository theme of its own, so no rule of the method runs,
  // and nothing warns for the missing repository theme.
  expect(text).not.toContain("paragraph-no-move");
  expect(out).toContain("intro: 0 errors, 0 warnings, 0 open moves");
});

test("warningsAreErrors of aula.json applies under --video (#1426, #1652)", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, STRICT_PLAYLIST, ["1"], false, false, "intro"),
    () => 0,
    4,
  );
  expect(ok).toBe(false);
  expect(out.join("\n")).toContain("error[paragraph-no-move]: the paragraph has no move");
  expect(out).toContain("intro: 1 errors, 0 warnings, 0 open moves");
});

test("--video naming a draft needs --include-drafts, as in the commands of one video (#1426)", async () => {
  await using run = await videoRun(await nodeEngine());
  await expect(
    withCaps(
      (capabilities) => checkRepository(capabilities, ROOT, SERIES, [], true, false, "wip"),
      () => 0,
      4,
    ),
  ).rejects.toThrow("aula check: wip is a draft");
  const { ok, out } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, SERIES, [], true, true, "wip"),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  expect(jsonResults(out)).toEqual([expect.objectContaining({ name: "wip", errors: 0 })]);
});

test("multi list: skips drafts with the shared message and checks the rest", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out, err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, SERIES, [], true, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  expect(out).toContain(WIP_SKIPPED);
  // Results print in completion order, which for these instant narrators is not promised: both
  // videos are there, each as its own result.
  expect(
    jsonResults(out)
      .map((r) => r.name)
      .toSorted(),
  ).toEqual(["next-steps", "start-here"]);
  expect(err.filter((line) => line.startsWith("checking "))).toEqual([
    "checking 1/3 start-here",
    "checking 2/3 next-steps",
    "checking 3/3 wip",
  ]);
  expect(err.filter((line) => line.startsWith("checked ")).toSorted()).toEqual([
    "checked 1/3 start-here, 0.0 s",
    "checked 2/3 next-steps, 0.0 s",
  ]);
  expect(err).toContain("skipped 3/3 wip, 0.0 s");
  expect(err.at(-1)).toBe("2 passed, 0 failed, 1 skipped, 0.0 s");
});

test("singleton list: skips a draft project folder with the shared message and exits 0", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out, err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, DRAFT, [], true, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  expect(out).toEqual([WIP_SKIPPED]);
  expect(err).toEqual([]);
});

test("singleton list: --include-drafts checks a draft project folder", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out, err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, DRAFT, [], true, true),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  expect(out.some((line) => line.includes("skipping"))).toBe(false);
  expect(jsonResults(out)).toEqual([expect.objectContaining({ name: "wip", errors: 0 })]);
  expect(err).toEqual([]);
});

test("a chapter that an import statement brings in is chapter-static-import, at the chapter (ADR 16)", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, STATIC_CHAPTER, [], true, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(false);
  const parsed: unknown = JSON.parse(out.join("\n"));
  expect(parsed).toMatchObject({
    findings: expect.arrayContaining([
      expect.objectContaining({
        code: "chapter-static-import",
        location: expect.objectContaining({ file: "chapter.ts", line: 3 }),
        hint: expect.stringContaining('() => import("./chapter.ts")'),
      }),
    ]),
  });
});

test("a recommended narrator that does not speak the language of the video is voice-language at the AulaVideo call", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, VOICE_LANGUAGE, [], true, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(false);
  const parsed: unknown = JSON.parse(out.join("\n"));
  expect(parsed).toMatchObject({
    name: "voice-language",
    errors: 1,
    findings: [
      {
        severity: "error",
        code: "voice-language",
        message: 'AulaVideo: theme.narration.narrator: "phonon/debora" cannot speak a en video',
        hint: expect.stringContaining("phonon/maeve"),
        location: { file: "packages/aula-cli/test/fixtures/voice-language/index.ts" },
      },
    ],
  });
});

test("repositoryPartFindings gives the static-import findings of the bundle", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok: findings } = await withCaps(
    (capabilities) => repositoryPartFindings(capabilities, STATIC_CHAPTER, false, ["static-chapter"], false),
    () => 0,
    4,
  );
  expect(findings.get("static-chapter")).toEqual([
    expect.objectContaining({
      code: "chapter-static-import",
      location: expect.objectContaining({ file: "chapter.ts", line: 3 }),
    }),
  ]);
});

test("multi list: --include-drafts keeps draft projects in the list", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok: res } = await withCaps(
    (capabilities) => resolveRepositoryProjects(capabilities, SERIES, true),
    () => 0,
    4,
  );
  expect(res._tag).toBe("Right");
  if (res._tag !== "Right") throw new Error("the series did not resolve");
  expect(res.right.projects.map((p) => p.id)).toEqual(["start-here", "next-steps", "wip"]);
});

test("a theme from a package specifier loads in aula check and its rules run (#1444)", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await kitSpecifierRepository();
  const { ok, out } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, temp.path, [], false, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  // A warning only the kit theme provides: the specifier resolved to the kit, and its rule ran.
  expect(out.join("\n")).toContain("warning[kit-only-rule]: the kit rule fired");
  expect(out).toContain("kit-video: 0 errors, 1 warnings, 0 open moves");
});

test("a theme from a package specifier bundles (site/web) from the declared repository and applies (#1444)", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await kitSpecifierRepository();
  const { ok: res } = await withCaps(
    (capabilities) => resolveRepositoryProjects(capabilities, temp.path, false),
    () => 0,
    4,
  );
  expect(res._tag).toBe("Right");
  if (res._tag !== "Right") throw new Error("the repository did not resolve");
  const resolved = res.right;
  expect(resolved.projects.map((p) => p.id)).toEqual(["kit-video"]);
  // The kit theme is in the bundle (the synthetic entry imports the specifier from the repository)
  // and laid under the video: its background is the project's.
  expect(resolved.bundle.files.map((file) => file.code).join("\n")).toContain("kit-only-rule");
  expect(resolved.projects[0]?.background).toBe("#102030");
});

test("a series: the order of videos, not of the folder names; false when any video fails", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out, err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, FAILING, [], true, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(false);
  expect(out).toContain(WIP_SKIPPED);
  const results = new Map(jsonResults(out).map((r) => [r.name, r.errors]));
  // 02-bad is listed before 01-ok, and 04-unlisted, which the series does not import, is not there.
  // Results print in completion order, so the map, not the array order, carries the sense.
  expect(results.get("bad")).toBeGreaterThan(0);
  expect(results.get("ok")).toBe(0);
  expect(results.has("unlisted")).toBe(false);
  expect(err.filter((line) => line.startsWith("checking "))).toEqual([
    "checking 1/3 bad",
    "checking 2/3 ok",
    "checking 3/3 wip",
  ]);
  expect(err.filter((line) => line.startsWith("checked ")).toSorted()).toEqual([
    "checked 1/3 bad, 0.0 s",
    "checked 2/3 ok, 0.0 s",
  ]);
  expect(err).toContain("skipped 3/3 wip, 0.0 s");
  expect(err.at(-1)).toBe("1 passed, 1 failed, 1 skipped, 0.0 s");
});

test("multi list: progress and summary stay on stderr with --json", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out, err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, SERIES, [], true, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(true);
  for (const line of out) {
    if (line.startsWith("{")) JSON.parse(line);
  }
  expect(err.every((line) => !line.startsWith("{"))).toBe(true);
  expect(err[0]).toMatch(/^checking 1\/3 /);
  expect(err.at(-1)).toMatch(/passed, .* failed, .* skipped,/);
});

test("multi list: summary uses the clock for total time", async () => {
  await using run = await videoRun(await nodeEngine());
  let calls = 0;
  const { err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, SERIES, [], true, false, undefined),
    () => (calls++ === 0 ? 0 : 4500),
    4,
  );
  expect(err.at(-1)).toBe("2 passed, 0 failed, 1 skipped, 4.5 s");
});

test("multi list: a total of 119.6 seconds is 2 min 0 s, never 60 seconds", async () => {
  await using run = await videoRun(await nodeEngine());
  let calls = 0;
  const { err } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, SERIES, [], true, false, undefined),
    () => (calls++ === 0 ? 0 : 119_600),
    4,
  );
  expect(err.at(-1)).toBe("2 passed, 0 failed, 1 skipped, 2 min 0 s");
});

test("a series: each result prints as its video finishes, with its time; a draft prints at once", async () => {
  await using run = await videoRun(await nodeEngine());
  // SERIES order: start-here (slow), next-steps (fast), wip (draft).
  const slow = gate(false);
  const fast = gate(false);
  const { ok, out, err } = await gatedCheck(
    SERIES,
    [slow, fast],
    async ({ waitForErr, setNow, open, out: liveOut, err: liveErr }) => {
      // The draft resolves while both videos are still gated: its lines print now, not in a late burst.
      await waitForErr("skipped 3/3 wip");
      expect(liveOut).toEqual([WIP_SKIPPED]);
      expect(liveErr.filter((line) => line.startsWith("checked "))).toEqual([]);
      setNow(2000);
      open(1);
      await waitForErr("checked 2/3 next-steps");
      // The fast video's result is out; the slow one's is not hidden behind anything or ahead of it.
      expect(jsonResults(liveOut).map((r) => r.name)).toEqual(["next-steps"]);
      setNow(5000);
      open(0);
    },
  );
  expect(ok).toBe(true);
  expect(out[0]).toBe(WIP_SKIPPED);
  expect(jsonResults(out).map((r) => r.name)).toEqual(["next-steps", "start-here"]);
  expect(err.filter((line) => line.startsWith("checking "))).toEqual([
    "checking 1/3 start-here",
    "checking 2/3 next-steps",
    "checking 3/3 wip",
  ]);
  expect(err.filter((line) => line.startsWith("checked ") || line.startsWith("skipped "))).toEqual([
    "skipped 3/3 wip, 0.0 s",
    "checked 2/3 next-steps, 2.0 s",
    "checked 1/3 start-here, 5.0 s",
  ]);
  expect(err.at(-1)).toBe("2 passed, 0 failed, 1 skipped, 5.0 s");
});

test("a series: a fast failure prints before a slow pass; the result stays false", async () => {
  await using run = await videoRun(await nodeEngine());
  const slow = gate(false);
  const fast = gate(true);
  const { ok, out, err } = await gatedCheck(
    SERIES,
    [slow, fast],
    async ({ waitForErr, setNow, open, out: liveOut }) => {
      await waitForErr("skipped 3/3 wip");
      setNow(2000);
      open(1);
      await waitForErr("checked 2/3 next-steps");
      // The failed video printed; the slow passing one has printed nothing yet.
      expect(liveOut.join("\n")).not.toContain("start-here");
      setNow(5000);
      open(0);
    },
  );
  expect(ok).toBe(false);
  expect(out[0]).toBe(WIP_SKIPPED);
  // The slow video's result is the last block, after the failed video's block.
  expect(out.at(-1)).toContain('"name": "start-here"');
  expect(out.slice(1, -1).join("\n")).toMatch(/next-steps|the cue failed/);
  expect(err.filter((line) => line.startsWith("checked ") || line.startsWith("skipped "))).toEqual([
    "skipped 3/3 wip, 0.0 s",
    "checked 2/3 next-steps, 2.0 s",
    "checked 1/3 start-here, 5.0 s",
  ]);
  expect(err.at(-1)).toBe("1 passed, 1 failed, 1 skipped, 5.0 s");
});

test("an entry module that exports something else is not-entry, naming the file and its aula.json", async () => {
  await using run = await videoRun(await nodeEngine());
  await using repositoryFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-other-"));
  const repository = repositoryFolder.path;
  await fs.writeFile(
    path.join(repository, "aula.json"),
    '{"entry": "./video.ts", "theme": "./theme.ts", "language": "en"}',
  );
  await fs.writeFile(path.join(repository, "theme.ts"), "export default {};\n");
  await fs.writeFile(path.join(repository, "video.ts"), "export default 1;\n");
  await expect(
    withCaps(
      (capabilities) => checkRepository(capabilities, ROOT, repository, [], false, false, undefined),
      () => 0,
      4,
    ),
  ).rejects.toThrow(
    `the default export of ${path.relative(ROOT, path.join(repository, "video.ts"))} is not an AulaVideo, an AulaSeries or an AulaLibrary, as ${path.relative(ROOT, path.join(repository, "aula.json"))} declares it as entry`,
  );
});

test("with --json, a chapter that imports a file outside its folder is one JSON object with the bundle-error of that chapter", async () => {
  await using run = await videoRun(await nodeEngine());
  await using tempFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-outside-"));
  const repository = path.join(tempFolder.path, "repository");
  await fs.mkdir(path.join(repository, "node_modules/@beff"), { recursive: true });
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(repository, "node_modules/@beff/aula"));
  await fs.writeFile(path.join(tempFolder.path, "outside.ts"), "export const word = 'a square.';\n");
  await fs.writeFile(
    path.join(repository, "aula.json"),
    '{"entry": "./index.ts", "theme": "./theme.ts", "language": "en"}',
  );
  await fs.writeFile(path.join(repository, "theme.ts"), "export default {};\n");
  await fs.writeFile(path.join(repository, "thumbnail.ts"), THUMBNAIL_MODULE);
  await fs.writeFile(
    path.join(repository, "chapter.ts"),
    [
      'import { AulaChapter, paragraph, say } from "@beff/aula";',
      'import { word } from "../outside.ts";',
      "",
      "export default AulaChapter({",
      '  id: "one",',
      "  heading: say`One`,",
      "  metaphor: word,",
      '  camera: "push-in",',
      "  timeline: () => [paragraph({}, {}), say`A square appears.`],",
      "});",
      "",
    ].join("\n"),
  );
  await fs.writeFile(
    path.join(repository, "index.ts"),
    [
      'import { AulaVideo, say } from "@beff/aula";',
      "",
      'export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "outside", music: false, title: say`Outside`, chapters: [() => import("./chapter.ts")] });',
      "",
    ].join("\n"),
  );
  const { ok: code, out } = await withCaps(
    (capabilities) => checkJson(capabilities, repository),
    () => 0,
    4,
  );
  expect(code).toBe(1);
  expect(out).toHaveLength(1);
  const parsed: unknown = JSON.parse(out[0] ?? "");
  expect(parsed).toMatchObject({
    name: "outside",
    errors: 1,
    warnings: 0,
    openMoves: 0,
    findings: [
      {
        severity: "error",
        code: "bundle-error",
        message: 'video outside, chapter 1: "../outside.ts" is outside the folder you opened',
        location: { file: "chapter.ts", line: 2 },
      },
    ],
    notes: [],
  });
});

test("with --json, a video module that throws an AulaError while it runs is one JSON object with that error", async () => {
  await using run = await videoRun(await nodeEngine());
  await using tempFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-throws-"));
  const repository = path.join(tempFolder.path, "repository");
  await fs.mkdir(path.join(repository, "node_modules/@beff"), { recursive: true });
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(repository, "node_modules/@beff/aula"));
  await fs.writeFile(
    path.join(repository, "aula.json"),
    '{"entry": "./index.ts", "theme": "./theme.ts", "language": "en"}',
  );
  await fs.writeFile(path.join(repository, "theme.ts"), "export default {};\n");
  await fs.writeFile(path.join(repository, "thumbnail.ts"), THUMBNAIL_MODULE);
  await fs.writeFile(
    path.join(repository, "index.ts"),
    [
      'import { AulaChapter, AulaVideo, paragraph, say } from "@beff/aula";',
      "",
      "const chapter = AulaChapter({",
      '  id: "one",',
      "  heading: say`One`,",
      '  metaphor: "a square",',
      '  camera: "push-in",',
      "  timeline: () => [paragraph({}, {}), say`A square appears.`],",
      "});",
      "",
      'export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "throws", music: false, title: say`A ${"bad"} title`, chapters: [chapter] });',
      "",
    ].join("\n"),
  );
  const { ok: code, out } = await withCaps(
    (capabilities) => checkJson(capabilities, repository),
    () => 0,
    4,
  );
  expect(code).toBe(1);
  expect(out).toHaveLength(1);
  const parsed: unknown = JSON.parse(out[0] ?? "");
  expect(parsed).toMatchObject({
    name: "repository",
    errors: 1,
    warnings: 0,
    openMoves: 0,
    findings: [
      {
        severity: "error",
        code: "api-error",
        message: "say: write the text as it is; a ${…} can only be pronounce(written, reading)",
        hint: "the text in the source is the text that is spoken",
      },
    ],
    notes: [],
  });
});

test("with --json, a wrong argument is one JSON object with the wrong-argument finding", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok: code, out } = await withCaps(
    (capabilities) =>
      runJson(capabilities, ROOT, "check-video", async () =>
        (await checkRepository(capabilities, ROOT, PLAYLIST, [], true, false, "nope")) ? 0 : 1,
      ),
    () => 0,
    4,
  );
  expect(code).toBe(1);
  expect(out).toHaveLength(1);
  const parsed: unknown = JSON.parse(out[0] ?? "");
  expect(parsed).toMatchObject({
    name: "check-video",
    errors: 1,
    findings: [{ severity: "error", code: "wrong-argument", hint: "the ids of the videos: intro, outro" }],
  });
});

test("a check of the whole repository reports each part that does not load at its place, and checks the rest", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok, out } = await withCaps(
    (capabilities) => checkRepository(capabilities, ROOT, ISOLATED, [], false, false, undefined),
    () => 0,
    4,
  );
  expect(ok).toBe(false);
  const text = out.join("\n");
  expect(text).toContain("error[thrown]: video alpha, chapter 2: this chapter is half-written");
  expect(text).toContain("--> packages/aula-cli/test/fixtures/isolated/alpha/unimported.ts:5:9");
  expect(text).toContain("warning[fixture-good-ran]: the good chapter ran");
  expect(text).toContain("error[thrown]: video beta, chapter 1: beta/chapter.ts loaded");
  expect(text).toContain("error[thrown]: video beta, thumbnail: beta/thumbnail.ts loaded");
  expect(out).toContain("alpha: 1 errors, 1 warnings, 0 open moves");
  expect(out).toContain("beta: 2 errors, 0 warnings, 0 open moves");
});

test("--video <id> loads no part of another video, and <chapter> loads no other chapter", async () => {
  await using run = await videoRun(await nodeEngine());
  for (const [only, count] of [
    [[], "alpha: 1 errors, 1 warnings, 0 open moves"],
    [["1"], "alpha: 0 errors, 1 warnings, 0 open moves"],
    [["0"], "alpha: 0 errors, 0 warnings, 0 open moves"],
  ] as const) {
    const { ok, out } = await withCaps(
      (capabilities) => checkRepository(capabilities, ROOT, ISOLATED, only, false, false, "alpha"),
      () => 0,
      4,
    );
    expect(ok).toBe(only.length > 0);
    expect(out.join("\n")).not.toContain("beta");
    expect(out.at(-1)).toBe(count);
  }
});

test("the videos of aula web load when a chapter of one of them does not load: the error is that video's", async () => {
  await using run = await videoRun(await nodeEngine());
  const { ok: res } = await withCaps(
    (capabilities) => resolveRepositoryProjects(capabilities, ISOLATED, false),
    () => 0,
    4,
  );
  expect(res._tag).toBe("Right");
  if (res._tag !== "Right") throw new Error("the repository did not resolve");
  const resolved = res.right;
  expect(resolved.projects.map((p) => p.id)).toEqual(["alpha", "beta"]);
  const texts = resolved.projects.map((p) => p.texts());
  expect(texts.map((t) => (t._tag === "Left" ? t.left.map((d) => d.message) : []))).toEqual([
    ["video alpha, chapter 2: this chapter is half-written"],
    ["video beta, chapter 1: beta/chapter.ts loaded"],
  ]);
});

/** A series repository in a temporary folder whose videos `alpha` and `beta` each have one chapter
 * module, and the chapter of `beta` does not parse. The caller disposes the folder (`await using`). */
async function syntaxErrorRepository() {
  const folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-syntax-"));
  const repository = folder.path;
  await fs.mkdir(path.join(repository, "node_modules/@beff"), { recursive: true });
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(repository, "node_modules/@beff/aula"));
  const files: Record<string, string> = {
    "aula.json": '{"entry": "./index.ts", "theme": "./theme.ts", "language": "en"}',
    "theme.ts": "export default {};\n",
    "index.ts": [
      'import { AulaSeries } from "@beff/aula";',
      'import alpha from "./alpha/index.ts";',
      'import beta from "./beta/index.ts";',
      'export default AulaSeries({ id: "parts", title: "Parts", videos: [alpha, beta] });',
      "",
    ].join("\n"),
    "alpha/chapter.ts": [
      'import { AulaChapter, paragraph, say } from "@beff/aula";',
      'export default AulaChapter({ id: "one", heading: say`One`, metaphor: "none", camera: "off", timeline: () => [paragraph({}, {}), say`One.`] });',
      "",
    ].join("\n"),
    "beta/chapter.ts": "const x = ;\n",
  };
  for (const id of ["alpha", "beta"]) {
    files[`${id}/thumbnail.ts`] = THUMBNAIL_MODULE;
    files[`${id}/index.ts`] = [
      'import { AulaVideo, say } from "@beff/aula";',
      `export default AulaVideo({ thumbnail: () => import("./thumbnail.ts"), id: "${id}", music: false, title: say\`Title\`, chapters: [() => import("./chapter.ts")] });`,
      "",
    ].join("\n");
  }
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(repository, file)), { recursive: true });
    await fs.writeFile(path.join(repository, file), text);
  }
  return folder;
}

test("a chapter module that does not parse is an error of that chapter: the other videos check", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await syntaxErrorRepository();
  // The error of the chapter is Node's (vite's, under vitest): only its place is the same.
  const beta = ["error: video beta, chapter 1", "beta: 1 errors, 0 warnings, 0 open moves"];
  for (const [only, id, ok, lines] of [
    [[], undefined, false, ["alpha: 0 errors, 0 warnings, 0 open moves", ...beta]],
    [[], "alpha", true, ["alpha: 0 errors, 0 warnings, 0 open moves"]],
    [["1"], "beta", false, beta],
  ] as const) {
    const { ok: passed, out } = await withCaps(
      (capabilities) => checkRepository(capabilities, ROOT, folder.path, only, false, false, id),
      () => 0,
      4,
    );
    expect(passed).toBe(ok);
    const summary = out.flatMap((line) => {
      const place = /^error\[[a-z-]+\]: (video \w+, chapter \d+)/.exec(line)?.[1];
      if (place != null) return [`error: ${place}`];
      return line.endsWith("open moves") ? [line] : [];
    });
    expect(summary.toSorted()).toEqual([...lines].toSorted());
  }
});

test("the videos of aula web load when a chapter module of one of them does not parse: the error is that chapter's", async () => {
  await using run = await videoRun(await nodeEngine());
  await using folder = await syntaxErrorRepository();
  const { ok: res } = await withCaps(
    (capabilities) => resolveRepositoryProjects(capabilities, folder.path, false),
    () => 0,
    4,
  );
  expect(res._tag).toBe("Right");
  if (res._tag !== "Right") throw new Error("the repository did not resolve");
  const resolved = res.right;
  expect(resolved.projects.map((p) => p.id)).toEqual(["alpha", "beta"]);
  const texts = resolved.projects.map((p) => p.texts());
  expect(texts[0]?._tag).toBe("Right");
  expect(texts[1]).toMatchObject({
    _tag: "Left",
    left: [
      {
        code: "bundle-error",
        message: 'video beta, chapter 1: Unexpected ";"',
        location: { file: "beta/chapter.ts", line: 1, col: 11 },
      },
    ],
  });
});
