// `pnpm bench [<folder>]`: the time of the commands on the folder of one video (default:
// fixtures/bank-funding-and-solvency, the largest example), whose name is the `localId` of the video:
// - `aula check`;
// - `aula preview` of one chapter and of one line (`<chapter>:<line>`).
// It writes a Markdown table to stdout and to $GITHUB_STEP_SUMMARY, and the numbers to
// `.cache/bench/bench.json`. The workflow `.github/workflows/bench.yml` runs it by hand.
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PROGRAM } from "../aula-cli/scripts/program-file.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const out = path.join(root, ".cache/bench");

const project = process.argv[2] || "fixtures/bank-funding-and-solvency";
const folder = path.resolve(root, project);

/** Runs `aula <args>` on the video in its project, the parent folder: the seconds. */
async function aula(args: readonly string[]): Promise<number> {
  console.log(`\n== aula ${args.join(" ")}`);
  const start = performance.now();
  const child = spawn(PROGRAM, [...args, "--video", path.basename(folder)], {
    cwd: path.dirname(folder),
    stdio: "inherit",
  });
  await once(child, "close");
  if (child.exitCode !== 0) throw new Error(`aula ${args.join(" ")} failed (exit ${String(child.exitCode)})`);
  return (performance.now() - start) / 1000;
}

await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });

const check = await aula(["check"]);
const chapters = path.join(out, "preview-chapter");
const chapter = await aula(["preview", chapters, "1"]);
// A move is named by the line of the chapter file that names its still (`stills/L<line>.png`):
// this is the first still of the chapter.
const [name = ""] = await fs.readdir(chapters);
const line = (await fs.readdir(path.join(chapters, name, "stills")))
  .toSorted()
  .map((file) => /^L(\d+)\.png$/.exec(file)?.[1])
  .find((found) => found != null);
if (line == null) throw new Error(`chapter 1 of ${project} has no still`);
const target = `1:${String(Number(line))}`;
const move = await aula(["preview", path.join(out, "preview-line"), target]);

const seconds: Record<string, number> = {
  "aula check": check,
  "aula preview 1": chapter,
  [`aula preview ${target}`]: move,
};
const machine = {
  platform: process.platform,
  arch: process.arch,
  cpus: os.availableParallelism(),
  cpu: os.cpus()[0]?.model,
};
await fs.writeFile(path.join(out, "bench.json"), `${JSON.stringify({ project, machine, seconds }, null, 2)}\n`);

const table = [
  `## aula bench: ${project}`,
  "",
  `${machine.cpu ?? "?"}, ${String(machine.cpus)} CPUs`,
  "",
  "| Command | Time |",
  "| --- | --- |",
  ...Object.entries(seconds).map(([command, time]) => `| \`${command}\` | ${time.toFixed(1)} s |`),
  "",
].join("\n");
const summary = process.env["GITHUB_STEP_SUMMARY"];
if (summary != null) await fs.appendFile(summary, table);
console.log(`\n${table}`);
console.log(`Numbers: ${path.join(out, "bench.json")}`);
