// `aula check` on a folder: its `index.ts` is one video or a series, in the order of `videos`.
// Drafts are skipped with the shared message unless `--include-drafts`; only-drafts exits 0 (#660).
// A series prints progress and a short summary on stderr (#677).
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { noIndexMessage } from "@beff/aula-bundle";
import { draftSkipMessage } from "@beff/aula-project";
import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  LogCapability,
  NarratorCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { checkRoot } from "./commands.ts";
import { checkOptions, optionsOf, parse } from "./run.ts";
import { resolveRootProjects } from "./workspace-load.ts";
import { oneNarrator } from "@beff/aula-narration";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SERIES = path.join(ROOT, "examples/series");
const DRAFT = path.join(SERIES, "03-wip");
const FAILING = path.join(ROOT, "packages/aula-cli-src/src/fixtures/check-series");

type Caps = Capabilities<
  ClockCapability | EnvCapability | FsCapability | LogCapability | NarratorCapability | SpawnCapability
>;

async function withCaps<T>(
  run: (capabilities: Caps, out: string[], err: string[]) => Promise<T>,
  now = () => 0,
  parallelism = 4,
): Promise<{ ok: T; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  await using workFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-series-"));
  const work = workFolder.path;
  const base = Capabilities.create<ClockCapability | EnvCapability | FsCapability | LogCapability | SpawnCapability>({
    clock: { now, timeout: () => new AbortController().signal },
    env: { variables: {}, temp: work, parallelism },
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void err.push(line),
    },
    // Unit tests omit `node`, so checkRoot stays in-process and does not call spawn.
    spawn: () => {
      throw new Error("check-series tests do not spawn");
    },
  });
  const capabilities = Capabilities.extend(
    base,
    Capabilities.create<NarratorCapability>({
      narrator: oneNarrator({
        speak: () => Promise.reject(new Error("check does not speak")),
        time: (words) => Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, words: null }),
        tryTime: async (_capabilities, words) => ({
          _tag: "Right" as const,
          right: { samples: words.join(" ").length * 6, sampleRate: 100, words: null },
        }),
      }),
    }),
  );
  return { ok: await run(capabilities, out, err), out, err };
}

function jsonResults(out: string[]): { name: string; errors: number }[] {
  return out
    .filter((line) => line.startsWith("{"))
    .map((line) => {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== "object" || parsed === null) throw new Error("check --json is not an object");
      const name = Reflect.get(parsed, "name");
      const errors = Reflect.get(parsed, "errors");
      if (typeof name !== "string" || typeof errors !== "number") {
        throw new Error("check --json is missing name or errors");
      }
      return { name, errors };
    });
}

const checkArgs = (argv: string[]) => checkOptions("/work", parse(argv, optionsOf("check")));

test("check options: required folder, chapters, --json, --include-drafts; . is the current folder", () => {
  expect(() => checkArgs([])).toThrow("missing <folder>: the folder of an index.ts (a video or a series)");
  expect(checkArgs(["."])).toEqual({ root: "/work", only: [], json: false, includeDrafts: false });
  expect(checkArgs(["examples", "--json", "--include-drafts"])).toEqual({
    root: "/work/examples",
    only: [],
    json: true,
    includeDrafts: true,
  });
  expect(checkArgs(["examples/first-video", "double-the-side"])).toEqual({
    root: "/work/examples/first-video",
    only: ["double-the-side"],
    json: false,
    includeDrafts: false,
  });
});

test("multi list: skips drafts with the shared message and checks the rest", async () => {
  const { ok, out, err } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, SERIES, [], true));
  expect(ok).toBe(true);
  expect(out).toContain(draftSkipMessage("wip"));
  expect(jsonResults(out).map((r) => r.name)).toEqual(["start-here", "next-steps"]);
  expect(err).toEqual([
    "checking 1/3 start-here",
    "checking 2/3 next-steps",
    "checking 3/3 wip",
    "2 passed, 0 failed, 1 skipped, 0.0 s",
  ]);
});

