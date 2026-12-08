// `pnpm golden:update`: makes the golden frames again (#925), after a change that changes a
// frame on purpose. Look at the diff images of the failed CI run first.
//
// 1. The export's frames (packages/aula-cli-src/src/fixtures/golden-frames/): Vitest draws them
//    again here. The export gives the same pixels on every machine.
// 2. The player's baselines (packages/web-tests/tests/golden.spec.ts-snapshots/): the browsers of
//    this machine can draw other pixels than the browsers of CI, so CI makes them. The script
//    starts .github/workflows/golden.yml on the current branch (push it first), waits for it, and
//    copies its baselines here.
//
// `pnpm golden:update --export` does only step 1. `pnpm golden:update --run <id>` copies the
// baselines of a golden.yml run that ended, and does not start one.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const SNAPSHOTS = "packages/web-tests/tests/golden.spec.ts-snapshots";

/** Runs `command` in the root, with its output on this terminal; throws when it fails. */
function run(command: string, args: string[], env: Record<string, string> = {}): void {
  const done = spawnSync(command, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")} failed`);
}

/** The output of `command`, trimmed; throws when it fails. */
function read(command: string, args: string[]): string {
  const done = spawnSync(command, args, { cwd: root, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${done.stderr}`);
  return done.stdout.trim();
}

/** Waits until the API knows the run `id`. `gh workflow run` prints the URL of a new run some
 * seconds before `gh run view` and `gh run watch` find it (#927). Throws after about a minute. */
function waitForRun(id: string): void {
  for (let attempt = 1; attempt <= 12; attempt++) {
    if (spawnSync("gh", ["run", "view", id, "--json", "status"], { cwd: root }).status === 0) return;
    spawnSync("sleep", ["5"]);
  }
  throw new Error(`GitHub does not know run ${id} after a minute: copy its baselines later with --run ${id}`);
}

const args = process.argv.slice(2);
const runAt = args.indexOf("--run");
const given = runAt === -1 ? undefined : args[runAt + 1];

if (given === undefined) {
  console.log("The export's golden frames:");
  run("pnpm", ["exec", "vitest", "run", "packages/aula-cli-src/src/golden-frames.test.ts"], { AULA_GOLDEN: "update" });
}

if (!args.includes("--export")) {
  let id = given;
  if (id === undefined) {
    const branch = read("git", ["branch", "--show-current"]);
    const remote = read("git", ["ls-remote", "origin", `refs/heads/${branch}`]).split(/\s/)[0];
    if (remote !== read("git", ["rev-parse", "HEAD"])) {
      throw new Error(`push ${branch} first: golden.yml makes the baselines of the commit on GitHub`);
    }
    // `gh workflow run` prints the URL of the run that it starts.
    const url = read("gh", ["workflow", "run", "golden.yml", "--ref", branch]);
    id = /\/actions\/runs\/(\d+)/.exec(url)?.[1];
    if (id === undefined) throw new Error(`no run in the answer of gh workflow run: ${url}`);
    console.log(`The player's baselines: ${url}`);
    waitForRun(id);
    run("gh", ["run", "watch", id, "--exit-status", "--interval", "60"]);
  }
  // gh does not write over a file: it downloads to a new folder.
  const folder = mkdtempSync(path.join(tmpdir(), "aula-golden-"));
  run("gh", ["run", "download", id, "--name", "golden-frames-player", "--dir", folder]);
  for (const file of readdirSync(folder)) cpSync(path.join(folder, file), path.join(root, SNAPSHOTS, file));
  rmSync(folder, { recursive: true });
}
console.log("Done: look at the changed files with `git status`, and commit them.");
