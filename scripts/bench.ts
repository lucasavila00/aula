// `pnpm bench [<project>]`: one measurement of each, on one project (default: the largest example
// in projects/):
// - `aula check`;
// - a full `aula render`, with a warm narration cache (`aula narrate` runs first, outside the
//   timing), with a Node CPU profile of the CLI and of each render child;
// - the narration of one chapter on the CPU (onnxruntime-node), under the host's heavy lock.
// It writes a Markdown table to $GITHUB_STEP_SUMMARY (stdout when it is not set) and the numbers
// to `.cache/bench/bench.json`. The profiles go to `.cache/bench/profiles/`. The workflow
// `.github/workflows/bench.yml` runs it by hand and uploads `.cache/bench/`.
// The aula commands take the heavy lock themselves; this script takes it only for its own
// narration.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import { chapterRanges, narrateCues, type ScriptCue } from "../packages/aula-narration/src/index.ts";
import { userCache, workspaceCache } from "../packages/aula-cli/src/cache.ts";
import { createKokoro } from "../packages/aula-cli/src/kokoro.ts";
import { createLocks } from "../packages/aula-cli/src/locks.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const CLI = path.join(root, "packages/aula-cli/src/cli.ts");
const out = path.join(root, ".cache/bench");
const profiles = path.join(out, "profiles");
const log = { out: console.log, write: (text: string) => process.stdout.write(text), err: console.error };

/** The example project with the most chapter code: a folder that projects/index.ts imports. Its
 * folder name is its slug. */
async function largestProject(): Promise<string> {
  const index = await fs.readFile(path.join(root, "projects/index.ts"), "utf8");
  const sizes: [string, number][] = [];
  for (const [, name = ""] of index.matchAll(/from "\.\/([^/"]+)\/index\.ts"/g)) {
    const folder = path.join(root, "projects", name);
    const files = await fs.readdir(folder, { recursive: true });
    const stats = await Promise.all(files.filter((f) => f.endsWith(".ts")).map((f) => fs.stat(path.join(folder, f))));
    sizes.push([name, stats.reduce((sum, s) => sum + s.size, 0)]);
  }
  const [largest] = sizes.toSorted((a, b) => b[1] - a[1]);
  if (largest === undefined) throw new Error("projects/index.ts imports no project");
  return largest[0];
}

/** Runs `aula <args>` to the end and prints its output. Returns the seconds, the time of each
 * `== <phase>` line it printed, and its pid. */
async function aula(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ seconds: number; marks: [string, number][]; pid: number }> {
  log.out(`\n== aula ${args.join(" ")}`);
  const start = performance.now();
  const child = spawn(process.execPath, [CLI, ...args], { cwd: root, env, stdio: ["ignore", "pipe", "inherit"] });
  // The time before the first phase line: Node's start and the load of the modules.
  const marks: [string, number][] = [["start", 0]];
  for await (const line of readline.createInterface({ input: child.stdout })) {
    log.out(line);
    if (line.startsWith("== ")) marks.push([line.slice(3), (performance.now() - start) / 1000]);
  }
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
  if (code !== 0) throw new Error(`aula ${args.join(" ")} failed (exit ${String(code)})`);
  return { seconds: (performance.now() - start) / 1000, marks, pid: child.pid ?? 0 };
}

/** The wall time of each phase, from the times of its `== <phase>` line and of the next one. */
const phases = (marks: [string, number][], end: number): Record<string, number> =>
  Object.fromEntries(marks.map(([name, at], i) => [name, (marks[i + 1]?.[1] ?? end) - at]));

/** The parts of a `.cpuprofile` that this script reads. */
interface CpuProfile {
  nodes: { id: number; callFrame: { functionName: string; url: string } }[];
  samples: number[];
  timeDeltas: number[];
}

/** The CPU seconds of one profile: busy (not idle) and in WebAssembly code. */
function cpuOf(profile: CpuProfile): { busy: number; wasm: number } {
  const frames = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
  let busy = 0;
  let wasm = 0;
  profile.samples.forEach((id, i) => {
    const frame = frames.get(id);
    const us = profile.timeDeltas[i] ?? 0;
    if (frame === undefined || frame.functionName === "(idle)" || frame.functionName === "(program)") return;
    busy += us;
    if (frame.url.startsWith("wasm://")) wasm += us;
  });
  return { busy: busy / 1e6, wasm: wasm / 1e6 };
}

/** The CPU seconds of the render's profiles: the CLI process (the engine runs there) and the
 * render children (the renderer runs there; ffmpeg is a separate program and is not in them). */