test("singleton list: skips a draft project folder with the shared message and exits 0", async () => {
  const { ok, out, err } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, DRAFT, [], true));
  expect(ok).toBe(true);
  expect(out).toEqual([draftSkipMessage("wip")]);
  expect(err).toEqual([]);
});

test("singleton list: --include-drafts checks a draft project folder", async () => {
  const { ok, out, err } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, DRAFT, [], true, true));
  expect(ok).toBe(true);
  expect(out.some((line) => line.includes("skipping"))).toBe(false);
  expect(jsonResults(out)).toEqual([expect.objectContaining({ name: "wip", errors: 0 })]);
  expect(err).toEqual([]);
});

test("multi list: --include-drafts keeps draft projects in the list", async () => {
  const { ok: resolved } = await withCaps((capabilities) => resolveRootProjects(capabilities, SERIES, true));
  expect(resolved.projects.map((p) => p.id)).toEqual(["start-here", "next-steps", "wip"]);
});

test("a series: the order of videos, not of the folder names; false when any video fails", async () => {
  const { ok, out, err } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, FAILING, [], true));
  expect(ok).toBe(false);
  expect(out).toContain(draftSkipMessage("wip"));
  const results = jsonResults(out);
  // 02-bad is listed before 01-ok, and 04-unlisted, which the series does not import, is not there.
  expect(results.map((r) => r.name)).toEqual(["bad", "ok"]);
  expect(results[0]?.errors).toBeGreaterThan(0);
  expect(results[1]?.errors).toBe(0);
  expect(err).toEqual([
    "checking 1/3 bad",
    "checking 2/3 ok",
    "checking 3/3 wip",
    "1 passed, 1 failed, 1 skipped, 0.0 s",
  ]);
});

test("multi list: progress and summary stay on stderr with --json", async () => {
  const { ok, out, err } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, SERIES, [], true));
  expect(ok).toBe(true);
  for (const line of out) {
    if (line.startsWith("{")) JSON.parse(line);
  }
  expect(err.every((line) => !line.startsWith("{"))).toBe(true);
  expect(err[0]).toMatch(/^checking 1\/3 /);
  expect(err.at(-1)).toMatch(/passed, .* failed, .* skipped,/);
});

test("multi list: summary uses the clock for total time", async () => {
  let calls = 0;
  const { err } = await withCaps(
    (capabilities) => checkRoot(capabilities, ROOT, SERIES, [], true),
    () => (calls++ === 0 ? 0 : 4500),
  );
  expect(err.at(-1)).toBe("2 passed, 0 failed, 1 skipped, 4.5 s");
});

test("multi list: a total of 119.6 seconds is 2 min 0 s, never 60 seconds", async () => {
  let calls = 0;
  const { err } = await withCaps(
    (capabilities) => checkRoot(capabilities, ROOT, SERIES, [], true),
    () => (calls++ === 0 ? 0 : 119_600),
  );
  expect(err.at(-1)).toBe("2 passed, 0 failed, 1 skipped, 2 min 0 s");
});

test("a folder with no index.ts is an error that names it", async () => {
  await using rootFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-empty-"));
  const root = rootFolder.path;
  await fs.mkdir(path.join(root, "video"));
  await fs.writeFile(path.join(root, "video", "index.ts"), "export default 1;\n");
  const message = noIndexMessage(path.relative(ROOT, root));
  await expect(withCaps((capabilities) => checkRoot(capabilities, ROOT, root, [], true))).rejects.toThrow(message);
  await expect(withCaps((capabilities) => resolveRootProjects(capabilities, root, false))).rejects.toThrow(
    noIndexMessage(root),
  );
});

test("an index.ts that exports something else is an error that names the file", async () => {
  await using rootFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-check-other-"));
  const root = rootFolder.path;
  await fs.writeFile(path.join(root, "index.ts"), "export default 1;\n");
  await expect(withCaps((capabilities) => checkRoot(capabilities, ROOT, root, [], true))).rejects.toThrow(
    `the default export of ${path.relative(ROOT, path.join(root, "index.ts"))} is not made by defineProject or defineSeries`,
  );
});
