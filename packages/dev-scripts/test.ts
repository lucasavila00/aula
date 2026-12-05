// `pnpm test`: the Rust tests, Vitest, then the narration tests (reproducibility, the same word
// times of aula-voice in the CLI and in the browser, and the clock of each cue is the clock of
// its speech), with one summary.
// Agents and CI run this same command. Every suite runs, also after a failure.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createLocks } from "../aula-cli-src/src/locks.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
// The narration tests run the models: a heavy job, so they hold the host's heavy lock.
const locks = createLocks(
  {
    clock: { now: () => performance.now(), timeout: (seconds: number) => AbortSignal.timeout(seconds * 1000) },
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: { out: console.log, write: console.log, err: console.error },
  },
  path.join(os.homedir(), ".cache/aula/heavy.lock"),
);
const NARRATION = [
  "packages/aula-cli-src/src/reproducibility.test.ts",
  "packages/dev-scripts/same-times.test.ts",
  "packages/dev-scripts/clock-is-speech.test.ts",
];
// `cargo test --workspace` runs every crate's parallel suite and aula-bench's serial
// alloc-peak target (`tests/alloc_peak.rs`, harness = false; #616). Do not move peak
// asserts into unit tests.
const suites: { name: string; command: string; args: string[]; cwd: string; heavy?: boolean }[] = [
  { name: "Rust", command: "cargo", args: ["test", "--workspace", "--locked"], cwd: root },
  {
    name: "Vitest",
    command: "pnpm",
    args: ["exec", "vitest", "run", ...NARRATION.flatMap((file) => ["--exclude", file])],
    cwd: root,
  },
  {
    name: "Vitest (narration)",
    command: "pnpm",
    args: ["exec", "vitest", "run", ...NARRATION],
    cwd: root,
    heavy: true,
  },
];

const results: string[] = [];
let failed = false;
for (const suite of suites) {
  console.log(`\n== ${suite.name}: ${suite.command} ${suite.args.join(" ")}`);
  const start = performance.now();
  const release = suite.heavy === true ? await locks.heavy() : null;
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
