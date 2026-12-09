// `pnpm test`: the release files that the tests read (fetch-assets.ts: it downloads only the
// missing ones), the Rust tests, Vitest, then the narration tests (reproducibility, the series
// check on the pool, the same word times of aula-voice in the CLI and in the browser, and the clock of each cue is the clock of
// its speech, and the rate of the estimate), with one summary. The tests never download:
// fetch-assets.ts runs before any Vitest suite.
// Agents run this same command. Every suite runs, also after a failure.
// `pnpm test <suite> [args]` runs one suite (rust, vitest or narration), with the args added to
// its command: CI runs each suite in its own job.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { cargoEnv } from "../aula-core/scripts/cargo-env.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const NARRATION = [
  "packages/aula-cli-src/src/reproducibility.test.ts",
  "packages/aula-cli-src/src/check-pool.test.ts",
  "packages/dev-scripts/same-times.test.ts",
  "packages/dev-scripts/clock-is-speech.test.ts",
  "packages/dev-scripts/estimate-rate.test.ts",
  "packages/dev-scripts/music-level.test.ts",
  "packages/dev-scripts/true-peak.test.ts",
  "packages/dev-scripts/cue-pool.test.ts",
  "packages/dev-scripts/phonon.test.ts",
  "packages/dev-scripts/sound-margins.test.ts",
];
// `cargo test --workspace` runs every crate's parallel suite and aula-bench's serial
// alloc-peak target (`tests/alloc_peak.rs`, harness = false; #616). Do not move peak
// asserts into unit tests.
const all: { id: string; name: string; command: string; args: string[]; cwd: string }[] = [
  { id: "rust", name: "Rust", command: "cargo", args: ["test", "--workspace", "--locked"], cwd: root },
  {
    id: "vitest",
    name: "Vitest",
    command: "pnpm",
    args: ["exec", "vitest", "run", ...NARRATION.flatMap((file) => ["--exclude", file])],
    cwd: root,
  },
  {
    id: "narration",
    name: "Vitest (narration)",
    command: "pnpm",
    args: ["exec", "vitest", "run", ...NARRATION],
    cwd: root,
  },
];

const [only, ...extra] = process.argv.slice(2);
const suites =
  only === undefined
    ? all
    : all.filter((suite) => suite.id === only).map((suite) => ({ ...suite, args: [...suite.args, ...extra] }));
if (suites.length === 0) {
  throw new Error(`pnpm test: no suite "${String(only)}"; the suites are ${all.map((s) => s.id).join(", ")}`);
}

// The Vitest suites read release files: fetch-assets.ts puts them in the models folder first.
const files = {
  id: "files",
  name: "Release files",
  command: "node",
  args: ["packages/dev-scripts/fetch-assets.ts"],
  cwd: root,
};
const steps = suites.some((suite) => suite.id !== "rust") ? [files, ...suites] : suites;

const results: string[] = [];
let failed = false;
for (const suite of steps) {
  console.log(`\n== ${suite.name}: ${suite.command} ${suite.args.join(" ")}`);
  const start = performance.now();
  const env = suite.command === "cargo" ? { ...process.env, ...cargoEnv(root, process.env) } : process.env;
  const run = spawnSync(suite.command, suite.args, { cwd: suite.cwd, stdio: "inherit", env });
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  const ok = run.status === 0;
  failed ||= !ok;
  const why = run.error === undefined ? `exit ${String(run.status ?? run.signal)}` : run.error.message;
  results.push(`${ok ? "pass" : "FAIL"}  ${suite.name} (${seconds}s)${ok ? "" : `: ${why}`}`);
}
console.log(`\n== Summary\n${results.join("\n")}`);
process.exitCode = failed ? 1 : 0;
