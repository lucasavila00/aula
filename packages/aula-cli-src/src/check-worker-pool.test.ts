// Playlist check worker pool: two projects on one long-lived worker match two fresh processes.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type { EnvCapability, FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { CheckPool } from "./check-pool.ts";
import { run as runProcess } from "./process.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI = fileURLToPath(new URL(import.meta.url.endsWith(".ts") ? "cli.ts" : "cli.js", import.meta.url));
const FIRST = path.join(ROOT, "examples/playlist/01-start-here");
const SECOND = path.join(ROOT, "examples/playlist/02-next-steps");

async function withPoolCaps<T>(
  run: (capabilities: Capabilities<EnvCapability | FsCapability | LogCapability | SpawnCapability>, err: string[]) => Promise<T>,
): Promise<T> {
  const err: string[] = [];
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "aula-check-pool-"));
  try {
    const capabilities = Capabilities.create<EnvCapability | FsCapability | LogCapability | SpawnCapability>({
      env: { variables: {}, temp: work, parallelism: 1 },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: {
        out: () => undefined,
        write: () => undefined,
        err: (line) => void err.push(line),
      },
      spawn,
    });
    return await run(capabilities, err);
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

/** Stdout lines of a fresh one-shot `aula check` process. */
async function freshCheck(
  capabilities: Capabilities<LogCapability | SpawnCapability>,
  folder: string,
  json: boolean,
): Promise<string[]> {
  const args = [CLI, "check", folder];
  if (json) args.push("--json");
  const ran = await runProcess(capabilities, process.execPath, args, { cwd: ROOT });
  expect(ran.code).toBe(0);
  if (ran.stdout === "") return [];
  return ran.stdout.replace(/\n$/, "").split("\n");
}

test(
  "one worker: two projects match two fresh check processes (text and --json)",
  { timeout: 120_000 },
  async () => {
    await withPoolCaps(async (capabilities) => {
      for (const json of [false, true]) {
        const freshFirst = await freshCheck(capabilities, FIRST, json);
        const freshSecond = await freshCheck(capabilities, SECOND, json);

        const pool = new CheckPool(capabilities, process.execPath, 1);
        try {
          const first = await pool.check({
            cwd: ROOT,
            projectFolder: FIRST,
            json,
            includeDrafts: false,
            label: "01-start-here",
          });
          const second = await pool.check({
            cwd: ROOT,
            projectFolder: SECOND,
            json,
            includeDrafts: false,
            label: "02-next-steps",
          });
          expect(first.ok).toBe(true);
          expect(second.ok).toBe(true);
          // Compare the printed text: a worker may keep a pretty JSON block as one string.
          expect(first.lines.join("\n")).toEqual(freshFirst.join("\n"));
          expect(second.lines.join("\n")).toEqual(freshSecond.join("\n"));
        } finally {
          await pool.close();
        }
      }
    });
  },
);
