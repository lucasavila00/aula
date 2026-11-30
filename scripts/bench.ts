// `pnpm bench [<project>]`: one measurement of each, on one project (default: the largest example
// in projects/), with a warm narration cache (`aula narrate` runs first, outside the timing):
// - `aula check`;
// - the Lottie build of the watch path (`aula web`): the app's workspace load (esbuild bundles of
//   the kit and the entry module), the script, and `renderChapter` for every chapter, in this
//   process, with a CPU profile;
// - `aula preview` of one chapter and of one line (`<chapter>:<line>`): the steps of the command
//   and a CPU profile of the CLI (the Lottie build) and of each render child (rasterizing, or
//   sheet writing);
// - the narration of one chapter on the CPU, and with MLX on Apple Silicon, under the host's
//   heavy lock.
// It writes a Markdown table to $GITHUB_STEP_SUMMARY (stdout when it is not set), the numbers to
// `.cache/bench/bench.json` and the profiles to `.cache/bench/profiles/`. The workflow
// `.github/workflows/bench.yml` runs it by hand. The aula commands take the heavy lock
// themselves; this script takes it for its own narration.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { Session } from "node:inspector/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

import { slugOf } from "../packages/aula/src/run.ts";
import { loadProjects } from "../packages/aula-app/src/build/workspace.ts";
import type { ChapterMeta } from "../packages/aula-app/src/build/narration.ts";
import { userCache, workspaceCache } from "../packages/aula-cli/src/cache.ts";
import { createKokoro } from "../packages/aula-cli/src/kokoro.ts";
import { createLocks } from "../packages/aula-cli/src/locks.ts";
import { chapterRanges, type Cue, narrateCues, type ScriptCue } from "../packages/aula-narration/src/index.ts";

const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const CLI = path.join(root, "packages/aula-cli/src/cli.ts");
const out = path.join(root, ".cache/bench");
const profiles = path.join(out, "profiles");
const log = { out: console.log, write: (text: string) => process.stdout.write(text), err: console.error };
const cache = userCache(process.platform, os.homedir(), process.env);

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

const since = (start: number): number => (performance.now() - start) / 1000;

/** Runs `aula <args>` to the end and prints its output. With `profile`, each Node process writes
 * a CPU profile into that folder. Returns the seconds, each stdout line with its time, and the
 * CLI's pid. */
async function aula(
  args: string[],
  profile: string | null = null,
): Promise<{ seconds: number; lines: [string, number][]; pid: number }> {
  log.out(`\n== aula ${args.join(" ")}`);
  const env = { ...process.env };
  if (profile !== null) {
    await fs.mkdir(profile, { recursive: true });
    env["NODE_OPTIONS"] = `${env["NODE_OPTIONS"] ?? ""} --cpu-prof --cpu-prof-dir=${profile}`.trim();
  }
  const start = performance.now();
  const child = spawn(process.execPath, [CLI, ...args], { cwd: root, env, stdio: ["ignore", "pipe", "inherit"] });
  const lines: [string, number][] = [];
  for await (const line of readline.createInterface({ input: child.stdout })) {
    log.out(line);
    lines.push([line, since(start)]);
  }
  const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
  if (code !== 0) throw new Error(`aula ${args.join(" ")} failed (exit ${String(code)})`);
  return { seconds: since(start), lines, pid: child.pid ?? 0 };
}

/** The parts of a `.cpuprofile` that this script reads. */
interface CpuProfile {
  nodes: { id: number; callFrame: { functionName: string; url: string } }[];
  samples: number[];
  timeDeltas: number[];
}

/** CPU seconds: busy (not idle), and in WebAssembly code. */
interface Cpu {
  busy: number;
  wasm: number;
}

