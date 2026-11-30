// `pnpm test`: the Rust tests, the narration's Python tests, then Vitest, with one summary.
// Agents and CI run this same command. Every suite runs, also after a failure.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const suites: { name: string; command: string; args: string[]; cwd: string }[] = [
  { name: "Rust", command: "cargo", args: ["test", "--workspace", "--locked"], cwd: root },
  {
    name: "Python (narration)",
    command: "uv",
    args: ["run", "--locked", "python", "-m", "unittest", "discover", "-s", "tests"],
    cwd: `${root}packages/lonim-cli/narration`,
  },
  { name: "Vitest", command: "pnpm", args: ["exec", "vitest", "run"], cwd: root },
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
