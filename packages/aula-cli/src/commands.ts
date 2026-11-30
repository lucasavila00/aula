// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them). A failure that stops a command is thrown where it happens (Problems or an
// error) and goes up to the CLI entry, which prints it. Warnings do not change the result.
//
// The commands read the project's modules. Work files (the narration, the Lottie files and the
// chapter videos) go to the project's cache folder (cache.ts). A result goes to the path that
// the command takes.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { strToU8, zipSync } from "fflate";

import type {
  EngineCapability,
  EnvCapability,
  FsCapability,
  KokoroCapability,
  LocksCapability,
  LogCapability,
  RenderCapability,
  RunnerCapability,
  SpawnCapability,
} from "./capabilities.ts";
import type { ChapterText } from "@beff/aula/text";
import { assemble } from "./media.ts";
import { narrate as narrateScript } from "./narrate.ts";
import type { Narration } from "./narration.ts";
import { LOTTIE_FPS, cueWindow, chapterStart } from "./narration.ts";
import type { CheckDocument, CheckProject } from "./parsers.ts";
import type { Diagnostic } from "./problems.ts";
import { diagnosticJson, error, isError, withSources } from "./problems.ts";
import { Progress } from "./progress.ts";
import { projectFiles, zipManifest } from "./project-zip.ts";
import type { Workspace, Project } from "./project.ts";
import { chapterIndex, header } from "./project.ts";
import { grab, motion, parallel, stillTimes, tile } from "./stills.ts";
import {
  cachedNarration,
  chapterText,
  estimate,
  narrationFolder,
  narrationOrEstimate,
  openCount,
  openMoves,
  placeText,
  scriptView,
  texts,
  textsAndWarnings,
  writeScript,
} from "./texts.ts";

/** Frames per second of `render`. */
const RENDER_FPS = 15;
/** Frames per second of `preview`. */
const PREVIEW_FPS = 5;

/** The capabilities of the commands that draw frames. */
type Heavy = Capabilities<
  | EngineCapability
  | EnvCapability
  | FsCapability
  | KokoroCapability
  | LocksCapability
  | LogCapability
  | RenderCapability
  | RunnerCapability
  | SpawnCapability
>;

/** The text of diagnostics: each one rendered, as the Rust tools printed them. */
export function problemsText(capabilities: Capabilities<EngineCapability>, diagnostics: readonly Diagnostic[]): string {
  return diagnostics
    .map((d) => capabilities.engine.renderDiagnostic(d))
    .join("\n")
    .trimEnd();
}

/** Prints diagnostics rendered, one after the other. */
function printDiagnostics(
  capabilities: Capabilities<EngineCapability | LogCapability>,
  diagnostics: readonly Diagnostic[],
): void {
  for (const d of diagnostics) capabilities.log.out(capabilities.engine.renderDiagnostic(d));
}

/** `value` as JSON on one line, with the keys of each object sorted. */
function sortedJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** Runs `f` holding the host's heavy lock. */
async function withHeavy<T>(capabilities: Capabilities<LocksCapability>, f: () => Promise<T>): Promise<T> {
  const release = await capabilities.locks.heavy({});
  try {
    return await f();
  } finally {
    await release();
  }
}

/** Runs `f` holding the lock of project `slug` (a second one fails at once). */
async function withProjectLock<T>(
  capabilities: Capabilities<LocksCapability>,
  slug: string,
  f: () => Promise<T>,
): Promise<T> {
  const release = await capabilities.locks.project(slug);
  try {
    return await f();
  } finally {
    await release();
  }
}

/** The narration of `chapters` from the cache; when there is none, narrates them holding the
 * heavy lock, and removes the narrations of older texts. The caller holds the project lock. */
async function narrated(
  capabilities: Capabilities<EngineCapability | FsCapability | KokoroCapability | LocksCapability | LogCapability>,
  project: Project,
  chapters: readonly ChapterText[],
): Promise<Narration> {
  const cached = await cachedNarration(capabilities, project, chapters);
  if (cached !== null) return cached;
  const folder = narrationFolder(project, chapters);
  const { file, cues } = await writeScript(capabilities, project, chapters);
  await withHeavy(capabilities, () => narrateScript(capabilities, file, cues, folder));
  const parent = path.dirname(folder);
  for (const name of await capabilities.fs.readdir(parent)) {
    if (name !== path.basename(folder)) {
      await capabilities.fs.rm(path.join(parent, name), { recursive: true, force: true });
    }
  }
  const made = await cachedNarration(capabilities, project, chapters);
  if (made === null) throw new Error(`the narration wrote nothing to ${folder}`);
  return made;
}

