// `pnpm test`: the release files that the tests read (fetch-assets.ts: it downloads only the
// missing ones), the Rust tests, Vitest, then the narration tests (reproducibility, the same word
// times of aula-voice in the CLI and in the browser, and the clock of each cue is the clock of
// its speech, and the rate of the estimate), with one summary. The tests never download.
// Agents and CI run this same command. Every suite runs, also after a failure.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const NARRATION = [
  "packages/aula-cli-src/src/reproducibility.test.ts",
  "packages/dev-scripts/same-times.test.ts",
  "packages/dev-scripts/clock-is-speech.test.ts",
  "packages/dev-scripts/estimate-rate.test.ts",
  "packages/dev-scripts/music-level.test.ts",
  "packages/dev-scripts/true-peak.test.ts",
];
// `cargo test --workspace` runs every crate's parallel suite and aula-bench's serial
// alloc-peak target (`tests/alloc_peak.rs`, harness = false; #616). Do not move peak
// asserts into unit tests.
const suites: { name: string; command: string; args: string[]; cwd: string }[] = [
  { name: "Release files", command: "node", args: ["packages/dev-scripts/fetch-assets.ts"], cwd: root },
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
  },
];

const results: string[] = [];
let failed = false;
for (const suite of suites) {
  console.log(`\n== ${suite.name}: ${suite.command} ${suite.args.join(" ")}`);
  const start = performance.now();
  const run = spawnSync(suite.command, suite.args, { cwd: suite.cwd, stdio: "inherit" });
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  const ok = run.status === 0;
  failed ||= !ok;
  const why = run.error === undefined ? `exit ${String(run.status ?? run.signal)}` : run.error.message;
  results.push(`${ok ? "pass" : "FAIL"}  ${suite.name} (${seconds}s)${ok ? "" : `: ${why}`}`);
}
console.log(`\n== Summary\n${results.join("\n")}`);
process.exitCode = failed ? 1 : 0;
