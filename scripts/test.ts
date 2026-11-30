// `pnpm test`: the Rust tests, the narration's Python tests, then Vitest, with one summary.
// Agents and CI run this same command. Every suite runs, also after a failure.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createLocks } from "../packages/lonim-cli/src/locks.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
// The narration test runs Kokoro: a heavy job, so it holds the host's heavy lock.
const locks = createLocks(
  {
    clock: { now: () => performance.now(), timeout: (seconds: number) => AbortSignal.timeout(seconds * 1000) },
    fs,
    log: { out: console.log, write: console.log, err: console.error },
  },
  { heavy: path.join(os.homedir(), ".cache/lonim/heavy.lock"), projects: path.join(root, ".cache/lonim") },
);
const suites: { name: string; command: string; args: string[]; cwd: string; heavy?: boolean }[] = [
  { name: "Rust", command: "cargo", args: ["test", "--workspace", "--locked"], cwd: root },
  {
    name: "Python (narration)",
    command: "uv",
    args: ["run", "--locked", "python", "-m", "unittest", "discover", "-s", "tests"],
    cwd: `${root}packages/lonim-cli/narration`,
    heavy: true,
  },
  { name: "Vitest", command: "pnpm", args: ["exec", "vitest", "run"], cwd: root },
];

const results: string[] = [];
let failed = false;
for (const suite of suites) {
  console.log(`\n== ${suite.name}: ${suite.command} ${suite.args.join(" ")}`);
  const start = performance.now();
  const release = suite.heavy === true ? await locks.heavy({}) : null;
  const run = spawnSync(suite.command, suite.args, { cwd: suite.cwd, stdio: "inherit" });
  await release?.();
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  const ok = run.status === 0;
  failed ||= !ok;
  const why = run.error === undefined ? `exit ${String(run.status ?? run.signal)}` : run.error.message;
  results.push(`${ok ? "pass" : "FAIL"}  ${suite.name} (${seconds}s)${ok ? "" : `: ${why}`}`);
}
console.log(`\n== Summary\n${results.join("\n")}`);
process.exitCode = failed ? 1 : 0;
