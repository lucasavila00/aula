// `pnpm bench [<folder>]`: one measurement of each, on the folder of one video (default:
// fixtures/bank-funding-and-solvency, the largest example):
// - `aula check`;
// - the scene build of the watch path (`aula web`): the app's project load (the esbuild bundle of
//   the project module), the script, and `renderChapter` for every chapter, in this
//   process, with a CPU profile. The chapters are narrated first, as the app narrates them,
//   outside the timing;
// - `aula preview` of one chapter and of one line (`<chapter>:<line>`): the steps of the command
//   and a CPU profile of the CLI (the scene build) and of each render child (the PNG files);
// - the narration of one chapter with aula-voice on WebAssembly.
// It writes a Markdown table to $GITHUB_STEP_SUMMARY (stdout when it is not set), the numbers to
// `.cache/bench/bench.json` and the profiles to `.cache/bench/profiles/`. The workflow
// `.github/workflows/bench.yml` runs it by hand.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { type Profiler, Session } from "node:inspector/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";

import {
  definedAt,
  type Diagnostic,
  Lazy,
  type Narration,
  nodeHost,
  renderDiagnostic,
  type ScriptCue,
  getEngineMemoized,
  memoryStorage,
  type PinnedFile,
} from "aula-engine";
import { plainFrames } from "../aula-video/src/frames.ts";
import { declaredRoot, writtenBundle } from "aula-project/node";
import { type FsCapability, assetCache, hostedBytes, requirePhonon } from "aula-voice/node";
import { loadProject, loadVideos, workspaceHost } from "aula-project";
import { packagedFiles, requireTex } from "aula-engine/node";
import { loadEntry } from "../aula-cli/src/video.ts";
import { importUserModule } from "../aula-cli/src/load-user.ts";
import { voiceNarrator, narratedChapter } from "aula-voice";
import {
  type AulaLibrary,
  type AulaSeries,
  type AulaVideo,
  isAulaLibrary,
  isAulaVideo,
  recommendedVoice,
  videoRun,
} from "@beff/aula";

const root = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const CLI = path.join(root, "packages/aula-cli/src/cli.ts");
const out = path.join(root, ".cache/bench");
const profiles = path.join(out, "profiles");
const log = { out: console.log, write: (text: string) => process.stdout.write(text), err: console.error };
const models = assetCache(process.env, os.homedir());
await using lazies = Lazy.scope();
await using runStorage = memoryStorage();
const nodeFs = { ...fs, existsSync, statSync, readFileSync };
const effects = {
  runStorage,
  log,
  fs: nodeFs,
  assets: {
    ...packagedFiles((url) => fs.readFile(url)),
    hosted: (file: PinnedFile): Promise<Uint8Array> => hostedBytes(effects, models, file),
  },
  http: (url: string, init?: { readonly headers?: Record<string, string> | null | undefined } | null | undefined) =>
    fetch(url, init?.headers == null ? {} : { headers: init.headers }),
  phonon: requirePhonon,
  tex: { sync: requireTex },
  clock: {
    now: () => performance.now(),
    wall: () => Date.now(),
    timeout: (seconds: number) => AbortSignal.timeout(Math.ceil(seconds * 1000)),
    pause: () => new Promise<void>((done) => setImmediate(done)),
    after: (seconds: number, then: () => void) => {
      const timeout = setTimeout(then, seconds * 1000);
      return { [Symbol.dispose]: () => clearTimeout(timeout) };
    },
  },
  spawn,
  loadUserModule: (url: string): Promise<unknown> => importUserModule(effects, url),
};
const engine = await getEngineMemoized(effects);

/** The error of diagnostics of the project's code: their text. */
const failure = (diagnostics: readonly Diagnostic[]): Error =>
  new Error(diagnostics.map((d) => renderDiagnostic(engine, d)).join("\n"));
/** The narrator of the CLI: aula-voice on WebAssembly. */
const NARRATOR = "aula-voice, WebAssembly";
const narrator = voiceNarrator(effects, "aula/aula", "en");

