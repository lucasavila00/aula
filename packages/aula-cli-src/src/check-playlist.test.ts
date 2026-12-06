// `aula check` on a playlist folder: skips `draft: true`, still checks an explicit draft folder,
// and exits nonzero when any project fails (#660).
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { NO_PROJECT_MESSAGE } from "@beff/aula-bundle";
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
import { checkProjectFolders } from "./workspace-load.ts";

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

test("check options: cwd by default, folder override, chapters after the folder, --json", () => {
  const check = (argv: string[]) => checkOptions("/work", parse(argv, optionsOf("check")));
  expect(check([])).toEqual({ root: "/work", only: [], json: false });
  expect(check(["examples", "--json"])).toEqual({ root: "/work/examples", only: [], json: true });
  expect(check(["examples/first-video", "01-double-the-side"])).toEqual({
    root: "/work/examples/first-video",
    only: ["01-double-the-side"],
    json: false,
  });
});

test("a playlist folder skips draft: true projects", async () => {
  const { ok: folders } = await withCaps((capabilities) => checkProjectFolders(capabilities, PLAYLIST));
  expect(folders.map((folder) => path.basename(folder))).toEqual(["01-start-here", "02-next-steps"]);
  const { ok, out } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, PLAYLIST, [], true));
  expect(ok).toBe(true);
  const names = out.flatMap((line) => {
    try {
      return [JSON.parse(line).name as string];
    } catch {
      return [];
    }
  });
  expect(names).toEqual(["start-here", "next-steps"]);
});

test("opening a draft project folder on its own still checks it", async () => {
  const { ok: folders } = await withCaps((capabilities) => checkProjectFolders(capabilities, DRAFT));
  expect(folders).toEqual([DRAFT]);
  const { ok, out } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, DRAFT, [], true));
  expect(ok).toBe(true);
  expect(JSON.parse(out[0] ?? "{}")).toMatchObject({ name: "wip", errors: 0 });
});

test("a playlist check is false when any project fails, and still prints every non-draft", async () => {
  const { ok, out } = await withCaps((capabilities) => checkRoot(capabilities, ROOT, FAILING, [], true));
  expect(ok).toBe(false);
  const results = out.map((line) => JSON.parse(line) as { name: string; errors: number });
  expect(results.map((r) => r.name)).toEqual(["ok", "bad"]);
  expect(results[0]?.errors).toBe(0);
  expect(results[1]?.errors).toBeGreaterThan(0);
});

test("a folder with no project uses the shared no-project message", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "aula-check-empty-"));
  try {
    await fs.writeFile(path.join(root, "notes.md"), "# Notes\n");
    await expect(withCaps((capabilities) => checkProjectFolders(capabilities, root))).rejects.toThrow(
      NO_PROJECT_MESSAGE,
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