/** `aula narrate`: narrates the `say` texts into the cache, when the cache has no narration of
 * the current text. */
export async function narrate(
  capabilities: Capabilities<
    EngineCapability | FsCapability | LocksCapability | LogCapability | RunnerCapability | KokoroCapability
  >,
  workspace: Workspace,
  project: Project,
): Promise<boolean> {
  const chapters = await texts(capabilities, workspace, project);
  if ((await cachedNarration(capabilities, project, chapters)) !== null) {
    capabilities.log.out(`${project.slug}: the cache has the narration of the current text`);
    return true;
  }
  await withProjectLock(capabilities, project.slug, () => narrated(capabilities, project, chapters));
  return true;
}

/** What a chapter draw reports: `ok` is false when errors stopped it. */
interface Drawn {
  ok: boolean;
  findings: Diagnostic[];
  /** When it drew, the chapter times where the video starts and ends. */
  window: [number, number] | null;
}

/** Runs the code of chapter `index` with every check and, with `options`, draws it at
 * `options.fps` into `options.video` (its Lottie file at `options.lottie`). An open move runs as
 * a hold. With `options.cue`, it draws only that paragraph (1 is the first). The callers report
 * the problems that stopped it, and go on. The caller holds the heavy lock around draws. */
async function drawChapter(
  capabilities: Capabilities<FsCapability | RenderCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  index: number,
  narration: Narration,
  options: { fps: number; video: string; lottie: string; cue: number | null } | null = null,
): Promise<Drawn> {
  // The Lottie file is always at the Lottie rate; `options.fps` is the video's.
  const built = await capabilities.runner.buildChapter(project, index, narration.json, {
    fps: LOTTIE_FPS,
    lint: false,
    lottiePath: options === null ? null : options.lottie,
  });
  const findings = await withSources(capabilities, workspace.root, built.diagnostics);
  const drawn: Drawn = { ok: built.ok, findings, window: null };
  if (!built.ok) return drawn;
  if (options === null) return drawn;
  const range: [number, number] =
    options.cue === null ? [0, built.frames] : cueWindow(narration, index, options.cue, built.frames);
  drawn.window = [range[0] / LOTTIE_FPS, range[1] / LOTTIE_FPS];
  await capabilities.fs.mkdir(path.dirname(options.video), { recursive: true });
  await capabilities.render.video(options.lottie, options.video, options.fps, range);
  return drawn;
}

/** One diagnostic as a text, to drop repeats. */
const key = (d: Diagnostic): string =>
  JSON.stringify([d.severity, d.message, d.location?.file, d.location?.line, d.location?.col]);

/** The findings of `check` on one project, and its row. */
interface Checked {
  findings: Diagnostic[];
  row: CheckProject;
}

/** `check` on one project: the text rules on every chapter, then the code of chapters `only`
 * (all when null) with every engine and kit check, on the narration of the current text from
 * the cache, or on the estimate. It counts the open moves of chapters `only`. It draws no
 * frames. */
async function checkProject(
  capabilities: Capabilities<EngineCapability | FsCapability | RenderCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  only: readonly number[] | null,
): Promise<Checked> {
  const result = (findings: Diagnostic[], open: number, n: Narration | null): Checked => {
    const errors = findings.filter(isError).length;
    return {
      findings,
      row: {
        project: project.slug,
        errors,
        warnings: findings.length - errors,
        open,
        clock: n === null || n.estimated ? "estimate" : "narration",
        narrationSeconds: n === null ? 0 : n.durationSeconds,
      },
    };
  };
  // The chapter errors are findings of check.
  const { texts: all, warnings, problems } = await textsAndWarnings(capabilities, workspace, project);
  if (problems.length) return result(problems, 0, null);
  const n = (await cachedNarration(capabilities, project, all)) ?? estimate(capabilities, project, all);
  const findings = [
    ...warnings,
    ...(await withSources(capabilities, workspace.root, capabilities.engine.check(all, n.json))),
  ];
  const targets = only ?? project.names.map((_, i) => i);
  const open = openCount(all, targets);
  if (findings.some(isError)) return result(findings, open, n);
  // Each chapter reports its own errors.
  const drawn = await Promise.all(targets.map((index) => drawChapter(capabilities, workspace, project, index, n)));
  const results = drawn.map((d) => d.findings);
  // Kit warnings come from both passes: keep one of each.
  const seen = new Set(findings.map(key));
  for (const d of results.flat()) {
    if (!seen.has(key(d))) findings.push(d);
    seen.add(key(d));
  }
  return result(findings, open, n);
}

