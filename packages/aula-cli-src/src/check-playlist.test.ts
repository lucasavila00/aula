// `aula check` on a root folder: one path for a singleton project list and a multi-project list.
// Drafts are skipped with the shared message unless `--include-drafts`; only-drafts exits 0 (#660).
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { NO_PROJECT_MESSAGE } from "@beff/aula-bundle";
import { draftSkipMessage } from "@beff/aula-project";
import type {
  ClockCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
} from "./capabilities.ts";
import { checkRoot } from "./commands.ts";
import { createLocks } from "./locks.ts";
import { checkOptions, optionsOf, parse } from "./run.ts";
import { resolveRootProjects } from "./workspace-load.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PLAYLIST = path.join(ROOT, "examples/playlist");
const DRAFT = path.join(PLAYLIST, "03-wip");
const FAILING = path.join(ROOT, "packages/aula-cli-src/src/fixtures/check-playlist");

type Caps = Capabilities<FsCapability | LogCapability | LocksCapability | NarratorCapability>;

async function withCaps<T>(run: (capabilities: Caps, out: string[]) => Promise<T>): Promise<{ ok: T; out: string[] }> {
  const out: string[] = [];
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-check-playlist-"));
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
        narrator: {
          speak: () => Promise.reject(new Error("check does not speak")),
          time: (words) => Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, words: null }),
        },
      }),
    );
    return { ok: await run(capabilities, out), out };
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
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

test("check options: cwd by default, folder override, chapters, --json, --include-drafts", () => {
  expect(checkArgs([])).toEqual({ root: "/work", only: [], json: false, includeDrafts: false });
  expect(checkArgs(["examples", "--json", "--include-drafts"])).toEqual({
    root: "/work/examples",
    only: [],
    json: true,
    includeDrafts: true,
  });
  expect(checkArgs(["examples/first-video", "01-double-the-side"])).toEqual({
    root: "/work/examples/first-video",
    only: ["01-double-the-side"],
    json: false,
    includeDrafts: false,
  });
});

test("multi list: skips drafts with the shared message and checks the rest", async () => {
  const { ok, out } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, PLAYLIST, [], true));
  expect(ok).toBe(true);
  expect(out).toContain(draftSkipMessage("03-wip"));
  expect(jsonResults(out).map((r) => r.name)).toEqual(["start-here", "next-steps"]);
});

test("singleton list: skips a draft project folder with the shared message and exits 0", async () => {
  const { ok, out } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, DRAFT, [], true));
  expect(ok).toBe(true);
  expect(out).toEqual([draftSkipMessage("03-wip")]);
});

test("singleton list: --include-drafts checks a draft project folder", async () => {
  const { ok, out } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, DRAFT, [], true, true));
  expect(ok).toBe(true);
  expect(out.some((line) => line.includes("skipping"))).toBe(false);
  expect(jsonResults(out)).toEqual([expect.objectContaining({ name: "wip", errors: 0 })]);
});

test("multi list: --include-drafts keeps draft projects in the list", async () => {
  const { ok: resolved } = await withCaps((capabilities) => resolveRootProjects(capabilities, PLAYLIST, true));
  expect(resolved.projects.map((p) => p.name)).toEqual(["start-here", "next-steps", "wip"]);
});

test("multi list: false when any project fails, drafts still skipped", async () => {
  const { ok, out } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, FAILING, [], true));
  expect(ok).toBe(false);
  expect(out).toContain(draftSkipMessage("03-wip"));
  const results = jsonResults(out);
  expect(results.map((r) => r.name)).toEqual(["ok", "bad"]);
  expect(results[0]?.errors).toBe(0);
  expect(results[1]?.errors).toBeGreaterThan(0);
});

test("a folder with no project uses the shared no-project message", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "aula-check-empty-"));
  try {
    await fs.writeFile(path.join(root, "notes.md"), "# Notes\n");
    await expect(withCaps((capabilities) => resolveRootProjects(capabilities, root, false))).rejects.toThrow(
      NO_PROJECT_MESSAGE,
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