/** The names of the folders in `folder`, an absolute path. */
async function folders(folder: string): Promise<string[]> {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

/** The video of a bench with no folder: the largest example, named by its folder. */
const DEFAULT_PROJECT = "fixtures/bank-funding-and-solvency";

const since = (start: number): number => (performance.now() - start) / 1000;

/** Runs `aula <args>` in the root folder `cwd` to the end and prints its output. With `profile`, each Node process writes
 * a CPU profile into that folder. Returns the seconds, each stdout line with its time, and the
 * CLI's pid. */
async function aula(
  cwd: string,
  args: string[],
  profile: string | null | undefined,
): Promise<{ seconds: number; lines: [string, number][]; pid: number }> {
  log.out(`\n== aula ${args.join(" ")}`);
  const env = { ...process.env };
  if (profile != null) {
    await fs.mkdir(profile, { recursive: true });
    env["NODE_OPTIONS"] = `${env["NODE_OPTIONS"] ?? ""} --cpu-prof --cpu-prof-dir=${profile}`.trim();
  }
  const start = performance.now();
  const child = spawn(process.execPath, [CLI, ...args], { cwd, env, stdio: ["ignore", "pipe", "inherit"] });
  const lines: [string, number][] = [];
  for await (const line of readline.createInterface({ input: child.stdout })) {
    log.out(line);
    lines.push([line, since(start)]);
  }
  const code = await new Promise<number | null | undefined>((resolve) => child.on("close", resolve));
  if (code !== 0) throw new Error(`aula ${args.join(" ")} failed (exit ${String(code)})`);
  return { seconds: since(start), lines, pid: child.pid ?? 0 };
}

/** A `.cpuprofile` file holds one `Profiler.Profile`. */
function isProfile(value: unknown): value is Profiler.Profile {
  return typeof value === "object" && value != null && "nodes" in value && Array.isArray(value.nodes);
}

/** CPU seconds: busy (not idle), and in WebAssembly code. */
interface Cpu {
  busy: number;
  wasm: number;
}

function cpuOf(profile: Profiler.Profile): Cpu {
  const frames = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
  let busy = 0;
  let wasm = 0;
  (profile.samples ?? []).forEach((id, i) => {
    const frame = frames.get(id);
    const us = profile.timeDeltas?.[i] ?? 0;
    if (frame == null || frame.functionName === "(idle)" || frame.functionName === "(program)") return;
    busy += us;
    if (frame.url.startsWith("wasm://")) wasm += us;
  });
  return { busy: busy / 1e6, wasm: wasm / 1e6 };
}

type Roles = Record<string, Cpu & { processes: number }>;

/** The CPU of the profiles in `folder`, by role: the CLI (the scene build on the engine) and the
 * render children (the PNG files of the stills, the motion stills and the contact sheets). */
async function rolesOf(folder: string, pid: number): Promise<Roles> {
  const roles: Roles = {};
  for (const name of await fs.readdir(folder)) {
    if (!name.endsWith(".cpuprofile")) continue;
    const profile: unknown = JSON.parse(await fs.readFile(path.join(folder, name), "utf8"));
    if (!isProfile(profile)) throw new Error(`${name} is not a CPU profile`);
    // Node names a profile CPU.<date>.<time>.<pid>.<thread>.<sequence>.cpuprofile.
    const role = name.split(".")[3] === String(pid) ? "CLI: scene build" : "children: PNG files";
    const cpu = cpuOf(profile);
    const sum = (roles[role] ??= { busy: 0, wasm: 0, processes: 0 });
    sum.busy += cpu.busy;
    sum.wasm += cpu.wasm;
    sum.processes += 1;
  }
  return roles;
}

/** The wall time of the steps of `aula preview`, from the lines it prints: the check (it runs
 * the chapter code), then the draw (the scene build and the PNG files). */
function previewSteps(run: { seconds: number; lines: [string, number][] }): Record<string, number> {
  const checked = run.lines.find(([line]) => / errors, \d+ warnings/.test(line))?.[1] ?? run.seconds;
  return { "start and check": checked, "scene build and PNG files": run.seconds - checked };
}

/** The scene build of the watch path, in this process as the page of `aula web` in the parent folder
 * runs it, with the one project `folder` in the listing: the project load (esbuild bundles), the script, then `renderChapter` for every chapter on its narration (made
 * first, outside the timing), with a CPU profile of the renders. Also the script's cues. */
async function sceneBuild(
  folder: string,
): Promise<{ chapters: number; names: string[]; steps: Record<string, number>; cpu: Cpu; script: ScriptCue[][] }> {
  const esbuild = await import("esbuild-wasm");
  await using stopped = { [Symbol.asyncDispose]: () => esbuild.stop() };
  const modules = path.join(out, "modules");
  await fs.mkdir(modules, { recursive: true });
  const parent = path.dirname(path.resolve(root, folder));
  const at = (file: string): string => path.join(parent, file);
  const files = {
    name: () => Promise.resolve(path.basename(parent)),
    // The `aula.json` of the parent folder, with this one video as its entry.
    read: async (file: string) =>
      file === "aula.json"
        ? JSON.stringify({
            ...JSON.parse(await fs.readFile(at(file), "utf8")),
            entry: `./${path.basename(folder)}/index.ts`,
          })
        : existsSync(at(file))
          ? fs.readFile(at(file), "utf8")
          : null,
    list: async (sub: string) => (sub === "" ? [path.basename(folder)] : existsSync(at(sub)) ? folders(at(sub)) : []),
    watch: () => undefined,
  };
  const source = (file: string): string => pathToFileURL(path.join(root, file)).href;
  // The packages that the page provides, from their sources.
  const player = {
    "@beff/aula": source("packages/aula/src/index.ts"),
    "@beff/aula-method": source("packages/aula-method/src/index.ts"),
  };
  log.out("\n== Scene build of the watch path");
  let start = performance.now();
  const loaded = await loadVideos(
    effects,
    files,
    workspaceHost(await plainFrames(effects)),
    (bundle) =>
      writtenBundle(
        Capabilities.create<FsCapability>({ fs: effects.fs }),
        modules,
        bundle.files,
        player,
        (url) => import(url),
      ),
    esbuild,
    recommendedVoice,
  );
  if (loaded._tag === "Left") throw failure(loaded.left);
  const load = since(start);
  const [video] = loaded.right.videos;
  if (video == null) throw new Error(`${folder} has no video`);
  const opened = await loadProject(engine, video, workspaceHost(await plainFrames(effects)));
  if (opened._tag === "Left") throw failure(opened.left);
  const project = opened.right;
  // The script and the renders run the code of the video: in an aula run, as the page runs them.
  await using run = await videoRun(effects);
  start = performance.now();
  const script = project.script();
  if (script._tag === "Left") throw failure(script.left);
  const read = since(start);
  log.out("\n== Narration of every chapter, as the app narrates it (not timed)");
  const metas: Narration[] = [];
  for (let index = 0; index < project.chapters; index++) {
    const cues = script.right.script[index] ?? [];
    const speeches = [];
    for (const cue of cues) speeches.push(await narrator.speak(cue.words, cue));
    metas.push(narratedChapter(engine, cues, speeches).narration);
  }
  const session = new Session();
  session.connect();
  using connected = { [Symbol.dispose]: () => session.disconnect() };
  await session.post("Profiler.enable");
  await session.post("Profiler.start");
  start = performance.now();
  for (let index = 0; index < project.chapters; index++) {
    const meta = metas[index];
    if (meta == null) throw new Error(`chapter ${String(index)} has no narration`);
    const drawn = project.render(index, meta);
    if (drawn._tag === "Left") throw failure(drawn.left);
    log.out(`[${String(index + 1)}/${String(project.chapters)}] built: ${since(start).toFixed(1)} s`);
  }
  const render = since(start);
  const { profile } = await session.post("Profiler.stop");
  await fs.writeFile(path.join(profiles, "scene-build.cpuprofile"), JSON.stringify(profile));
  return {
    chapters: project.chapters,
    names: project.names,
    steps: {
      "project load (esbuild bundles)": load,
      "script (readChapter)": read,
      "renderChapter, every chapter": render,
    },
    cpu: cpuOf(profile),
    script: script.right.script,
  };
}

/** Chapter 1 of the script: its name (`names`) and its cues. */
function firstChapter(script: readonly ScriptCue[][], names: readonly string[]): { name: string; cues: ScriptCue[] } {
  return { name: names[1] ?? "", cues: script[1] ?? [] };
}

/** Narrates `cues` with the narrator.
 * Returns the seconds of the narration and of its audio.
 * The model loads first, outside the timing. */
async function narrate(cues: ScriptCue[]): Promise<{ seconds: number; audioSeconds: number }> {
  log.out(`\n== Narration of "${cues[0]?.text ?? ""}" (${NARRATOR})`);
  await narrator.speak(["Warm", "up."], { plain: ["Warm", "up."], sentences: [0], sentencePause: 1 });
  const start = performance.now();
  const speeches = [];
  for (const cue of cues) speeches.push(await narrator.speak(cue.words, cue));
  const narrated = narratedChapter(engine, cues, speeches);
  return { seconds: since(start), audioSeconds: narrated.narration.endFrame / narrated.narration.sampleRate };
}

const project = process.argv[2] || DEFAULT_PROJECT;
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(profiles, { recursive: true });

// The spawned commands run in the root, the parent folder of the video (as in `sceneBuild`), with
// `--video` for the video whose `AulaVideo` call is in the folder given.
const benchCaps = effects;
const projectFolder = path.resolve(root, project);
const rootFolder = path.dirname(projectFolder);
const declared = await declaredRoot(benchCaps, root, rootFolder);
if (declared == null) throw new Error(`no aula.json in ${path.relative(root, rootFolder)}`);
const videoId = async (): Promise<string> => {
  const { entry } = await loadEntry(benchCaps, root, declared.folder);
  const videos = (one: AulaVideo | AulaSeries | AulaLibrary): readonly AulaVideo[] =>
    isAulaVideo(one) ? [one] : isAulaLibrary(one) ? one.series.flatMap(videos) : one.videos;
  const found = videos(entry).find(
    (video) => !path.relative(projectFolder, definedAt(video, nodeHost(engine)).file).startsWith(".."),
  );
  if (found == null) throw new Error(`${project} has no AulaVideo of ${path.relative(root, declared.file)}`);
  return found.id;
};
const at = ["--video", await videoId()];

const check = await aula(rootFolder, ["check", ...at], null);
const built = await sceneBuild(project);
const chapter = firstChapter(built.script, built.names);
const previews: { target: string; seconds: number; steps: Record<string, number>; cpu: Roles }[] = [];
/** Runs `aula preview <out>/preview-<what> <target>` with a CPU profile and keeps its numbers. */
async function preview(what: string, target: string): Promise<void> {
  const folder = path.join(profiles, `preview-${what}`);
  const run = await aula(rootFolder, ["preview", path.join(out, `preview-${what}`), target, ...at], folder);
  previews.push({ target, seconds: run.seconds, steps: previewSteps(run), cpu: await rolesOf(folder, run.pid) });
}
// `preview` names a chapter by its number (1 is the first after the title card) and a move by the
// line of the chapter file that names its still (`stills/L<line>.png`): the first still of the
// chapter preview.
await preview("chapter", "1");
const stills = await fs.readdir(path.join(out, "preview-chapter", chapter.name, "stills"));
const line = stills
  .toSorted()
  .map((file) => /^L(\d+)\.png$/.exec(file)?.[1])
  .find((found) => found != null);
if (line == null) throw new Error(`chapter 1 of ${project} has no still`);
await preview("line", `1:${String(Number(line))}`);
const narrations: Record<string, { seconds: number; audioSeconds: number }> = {
  [NARRATOR]: await narrate(chapter.cues),
};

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
  scene: { chapters: built.chapters, steps: built.steps, cpu: built.cpu },
  preview: previews,
  narration: { chapter: chapter.name, ...narrations },
};
await fs.writeFile(path.join(out, "bench.json"), `${JSON.stringify(numbers, null, 2)}\n`);

const s = (x: number): string => `${x.toFixed(1)} s`;
const cpuText = (cpu: Cpu): string => `CPU ${s(cpu.busy)}, WebAssembly ${s(cpu.wasm)}`;
const rows: [string, string][] = [
  ["`aula check`", s(check.seconds)],
  [`Scene build of the watch path (${String(built.chapters)} chapters)`, ""],
  ...Object.entries(built.steps).map(([step, t]): [string, string] => [`- ${step}`, s(t)]),
  ["- CPU of renderChapter", cpuText(built.cpu)],
  ...previews.flatMap((p): [string, string][] => [
    [`\`aula preview\` ${p.target}`, s(p.seconds)],
    ...Object.entries(p.steps).map(([step, t]): [string, string] => [`- ${step}`, s(t)]),
    ...Object.entries(p.cpu).map(([role, cpu]): [string, string] => [
      `- ${role} (processes: ${String(cpu.processes)})`,
      cpuText(cpu),
    ]),
  ]),
  ...Object.entries(narrations).map(([name, n]): [string, string] => [
    `Narration of ${chapter.name}, ${name} (${s(n.audioSeconds)} of audio)`,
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