function cpuOf(profile: CpuProfile): Cpu {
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

type Roles = Record<string, Cpu & { processes: number }>;

/** The CPU of the profiles in `folder`, by role: the CLI (the Lottie build on the engine), the
 * render children that rasterize frames, and those that write contact sheets. ffmpeg is a
 * separate program and is not in the profiles. */
async function rolesOf(folder: string, pid: number): Promise<Roles> {
  const roles: Roles = {};
  for (const name of await fs.readdir(folder)) {
    if (!name.endsWith(".cpuprofile")) continue;
    const profile = JSON.parse(await fs.readFile(path.join(folder, name), "utf8")) as CpuProfile;
    const sheets = profile.nodes.some(
      (n) => n.callFrame.functionName === "sheets" && n.callFrame.url.includes("render-child"),
    );
    // Node names a profile CPU.<date>.<time>.<pid>.<thread>.<sequence>.cpuprofile.
    const role =
      name.split(".")[3] === String(pid)
        ? "CLI: Lottie build"
        : sheets
          ? "children: sheet writing"
          : "children: rasterizing";
    const cpu = cpuOf(profile);
    const sum = (roles[role] ??= { busy: 0, wasm: 0, processes: 0 });
    sum.busy += cpu.busy;
    sum.wasm += cpu.wasm;
    sum.processes += 1;
  }
  return roles;
}

/** The wall time of the steps of `aula preview`, from the lines it prints: the check (it runs
 * the chapter code), the draw (the Lottie build and the rasterized frames), the stills (ffmpeg)
 * and the motion frames (ffmpeg) with the contact sheets. */
function previewSteps(run: { seconds: number; lines: [string, number][] }): Record<string, number> {
  const at = (test: (line: string) => boolean): number => run.lines.find(([line]) => test(line))?.[1] ?? run.seconds;
  const checked = at((line) => / errors, \d+ warnings/.test(line));
  const drawn = at((line) => line.endsWith(".mp4"));
  const stills = at((line) => line.endsWith("moves.md"));
  return {
    "start and check": checked,
    "Lottie build and rasterizing": drawn - checked,
    "stills (ffmpeg)": stills - drawn,
    "motion frames and contact sheets": run.seconds - stills,
  };
}

/** The parts of `narration.meta.json` that this script reads. */
interface Meta {
  sample_rate: number;
  cues: Cue[];
  chapters: { first_cue: number; start_frame: number; end_frame: number }[];
}

/** The narration of `project` in the cache: its script and its meta. */
async function cachedNarration(project: string): Promise<{ cues: ScriptCue[]; meta: Meta }> {
  const narrations = path.join(workspaceCache(cache, root), project, "narration");
  const [folder] = (await fs.readdir(narrations)).filter((name) =>
    existsSync(path.join(narrations, name, "narration.meta.json")),
  );
  if (folder === undefined) throw new Error(`${narrations} has no narration: run aula narrate ${project}`);
  const read = async (name: string): Promise<unknown> =>
    JSON.parse(await fs.readFile(path.join(narrations, folder, name), "utf8"));
  const { cues } = (await read("script.json")) as { cues: ScriptCue[] };
  return { cues, meta: (await read("narration.meta.json")) as Meta };
}

/** Chapter `index` of the whole narration as the app's build narrates it: alone, with its
 * frames from its own start. */
function chapterMeta(cues: readonly ScriptCue[], meta: Meta, index: number): ChapterMeta {
  const [first, stop] = chapterRanges(cues)[index] ?? [0, 0];
  const span = meta.chapters[index];
  const start = span?.start_frame ?? 0;
  const shift = (cue: Cue): Cue => ({
    ...cue,
    start_frame: cue.start_frame - start,
    end_frame: cue.end_frame - start,
    ...(cue.speech_start_frame == null ? {} : { speech_start_frame: cue.speech_start_frame - start }),
    ...(cue.words == null ? {} : { words: cue.words.map((w) => ({ ...w, start_frame: w.start_frame - start })) }),
  });
  const mine = meta.cues.slice(first, stop).map(shift);
  const end = (span?.end_frame ?? 0) - start;
  return { sample_rate: meta.sample_rate, cues: mine, chapters: [{ first_cue: 0, start_frame: 0, end_frame: end }] };
}

/** The Lottie build of the watch path, in this process as the page runs it: the workspace load
 * (esbuild bundles), the script, then `renderChapter` for every chapter on the cached narration,
 * with a CPU profile of the renders. */
async function lottieBuild(slug: string): Promise<{ chapters: number; steps: Record<string, number>; cpu: Cpu }> {
  const esbuild = await import("esbuild-wasm");
  const modules = path.join(out, "modules");
  await fs.mkdir(modules, { recursive: true });
  let count = 0;
  const files = {
    read: async (file: string) =>
      existsSync(path.join(root, file)) ? fs.readFile(path.join(root, file), "utf8") : null,
    list: async () => [],
    watch: () => undefined,
  };
  const loader = {
    load: async (bundle: { code: string }) => {
      count += 1;
      const file = path.join(modules, `bundle-${String(count)}.mjs`);
      await fs.writeFile(file, bundle.code);
      const url = pathToFileURL(file).href;
      return { url, exports: (await import(url)) as unknown };
    },
  };
  const engine = pathToFileURL(path.join(root, "packages/aula/src/index.ts")).href;
  log.out("\n== Lottie build of the watch path");
  let start = performance.now();
  const loaded = await loadProjects(files, loader, esbuild, engine);
  if (loaded._tag === "Left") throw new Error(loaded.left);
  const load = since(start);
  const project = loaded.right.find((p) => p.slug === slug);
  if (project === undefined) throw new Error(`the workspace has no project ${slug}`);
  start = performance.now();
  const script = project.script();
  if (script._tag === "Left") throw new Error(script.left);
  const read = since(start);
  const { cues, meta } = await cachedNarration(slug);
  const session = new Session();
  session.connect();
  await session.post("Profiler.enable");
  await session.post("Profiler.start");
  start = performance.now();
  for (let index = 0; index < project.chapters; index++) {
    const drawn = project.render(index, chapterMeta(cues, meta, index));
    if (drawn._tag === "Left") throw new Error(drawn.left);
    log.out(`[${String(index + 1)}/${String(project.chapters)}] built: ${since(start).toFixed(1)} s`);
  }
  const render = since(start);
  const { profile } = await session.post("Profiler.stop");
  session.disconnect();
  await fs.writeFile(path.join(profiles, "lottie-build.cpuprofile"), JSON.stringify(profile));
  esbuild.stop();
  return {
    chapters: project.chapters,
    steps: {
      "workspace load (esbuild bundles)": load,
      "script (readChapter)": read,
      "renderChapter, every chapter": render,
    },
    cpu: cpuOf(profile as CpuProfile),
  };
}

/** Chapter 1 of the cached script: its name, the line of its first paragraph, and its cues. */
function firstChapter(cues: readonly ScriptCue[]): { name: string; line: number; cues: ScriptCue[] } {
  const [first, stop] = chapterRanges(cues)[1] ?? [0, cues.length];
  const chapter = cues.slice(first, stop);
  const place = chapter.find((cue) => cue.kind === "paragraph")?.place ?? "";
  return { name: `01-${slugOf(chapter[0]?.text ?? "")}`, line: Number(place.split(":").at(-1)), cues: chapter };
}

/** Narrates `cues` on the CPU, or with MLX, holding the heavy lock: the seconds of the narration
 * and of its audio. The model loads first, outside the timing. */
async function narrate(cues: ScriptCue[], mlx: boolean): Promise<{ seconds: number; audioSeconds: number }> {
  const capabilities = {
    clock: { now: () => performance.now(), timeout: (s: number) => AbortSignal.timeout(s * 1000) },
    fs: { ...fs, existsSync },
    log,
    spawn,
  };
  const kokoro = createKokoro(capabilities, fetch, path.join(cache, "models"), mlx);
  const locks = createLocks(capabilities, {
    heavy: path.join(os.homedir(), ".cache/aula/heavy.lock"),
    projects: path.join(root, ".cache/aula"),
  });
  log.out(`\n== Narration of "${cues[0]?.text ?? ""}" (${kokoro.backend})`);
  const release = await locks.heavy({});
  try {
    await kokoro.speak("Warm up.", 1);
    const start = performance.now();
    const narrated = await narrateCues((text, speed) => kokoro.speak(text, speed), cues);
    return { seconds: since(start), audioSeconds: narrated.samples.length / narrated.sampleRate };
  } finally {
    await release();
  }
}

const project = process.argv[2] || (await largestProject());
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(profiles, { recursive: true });

await aula(["narrate", project]);
const check = await aula(["check", project]);
const lottie = await lottieBuild(project);
const chapter = firstChapter((await cachedNarration(project)).cues);
const previews: { target: string; seconds: number; steps: Record<string, number>; cpu: Roles }[] = [];
for (const [what, target] of [
  ["chapter", chapter.name],
  ["line", `${chapter.name}:${String(chapter.line)}`],
]) {
  const folder = path.join(profiles, `preview-${what ?? ""}`);
  const run = await aula(["preview", project, path.join(out, `preview-${what ?? ""}`), target ?? ""], folder);
  previews.push({
    target: target ?? "",
    seconds: run.seconds,
    steps: previewSteps(run),
    cpu: await rolesOf(folder, run.pid),
  });
}
const narrations: Record<string, { seconds: number; audioSeconds: number }> = {
  cpu: await narrate(chapter.cues, false),
};
if (process.platform === "darwin" && process.arch === "arm64") narrations["mlx"] = await narrate(chapter.cues, true);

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
  lottie,
  preview: previews,
  narration: { chapter: chapter.name, ...narrations },
};
await fs.writeFile(path.join(out, "bench.json"), `${JSON.stringify(numbers, null, 2)}\n`);