/** The line of one project in `check`. */
const rowLine = (r: CheckProject): string =>
  `${r.project}: ${String(r.errors)} errors, ${String(r.warnings)} warnings, ${String(r.open)} open moves, clock: ${r.clock}, narration ${(r.narrationSeconds / 60).toFixed(1)} min`;

/** Prints the findings and the line of a checked project. */
function printChecked(capabilities: Capabilities<EngineCapability | LogCapability>, checked: Checked): void {
  printDiagnostics(capabilities, checked.findings);
  capabilities.log.out(rowLine(checked.row));
}

/** `aula check`: every check that draws no frames, on `projects` (on chapters `only` of the
 * one project, when given). */
export async function check(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RenderCapability | RunnerCapability>,
  workspace: Workspace,
  projects: readonly Project[],
  only: readonly string[],
  json: boolean,
): Promise<boolean> {
  const all: Checked[] = [];
  for (const project of projects) {
    const indexes = only.length === 0 ? null : only.map((name) => chapterIndex(project.names, name));
    const checked = await checkProject(capabilities, workspace, project, indexes);
    if (!json) printChecked(capabilities, checked);
    all.push(checked);
  }
  if (json) {
    const doc = {
      diagnostics: all.flatMap((c) => c.findings.map(diagnosticJson)),
      projects: all.map((c) => c.row),
    };
    capabilities.log.out(sortedJson(doc satisfies CheckDocument));
  }
  return all.every((c) => c.row.errors === 0);
}