async function profileSplit(pid: number): Promise<Record<string, { busy: number; wasm: number; processes: number }>> {
  const split = {
    cli: { busy: 0, wasm: 0, processes: 0 },
    "render children": { busy: 0, wasm: 0, processes: 0 },
  };
  for (const name of await fs.readdir(profiles)) {
    if (!name.endsWith(".cpuprofile")) continue;
    // Node names a profile CPU.<date>.<time>.<pid>.<thread>.<sequence>.cpuprofile.
    const role = name.split(".")[3] === String(pid) ? split.cli : split["render children"];
    const cpu = cpuOf(JSON.parse(await fs.readFile(path.join(profiles, name), "utf8")) as CpuProfile);
    role.busy += cpu.busy;
    role.wasm += cpu.wasm;
    role.processes += 1;
  }
  return split;
}

/** Narrates chapter 1 of `project`'s cached script on the CPU, holding the heavy lock. Returns
 * the seconds of the narration and of its audio. */
async function cpuChapter(project: string): Promise<{ chapter: string; seconds: number; audioSeconds: number }> {
  const cache = userCache(process.platform, os.homedir(), process.env);
  const narrations = path.join(workspaceCache(cache, root.replace(/\/$/, "")), project, "narration");
  const [folder] = (await fs.readdir(narrations)).filter((name) =>
    existsSync(path.join(narrations, name, "script.json")),
  );
  if (folder === undefined) throw new Error(`${narrations} has no narration: run aula narrate ${project}`);
  const { cues } = JSON.parse(await fs.readFile(path.join(narrations, folder, "script.json"), "utf8")) as {
    cues: ScriptCue[];
  };
  const [first, stop] = chapterRanges(cues)[1] ?? [0, cues.length];
  const chapter = cues.slice(first, stop);
  const capabilities = {
    clock: { now: () => performance.now(), timeout: (seconds: number) => AbortSignal.timeout(seconds * 1000) },
    fs: { ...fs, existsSync },
    log,
    spawn,
  };
  const kokoro = createKokoro(capabilities, fetch, path.join(cache, "models"), false);
  const locks = createLocks(capabilities, {
    heavy: path.join(os.homedir(), ".cache/aula/heavy.lock"),
    projects: path.join(root, ".cache/aula"),
  });
  log.out(`\n== CPU narration of "${chapter[0]?.text ?? ""}" (${kokoro.backend})`);
  // The model loads on the first text: load it outside the timing.
  const release = await locks.heavy({});
  try {
    await kokoro.speak("Warm up.", 1);
    const start = performance.now();
    const narrated = await narrateCues((text, speed) => kokoro.speak(text, speed), chapter);
    return {
      chapter: chapter[0]?.text ?? "",
      seconds: (performance.now() - start) / 1000,
      audioSeconds: narrated.samples.length / narrated.sampleRate,
    };
  } finally {
    await release();
  }
}

const project = process.argv[2] || (await largestProject());
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(profiles, { recursive: true });

const check = await aula(["check", project]);
await aula(["narrate", project]);
const render = await aula(["render", project, path.join(out, "video.mp4")], {
  ...process.env,
  NODE_OPTIONS: `${process.env["NODE_OPTIONS"] ?? ""} --cpu-prof --cpu-prof-dir=${profiles}`.trim(),
});
const narration = await cpuChapter(project);

const numbers = {
  project,
  machine: {
    platform: process.platform,
    arch: process.arch,
    cpus: os.availableParallelism(),
    cpu: os.cpus()[0]?.model,
  },
  node: process.version,
  check: { seconds: check.seconds },
  render: {
    seconds: render.seconds,
    phases: phases(render.marks, render.seconds),
    cpu: await profileSplit(render.pid),
  },
  narration: { backend: "cpu", ...narration },
};
await fs.writeFile(path.join(out, "bench.json"), `${JSON.stringify(numbers, null, 2)}\n`);

const s = (x: number): string => `${x.toFixed(1)} s`;
const rows = [
  ["`aula check`", s(numbers.check.seconds)],
  ["`aula render` (warm narration)", s(numbers.render.seconds)],
  ...Object.entries(numbers.render.phases).map(([phase, seconds]) => [`- ${phase}`, s(seconds)]),
  ...Object.entries(numbers.render.cpu).map(([role, cpu]) => [
    `- CPU of ${role} (processes: ${String(cpu.processes)})`,
    `${s(cpu.busy)}, WebAssembly ${s(cpu.wasm)}`,
  ]),
  [`CPU narration of one chapter (${s(narration.audioSeconds)} of audio)`, s(narration.seconds)],
];
const table = [
  `## aula bench: ${project}`,
  "",
  `${numbers.machine.cpu ?? "?"}, ${String(numbers.machine.cpus)} CPUs, Node ${numbers.node}`,
  "",
  "| Measurement | Time |",
  "| --- | --- |",
  ...rows.map(([what, time]) => `| ${what ?? ""} | ${time ?? ""} |`),
  "",
].join("\n");
const summary = process.env["GITHUB_STEP_SUMMARY"];
if (summary) await fs.appendFile(summary, table);
log.out(`\n${table}`);
log.out(`Numbers: ${path.join(out, "bench.json")}; profiles: ${profiles}`);