const s = (x: number): string => `${x.toFixed(1)} s`;
const cpuText = (cpu: Cpu): string => `CPU ${s(cpu.busy)}, WebAssembly ${s(cpu.wasm)}`;
const rows: [string, string][] = [
  ["`aula check`", s(check.seconds)],
  [`Lottie build of the watch path (${String(lottie.chapters)} chapters)`, ""],
  ...Object.entries(lottie.steps).map(([step, t]): [string, string] => [`- ${step}`, s(t)]),
  ["- CPU of renderChapter", cpuText(lottie.cpu)],
  ...previews.flatMap((p): [string, string][] => [
    [`\`aula preview\` ${p.target}`, s(p.seconds)],
    ...Object.entries(p.steps).map(([step, t]): [string, string] => [`- ${step}`, s(t)]),
    ...Object.entries(p.cpu).map(([role, cpu]): [string, string] => [
      `- ${role} (processes: ${String(cpu.processes)})`,
      cpuText(cpu),
    ]),
  ]),
  ...Object.entries(narrations).map(([backend, n]): [string, string] => [
    `Narration of ${chapter.name}, ${backend.toUpperCase()} (${s(n.audioSeconds)} of audio)`,
    s(n.seconds),
  ]),
];
const table = [
  `## aula bench: ${project}`,
  "",
  `${numbers.machine.cpu ?? "?"}, ${String(numbers.machine.cpus)} CPUs, Node ${numbers.node}`,
  "",
  "| Measurement | Time |",
  "| --- | --- |",
  ...rows.map(([what, time]) => `| ${what} | ${time} |`),
  "",
].join("\n");
const summary = process.env["GITHUB_STEP_SUMMARY"];
if (summary) await fs.appendFile(summary, table);
log.out(`\n${table}`);
log.out(`Numbers: ${path.join(out, "bench.json")}; profiles: ${profiles}`);
