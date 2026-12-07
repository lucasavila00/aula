// Playlist check worker pool: two projects on one long-lived worker match two fresh processes, and
// the pool ends with an error, or stops, with fake worker processes (#807).
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { EnvCapability, FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { createCheckPool } from "./check-pool.ts";
import { run as runProcess } from "./process.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI = fileURLToPath(new URL(import.meta.url.endsWith(".ts") ? "cli.ts" : "cli.js", import.meta.url));
const FIRST = path.join(ROOT, "examples/playlist/01-start-here");
const SECOND = path.join(ROOT, "examples/playlist/02-next-steps");

async function withPoolCaps<T>(
  run: (
    capabilities: Capabilities<EnvCapability | FsCapability | LogCapability | SpawnCapability>,
    err: string[],
  ) => Promise<T>,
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
  capabilities: Capabilities<SpawnCapability>,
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

test("one worker: two projects match two fresh check processes (text and --json)", { timeout: 120_000 }, async () => {
  await withPoolCaps(async (capabilities) => {
    for (const json of [false, true]) {
      const freshFirst = await freshCheck(capabilities, FIRST, json);
      const freshSecond = await freshCheck(capabilities, SECOND, json);

      const pool = createCheckPool(capabilities, process.execPath, 1);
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
});

/** A worker that sends `ready`, prints `got job` on stderr for each job, and does not answer. */
const HANG = `
process.stdout.write(JSON.stringify({ kind: "ready" }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  if (JSON.parse(line).kind === "shutdown") process.exit(0);
  process.stderr.write("got job\\n");
});`;

/** A worker that sends `ready` and ends with exit 3 at its first job. */
const CRASH = `
process.stdout.write(JSON.stringify({ kind: "ready" }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", () => process.exit(3));`;

/** A worker that fails before ready, as one whose warm-up cannot download the weights. */
const NO_START = `process.stderr.write("cannot download the weights: no network\\n"); process.exit(1);`;

/** A worker that answers each job with `ok` and an RSS of 2 GiB. */
const BIG = `
process.stdout.write(JSON.stringify({ kind: "ready" }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.kind === "shutdown") process.exit(0);
  const answer = { kind: "result", id: message.id, ok: true, lines: ["checked"], rss: 2 * 1024 ** 3 };
  process.stdout.write(JSON.stringify(answer) + "\\n");
});`;

const JOB = { cwd: "/", projectFolder: "/p", json: false, includeDrafts: false, label: "p" };

/** Capabilities whose spawn runs `scripts` in order (the last one again), and the started processes. */
function fakeWorkers(scripts: readonly string[]): {
  capabilities: Capabilities<LogCapability | SpawnCapability>;
  spawned: ChildProcess[];
  err: string[];
  heard: (line: string) => Promise<void>;
} {
  const spawned: ChildProcess[] = [];
  const err: string[] = [];
  const listeners: Array<{ line: string; resolve: () => void }> = [];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool calls spawn as (command, args, options)
  const run = ((_command: string, _args: readonly string[], options: { stdio: ["pipe", "pipe", "pipe"] }) => {
    const script = scripts[Math.min(spawned.length, scripts.length - 1)] ?? "";
    const child = spawn(process.execPath, ["-e", script], options);
    spawned.push(child);
    return child;
  }) as typeof spawn;
  const capabilities = Capabilities.create<LogCapability | SpawnCapability>({
    log: {
      out: () => undefined,
      write: () => undefined,
      err: (line) => {
        err.push(line);
        for (const listener of listeners.splice(0)) {
          if (listener.line === line) listener.resolve();
          else listeners.push(listener);
        }
      },
    },
    spawn: run,
  });
  const heard = (line: string): Promise<void> =>
    err.includes(line) ? Promise.resolve() : new Promise((resolve) => listeners.push({ line, resolve }));
  return { capabilities, spawned, err, heard };
}

const ended = (child: ChildProcess): boolean => child.exitCode !== null || child.signalCode !== null;

describe("the pool with worker processes", () => {
  test(
    "a worker that exits at once (/usr/bin/false): check fails fast, with few processes",
    { timeout: 5_000 },
    async () => {
      let count = 0;
      const spawned: ChildProcess[] = [];
      const capabilities = Capabilities.create<LogCapability | SpawnCapability>({
        log: { out: () => undefined, write: () => undefined, err: () => undefined },
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool calls spawn as (command, args, options)
        spawn: ((command: string, args: readonly string[], options: { stdio: ["pipe", "pipe", "pipe"] }) => {
          count += 1;
          const child = spawn(command, args, options);
          spawned.push(child);
          return child;
        }) as typeof spawn,
      });
      const pool = createCheckPool(capabilities, "/usr/bin/false", 2);
      await expect(pool.check(JOB)).rejects.toThrow("the check worker did not start (exit 1)");
      await expect(pool.check(JOB)).rejects.toThrow("the check worker did not start");
      await pool.close();
      expect(count).toBe(2);
      expect(spawned.every(ended)).toBe(true);
    },
  );

  test(
    "a worker that fails its warm-up: the error has its stderr, and no worker starts again",
    { timeout: 10_000 },
    async () => {
      const { capabilities, spawned } = fakeWorkers([NO_START]);
      const pool = createCheckPool(capabilities, process.execPath, 3);
      const checks = [pool.check(JOB), pool.check(JOB), pool.check(JOB), pool.check(JOB)];
      for (const check of checks) {
        await expect(check).rejects.toThrow(
          "the check worker did not start (exit 1)\ncannot download the weights: no network",
        );
      }
      await pool.close();
      expect(spawned).toHaveLength(3);
      expect(spawned.every(ended)).toBe(true);
    },
  );

  test("close during a job: the job fails, and no process is left or started", { timeout: 10_000 }, async () => {
    const { capabilities, spawned, heard } = fakeWorkers([HANG]);
    const pool = createCheckPool(capabilities, process.execPath, 1);
    const check = pool.check(JOB);
    await heard("got job");
    await pool.close();
    await expect(check).resolves.toEqual({
      ok: false,
      lines: ["error: the check stopped: the check worker pool stopped"],
    });
    expect(spawned).toHaveLength(1);
    expect(spawned.every(ended)).toBe(true);
    await expect(pool.check(JOB)).rejects.toThrow("check worker pool is closed");
  });

  test(
    "a crash during a job fails that job; the new worker that does not start fails the pool",
    { timeout: 10_000 },
    async () => {
      const { capabilities, spawned } = fakeWorkers([CRASH, NO_START]);
      const pool = createCheckPool(capabilities, process.execPath, 1);
      await expect(pool.check(JOB)).resolves.toEqual({
        ok: false,
        lines: ["error: the check worker stopped (exit 3)"],
      });
      await expect(pool.check(JOB)).rejects.toThrow("the check worker did not start (exit 1)");
      await pool.close();
      expect(spawned).toHaveLength(2);
      expect(spawned.every(ended)).toBe(true);
    },
  );

  test(
    "a worker with a high RSS after a job is replaced; idle workers stop at close",
    { timeout: 10_000 },
    async () => {
      const { capabilities, spawned } = fakeWorkers([BIG]);
      const pool = createCheckPool(capabilities, process.execPath, 1);
      await expect(pool.check(JOB)).resolves.toEqual({ ok: true, lines: ["checked"] });
      await expect(pool.check(JOB)).resolves.toEqual({ ok: true, lines: ["checked"] });
      await pool.close();
      expect(spawned).toHaveLength(3);
      expect(spawned.every(ended)).toBe(true);
    },
  );
});
