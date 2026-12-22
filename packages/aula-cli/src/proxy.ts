#!/usr/bin/env node
// The `aula` command of the npm package. aula is a native program: this file finds `aula-<version>` on
// PATH, where the version is that of the package, and becomes it, with the same arguments. It
// downloads nothing. A program that is not there, or that is not the build of the package's commit,
// stops it with the text that says where the program is.
//
// scripts/bundle.ts writes it to dist/proxy.js. It imports only Node.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** What this file reads of the package.json that `bundle.ts` writes. */
interface Published {
  readonly version: string;
  readonly aulaProgram: { readonly commit: string };
}

const published: Published = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const { version, aulaProgram } = published;
const program = `aula-${version}`;

if (process.platform !== "linux" || process.arch !== "x64") {
  console.error("aula has no program for this computer yet: it runs on Linux x64, and on Windows in WSL.");
  process.exit(1);
}

/** Stops with the text that says how to get the program. */
function missing(): never {
  console.error(`aula is a native program. Download it from
https://github.com/lucasavila00/aula/releases/tag/v${version}
check its SHA-256, put it on PATH as \`${program}\`, then run your command again.
The file is ${program}-linux-x64.tar.gz. Its SHA-256 is in SHA256SUMS.`);
  process.exit(1);
}

if (process.execve == null) {
  console.error("aula needs Node 26 or later");
  process.exit(1);
}
// A program that is not on PATH, or that this system cannot run, gives no output.
const found = spawnSync(program, ["--commit"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
if (found.status !== 0) missing();
const commit = found.stdout.trim();
if (commit !== aulaProgram.commit) {
  console.error(`The ${program} on PATH is the build of commit ${commit}, not of ${aulaProgram.commit}.`);
  missing();
}
// The program takes the place of this process: its stdio, its signals and its exit code are those of the
// command. `env` finds it on PATH, as `spawnSync` did.
process.execve("/usr/bin/env", ["env", program, ...process.argv.slice(2)]);