/** `aula script`: the narration script with the chapter line of each heading and paragraph. */
export async function script(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<boolean> {
  capabilities.log.write(await scriptView(capabilities, workspace, project));
  return true;
}

/** `aula timeline`: the clock, the storyboard header, then each say and move of the chapters
 * (all when none is given) with its line, its second and its note. */
export async function timeline(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  only: readonly string[],
): Promise<boolean> {
  const indexes =
    only.length === 0 ? project.modules.map((_, i) => i + 1) : only.map((name) => chapterIndex(project.names, name));
  if (indexes.includes(0)) throw new Error("the title card has no timeline: give a chapter name");
  const all = await texts(capabilities, workspace, project);
  const n = await narrationOrEstimate(capabilities, project, all);
  capabilities.log.out(`clock: ${n.estimated ? "estimate" : "narration"}`);
  capabilities.log.write(header(project));
  for (const index of indexes) {
    const text = await chapterText(capabilities, workspace, project, index);
    capabilities.log.out(`\n## ${project.names[index] ?? ""}\nMetaphor: ${text.metaphor}`);
    for (const line of capabilities.engine.timeline(n.json, index, text)) capabilities.log.out(line);
  }
  return true;
}

/** One chapter that `preview` draws: the whole chapter, or the paragraph of a line. */
interface Target {
  index: number;
  name: string;
  /** The chapter module line, for `<chapter>:<line>`. */
  line: number | null;
}

/** The targets of `preview`: `<chapter>` or `<chapter>:<line>`; every chapter when none. */
function targetsOf(project: Project, given: readonly string[]): Target[] {
  if (given.length === 0) return project.names.map((name, index) => ({ index, name, line: null }));
  return given.map((target) => {
    const m = /^(.*):([0-9]+)$/.exec(target);
    const index = chapterIndex(project.names, m?.[1] ?? target);
    return { index, name: project.names[index] ?? target, line: m?.[2] === undefined ? null : Number(m[2]) };
  });
}

/** `aula preview`: checks the chapters (all, or the given ones), then draws them at 5 fps into
 * `<folder>/<chapter>/` (or `<chapter>-L<line>/`): the video, one still for each move with
 * `moves.md`, motion stills every 0.5 seconds, and contact sheets. With no chapter, it also writes
 * `<folder>/preview.mp4` with the narration and the subtitles. It prints the paths it wrote. */
export async function preview(
  capabilities: Heavy,
  workspace: Workspace,
  project: Project,
  folder: string,
  given: readonly string[],
): Promise<boolean> {
  const targets = targetsOf(project, given);
  const all = await texts(capabilities, workspace, project);
  const n =
    (await cachedNarration(capabilities, project, all)) ??
    (await withProjectLock(capabilities, project.slug, () => narrated(capabilities, project, all)));
  const only = given.length === 0 ? null : [...new Set(targets.map((t) => t.index))];
  const checked = await checkProject(capabilities, workspace, project, only);
  printChecked(capabilities, checked);
  if (checked.row.errors > 0) return false;

  const jobs = targets.map((t) => {
    const base = t.line === null ? t.name : `${t.name}-L${String(t.line)}`;
    let cue: number | null = null;
    if (t.line !== null) {
      const text = all[t.index - 1];
      if (t.index === 0 || text === undefined)
        throw new Error("the title card has no lines: give a chapter name with :<line>");
      const p = capabilities.engine.paragraphAt(text, t.line);
      cue = p === undefined ? 0 : p + 1;
    }
    const out = path.join(folder, base);
    return { ...t, base, cue, out, video: path.join(out, `${t.name}.mp4`) };
  });
  const work = path.join(project.cache, `work-${String(capabilities.env.pid)}`);
  await capabilities.fs.rm(work, { recursive: true, force: true });
  await capabilities.fs.mkdir(work, { recursive: true });
  try {
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    const windows = new Map<string, [number, number]>();
    const stopped: Diagnostic[] = [];
    await withHeavy(capabilities, () =>
      parallel(jobs, capabilities.env.parallelism, async (job) => {
        const lottie = path.join(work, `${job.base}.json`);
        const options = { fps: PREVIEW_FPS, video: job.video, lottie, cue: job.cue };
        const drawn = await drawChapter(capabilities, workspace, project, job.index, n, options);
        if (!drawn.ok) stopped.push(...drawn.findings);
        if (drawn.window) windows.set(job.out, drawn.window);
      }),
    );
    if (stopped.length) {
      printDiagnostics(capabilities, stopped);
      return false;
    }
    const stills = stillTimes(n, all);
    for (const job of jobs) {
      capabilities.log.out(job.video);
      // A paragraph starts at the first animation at or after its cue.
      const [offset, stop] = windows.get(job.out) ?? [0, 0];
      const start = chapterStart(n, job.index) + offset;
      // The next move can be after the video (a paragraph window): then the still is its last frame.
      const last = stop - offset - 1 / PREVIEW_FPS;
      const mine = stills
        .filter((still) => still.chapter === job.index && (job.cue === null || still.cue === job.cue))
        .map((still) => ({ ...still, seconds: Math.min(still.seconds - start, last) }));
      const inside = (name: string): string => path.join(job.out, name);
      const frames = await grab(capabilities, job.video, mine, inside("stills"), capabilities.env.parallelism);
      const moves = mine.map((still) => {
        const at = still.place ? placeText(still.place) : "title card";
        return `- ${at}, ${(still.seconds + offset).toFixed(1)} s: ${still.note} (stills/${still.name}.png)\n`;
      });
      await capabilities.fs.writeFile(inside("moves.md"), moves.join(""));
      capabilities.log.out(inside("moves.md"));
      for (const sheet of await tile(capabilities, frames, inside("stills"), 3, 3)) capabilities.log.out(sheet);
      for (const sheet of await motion(capabilities, job.video, inside("motion"), offset)) capabilities.log.out(sheet);
    }
    if (given.length === 0) {
      const video = path.join(folder, "preview.mp4");
      await assemble(capabilities, {
        work,
        narration: n,
        audio: path.join(narrationFolder(project, all), "narration.wav"),
        videos: jobs.map((job) => job.video),
        fps: PREVIEW_FPS,
        video,
        subtitles: path.join(work, "preview.srt"),
      });
      capabilities.log.out(video);
    }
  } finally {
    await capabilities.fs.rm(work, { recursive: true, force: true });
  }
  return true;
}

/** `aula render`: narrates when the cache has no narration of the current text, checks on the
 * narration clock (it stops on an error or an open move), draws every chapter at 15 fps in
 * parallel, and assembles `file` with the narration, and its subtitles `<file>.srt`. */
export async function render(
  capabilities: Heavy,
  workspace: Workspace,
  project: Project,
  file: string,
): Promise<boolean> {
  if (!file.endsWith(".mp4")) throw new Error(`the video path must end in .mp4: ${file}`);
  const srt = `${file.slice(0, -".mp4".length)}.srt`;
  const slug = project.slug;
  return withProjectLock(capabilities, slug, async () => {
    capabilities.log.out("== narrate");
    const all = await texts(capabilities, workspace, project);
    const n = await narrated(capabilities, project, all);

    capabilities.log.out("== check");
    const checked = await checkProject(capabilities, workspace, project, null);
    const open = all.flatMap((t) =>
      openMoves(t).map((m) =>
        error(`show: the move "${m.note}" has no animation yet`, {
          location: m.place,
          hint: "give the show its move, show`note`((s) => { … }), or make it a hold, show`note`(() => {})",
        }),
      ),
    );
    checked.findings.push(...(await withSources(capabilities, workspace.root, open)));
    checked.row.errors += open.length;
    printChecked(capabilities, checked);
    if (checked.row.errors > 0) {
      capabilities.log.out(`render ${slug}: stopped at check: fix the errors above`);
      return false;
    }

    capabilities.log.out("== draw");
    const work = path.join(project.cache, `work-${String(capabilities.env.pid)}`);
    await capabilities.fs.rm(work, { recursive: true, force: true });
    await capabilities.fs.mkdir(work, { recursive: true });
    try {
      const videos = project.names.map((name) => path.join(work, `${name}.mp4`));
      const progress = new Progress(project.names.length);
      let failed = false;
      await withHeavy(capabilities, () =>
        parallel(
          project.names.map((_, index) => index),
          capabilities.env.parallelism,
          (index) => {
            const video = videos[index] ?? "";
            const lottie = path.join(work, `${project.names[index] ?? ""}.json`);
            const output = { fps: RENDER_FPS, video, lottie, cue: null };
            return drawChapter(capabilities, workspace, project, index, n, output);
          },
          (index, drawn) => {
            progress.advance();
            const line = progress.line(project.names[index] ?? "");
            if (drawn.ok) {
              capabilities.log.out(`${line}: drawn`);
            } else {
              capabilities.log.out(`${line}: FAILED`);
              printDiagnostics(capabilities, drawn.findings);
              failed = true;
            }
          },
        ),
      );
      if (failed) throw new Error(`render ${slug}: a chapter failed (see above)`);

      capabilities.log.out("== assemble");
      await assemble(capabilities, {
        work,
        narration: n,
        audio: path.join(narrationFolder(project, all), "narration.wav"),
        videos,
        fps: RENDER_FPS,
        video: file,
        subtitles: srt,
      });
    } finally {
      await capabilities.fs.rm(work, { recursive: true, force: true });
    }
    capabilities.log.out(file);
    capabilities.log.out(srt);
    return true;
  });
}

/** `aula bundle`: writes `file`, the project zip of `project`: the source files that it uses, its
 * kit, the other files of its folder, and a package.json whose "aula" field names the project
 * module (project-zip.ts). It prints the path, the file count and the size. */
export async function bundle(
  capabilities: Capabilities<FsCapability | LogCapability>,
  workspace: Workspace,
  project: Project,
  file: string,
): Promise<boolean> {
  if (!file.endsWith(".zip")) throw new Error(`the zip path must end in .zip: ${file}`);
  const entry = path.relative(workspace.root, project.file).split(path.sep).join("/");
  const esbuild = await import("esbuild-wasm");
  const files = await projectFiles(capabilities, esbuild, workspace.root, entry, workspace.theme).finally(() =>
    esbuild.stop(),
  );
  const entries: Record<string, Uint8Array> = {};
  for (const [at, from] of [...files].toSorted(([a], [b]) => a.localeCompare(b))) {
    entries[at] =
      from === null
        ? strToU8(zipManifest(entry, workspace.theme))
        : new Uint8Array(await capabilities.fs.readFile(path.join(workspace.root, from)));
  }
  // A fixed time, so the same files make the same zip.
  const zip = zipSync(entries, { mtime: "2000-01-01T12:00:00Z" });
  await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
  await capabilities.fs.writeFile(file, zip);
  capabilities.log.out(`${file}: ${String(files.size)} files, ${String(Math.ceil(zip.length / 1024))} kB`);
  return true;
}
