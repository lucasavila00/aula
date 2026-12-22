// `pnpm test`: the Rust tests, the tests of the build host and the aula program, those of the build runner and
// of the speech server, then Vitest, with one summary. Vitest runs its three projects in one run: "node", "dom" and "narration" (vitest.config.ts). The
// tests get the model and music files as a
// user's install does: the product's download puts a missing file in the asset cache (#1530).
// Agents run this same command. Every suite runs, also after a failure.
// `pnpm test <suite> [args]` runs one suite (rust, build-host, cloud-build, phonon-native-en or vitest), with the args added to its command:
// CI runs each suite in its own job. `pnpm test vitest --project narration` runs only the
// narration tests.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { cargoEnv } from "../aula-engine/scripts/cargo-env.ts";
import { TARGET_ARGS } from "./program-target.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
// The suite `rust` runs every crate's parallel suite and aula-bench's serial
// alloc-peak target (`tests/alloc_peak.rs`, harness = false; #616). Do not move peak
// asserts into unit tests.
const all: {
  id: string;
  name: string;
  /** The script of the root package.json that makes what the suite needs. */
  before?: string | null | undefined;
  command: string;
  args: string[];
  cwd: string;
}[] = [
  // The build host and the aula program have their own suite: they link V8. So does the build runner, whose
  // tests start `target/aula`.
  {
    id: "rust",
    name: "Rust",
    command: "cargo",
    args: [
      "test",
      "--workspace",
      ...["aula-build", "aula-cli", "aula-cloud-build", "aula-cloud-server", "phonon-native-en"].flatMap((crate) => [
        "--exclude",
        crate,
      ]),
      "--locked",
    ],
    cwd: root,
  },
  {
    id: "build-host",
    name: "Build host",
    // The program has the files of `build:bare` in it.
    before: "build:bare",
    command: "cargo",
    args: ["test", "-p", "aula-build", "-p", "aula-cli", "--locked", ...TARGET_ARGS],
    cwd: root,
  },
  // The speech server has its own flags of the compiler.
  {
    id: "phonon-native-en",
    name: "Speech server",
    command: "cargo",
    args: [
      "test",
      "-p",
      "phonon-native-en",
      "--locked",
      "--config",
      "crates/phonon-native-en/x86-64-v3.toml",
      ...TARGET_ARGS,
    ],
    cwd: root,
  },
  {
    id: "cloud-build",
    name: "Build runner and cloud server",
    command: "cargo",
    args: ["test", "-p", "aula-cloud-build", "-p", "aula-cloud-server", "--locked"],
    cwd: root,
  },
  {
    id: "vitest",
    name: "Vitest",
    command: "pnpm",
    args: ["exec", "vitest", "run"],
    cwd: root,
  },
];

const [only, ...extra] = process.argv.slice(2);
const suites =
  only == null
    ? all
    : all.filter((suite) => suite.id === only).map((suite) => ({ ...suite, args: [...suite.args, ...extra] }));
if (suites.length === 0) {
  throw new Error(`pnpm test: no suite "${String(only)}"; the suites are ${all.map((s) => s.id).join(", ")}`);
}

const results: string[] = [];
let failed = false;
for (const suite of suites) {
  console.log(`\n== ${suite.name}: ${suite.command} ${suite.args.join(" ")}`);
  const start = performance.now();
  const env = suite.command === "cargo" ? { ...process.env, ...cargoEnv(root, process.env) } : process.env;
  const options = { cwd: suite.cwd, stdio: "inherit", env } as const;
  const before = suite.before == null ? null : spawnSync("pnpm", [suite.before], options);
  const run = before == null || before.status === 0 ? spawnSync(suite.command, suite.args, options) : before;
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  const ok = run.status === 0;
  failed ||= !ok;
  const why = run.error == null ? `exit ${String(run.status ?? run.signal)}` : run.error.message;
  results.push(`${ok ? "pass" : "FAIL"}  ${suite.name} (${seconds}s)${ok ? "" : `: ${why}`}`);
}
console.log(`\n== Summary\n${results.join("\n")}`);
process.exitCode = failed ? 1 : 0;
