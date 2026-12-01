// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them). A failure that stops a command is thrown where it happens (Problems or an
// error) and goes up to the CLI entry, which prints it. Warnings do not change the result.
//
// The commands read the project's modules. `check`, `timeline` and `preview` run on the
// narration estimated from the text; `render` narrates in its own run. Work files (the narration
// audio, the Lottie files and the chapter videos) go to a temporary folder that the command
// removes. A result goes to the path that the command takes.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { zipSync } from "fflate";

import { FPS } from "@beff/aula/run";
import type { ChapterText, Narration } from "@beff/aula/text";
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
import { assemble } from "./media.ts";
import { narrate } from "./narrate.ts";
import { cueWindow } from "./narration.ts";
import type { Diagnostic } from "./problems.ts";
import { error, isError, withSources, wrongArgument } from "./problems.ts";
import { projectFiles } from "./project-zip.ts";
import type { Project } from "./project.ts";
import { chapterIndex, header } from "./project.ts";
import { grab, motion, parallel, stillTimes, tile, videoSeconds } from "./stills.ts";
import {
  chapterText,
  estimate,
  openCount,
  openMoves,
  paragraphCue,
  placeText,
  readChapters,
  scriptView,
  texts,
} from "./texts.ts";

/** Frames per second of `render`. */
const RENDER_FPS = 15;
/** Frames per second of `preview`. */
const PREVIEW_FPS = 5;

/** The capabilities of the commands that draw frames. */
type Draw =
  | EngineCapability
  | EnvCapability
  | FsCapability
  | LocksCapability
  | LogCapability
  | RenderCapability
  | RunnerCapability
  | SpawnCapability;

/** The text of diagnostics: each one in the engine's one text form. */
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

/** Runs `f` holding the host's heavy lock. */
async function withHeavy<T>(capabilities: Capabilities<LocksCapability>, f: () => Promise<T>): Promise<T> {
  const release = await capabilities.locks.heavy();
  try {
    return await f();
  } finally {
    await release();
  }
}

/** Runs `f` with a new temporary folder for the work files of one command, then removes it. */
async function withWork<T>(
  capabilities: Capabilities<EnvCapability | FsCapability>,
  f: (work: string) => Promise<T>,
): Promise<T> {
  const work = await capabilities.fs.mkdtemp(path.join(capabilities.env.temp, "aula-"));
  try {
    return await f(work);
  } finally {
    await capabilities.fs.rm(work, { recursive: true, force: true });
  }
}

/** What a chapter draw reports: `ok` is false when errors stopped it. */
interface Drawn {
  ok: boolean;
  findings: Diagnostic[];
  /** When it drew, the chapter's Lottie frames `[from, to)` that the video shows. */
  window: [number, number] | null;
}

/** Runs the code of chapter `index` against its `narration` with every check and, with `options`, draws it at
 * `options.fps` into `options.video` (its Lottie file at `options.lottie`). An open move runs as
 * a hold. With `options.cue`, it draws only that paragraph (1 is the first). The callers report
 * the problems that stopped it, and go on. The caller holds the heavy lock around draws. */
async function drawChapter(
  capabilities: Capabilities<FsCapability | RenderCapability | RunnerCapability>,
  root: string,
  project: Project,
  index: number,
  narration: Narration,
  options: { fps: number; video: string; lottie: string; cue: number | null } | null = null,
): Promise<Drawn> {
  // The Lottie file is always at the engine's rate; `options.fps` is the video's.
  const built = await capabilities.runner.buildChapter(project, index, narration, {
    // `check` writes no video: the engine skips the frames and gives the same findings.
    lint: options === null,
    lottiePath: options === null ? null : options.lottie,
  });
  const findings = await withSources(capabilities, root, built.diagnostics);
  const drawn: Drawn = { ok: built.ok, findings, window: null };
  if (!built.ok) return drawn;
  if (options === null) return drawn;
  const range: [number, number] =
    options.cue === null ? [0, built.frames] : cueWindow(narration, options.cue, built.frames);
  drawn.window = range;
  await capabilities.fs.mkdir(path.dirname(options.video), { recursive: true });
  await capabilities.render.video(options.lottie, options.video, options.fps, range);
  return drawn;
}

/** The narration of chapter `index`. */
function narrationAt(narrations: readonly Narration[], index: number): Narration {
  const narration = narrations[index];
  if (narration === undefined) throw new Error(`no narration of chapter ${String(index)}`);
  return narration;
}

/** One diagnostic as a text, to drop repeats. */
const key = (d: Diagnostic): string =>
  JSON.stringify([d.severity, d.message, d.location?.file, d.location?.line, d.location?.col]);

/** The line of `check` for one project. */
interface CheckProject {
  project: string;
  errors: number;
  warnings: number;
  /** The number of open moves (``show`note` `` with no move function) of the checked chapters. */
  open: number;
  /** The length of the estimated narration, in seconds. */
  narrationSeconds: number;
}

/** The findings of `check` on one project, its row, the text of each chapter (empty for a
 * chapter that did not load) and the estimated narration. */
interface Checked {
  findings: Diagnostic[];
  row: CheckProject;
  texts: ChapterText[];
  /** The estimated narration of each chapter (0 is the title card). */
  narrations: Narration[];
  /** The problems of each chapter that did not load, by chapter index. */
  unloaded: Map<number, Diagnostic[]>;
}

/** The text of a chapter that did not load: it counts as empty, at its module. */
const emptyText = (file: string): ChapterText => ({
  place: { file, line: 1, col: 0 },
  heading: "",
  metaphor: "",
  paragraphs: [],
});

/** `check` on one project: the text rules on every chapter, then the code of chapters `only`
 * (all when null) with every engine and kit check, on the estimated narration. It counts the
 * open moves of chapters `only`. It draws no frames. A chapter that does not load is an error
 * finding, counts as empty for the narration, and is not run. */
async function checkProject(
  capabilities: Capabilities<EngineCapability | FsCapability | RenderCapability | RunnerCapability>,
  root: string,
  project: Project,
  only: readonly number[] | null,
): Promise<Checked> {
  const { chapters, warnings } = await readChapters(capabilities, root, project);
  const unloaded = new Map<number, Diagnostic[]>();
  const all = chapters.map((c, i) => {
    if (c._tag === "Right") return c.right;
    unloaded.set(i + 1, c.left);
    return emptyText(project.modules[i] ?? project.file);
  });
  const n = estimate(capabilities, project, all);
  // The text rules run on each chapter that loaded.
  const rules = all.flatMap((text, i) => {
    const narration = n[i + 1];
    return unloaded.has(i + 1) || narration === undefined ? [] : capabilities.engine.check(text, narration);
  });
  const findings = [...warnings, ...(await withSources(capabilities, root, rules))];
  const targets = (only ?? project.names.map((_, i) => i)).filter((i) => !unloaded.has(i));
  const open = openCount(all, targets);
  const result = (): Checked => {
    const reported = [...[...unloaded.values()].flat(), ...findings];
    const errors = reported.filter(isError).length;
    return {
      findings: reported,
      row: {
        project: project.slug,
        errors,
        warnings: reported.length - errors,
        open,
        narrationSeconds: n.reduce((sum, c) => sum + c.endFrame / c.sampleRate, 0),
      },
      texts: all,
      narrations: n,
      unloaded,
    };
  };
  if (findings.some(isError)) return result();
  // Each chapter reports its own errors.
  const drawn = await Promise.all(
    targets.map((index) => drawChapter(capabilities, root, project, index, narrationAt(n, index))),
  );
  // Kit warnings come from both passes: keep one of each.
  const seen = new Set(findings.map(key));
  for (const d of drawn.flatMap((r) => r.findings)) {
    if (!seen.has(key(d))) findings.push(d);
    seen.add(key(d));
  }
  return result();
}

/** The line of one project in `check`. */
const rowLine = (r: CheckProject): string =>
  `${r.project}: ${String(r.errors)} errors, ${String(r.warnings)} warnings, ${String(r.open)} open moves, narration ${(r.narrationSeconds / 60).toFixed(1)} min`;

/** Prints the findings and the line of a checked project. */
function printChecked(capabilities: Capabilities<EngineCapability | LogCapability>, checked: Checked): void {
  printDiagnostics(capabilities, checked.findings);
  capabilities.log.out(rowLine(checked.row));
}

/** `aula check`: every check that draws no frames, on `project` (on its chapters `only`, when
 * given). */
export async function check(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RenderCapability | RunnerCapability>,
  root: string,
  project: Project,
  only: readonly string[],
): Promise<boolean> {
  const indexes = only.length === 0 ? null : only.map((name) => chapterIndex(project.names, name));
  const checked = await checkProject(capabilities, root, project, indexes);
  printChecked(capabilities, checked);
  return checked.row.errors === 0;
}

/** `aula script`: the narration script with the chapter line of each heading and paragraph. */
export async function script(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  root: string,
  project: Project,
): Promise<boolean> {
  capabilities.log.write(await scriptView(capabilities, root, project));
  return true;
}

/** `aula timeline`: the storyboard header, then each say and move of the chapters
 * (all when none is given) with its line, its second and its note. */
export async function timeline(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  root: string,
  project: Project,
  only: readonly string[],
): Promise<boolean> {
  const indexes =
    only.length === 0 ? project.modules.map((_, i) => i + 1) : only.map((name) => chapterIndex(project.names, name));
  if (indexes.includes(0)) throw wrongArgument("the title card has no timeline: give a chapter name");
  const all = await texts(capabilities, root, project);
  const n = estimate(capabilities, project, all);
  capabilities.log.write(header(project));
  for (const index of indexes) {
    const text = await chapterText(capabilities, root, project, index);
    capabilities.log.out(`\n## ${project.names[index] ?? ""}\nMetaphor: ${text.metaphor}`);
    for (const line of capabilities.engine.timeline(narrationAt(n, index), text)) capabilities.log.out(line);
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
    if (index === 0 && m !== null) throw wrongArgument("the title card has no lines: give a chapter name with :<line>");
    return { index, name: project.names[index] ?? target, line: m?.[2] === undefined ? null : Number(m[2]) };
  });
}

/** `aula preview`: checks the chapters (all, or the given ones), then draws them at 5 fps on the
 * estimated narration into `<folder>/<chapter>/` (or `<chapter>-L<line>/`): the video, one still
 * for each move with `moves.md`, motion stills every 0.5 seconds, and contact sheets. With no
 * chapter, it also writes `<folder>/preview.mp4` with the subtitles (no audio). It prints the
 * paths it wrote. */
export async function preview(
  capabilities: Capabilities<Draw>,
  root: string,
  project: Project,
  folder: string,
  given: readonly string[],
): Promise<boolean> {
  const targets = targetsOf(project, given);
  const only = given.length === 0 ? null : [...new Set(targets.map((t) => t.index))];
  const checked = await checkProject(capabilities, root, project, only);
  printChecked(capabilities, checked);
  // A chapter that did not load stops only the preview that draws it.
  const elsewhere = new Set(
    [...checked.unloaded].flatMap(([index, problems]) => (only === null || only.includes(index) ? [] : problems)),
  );
  if (checked.findings.some((d) => isError(d) && !elsewhere.has(d))) return false;
  const { texts: all, narrations: n } = checked;

  const jobs = targets.map((t) => {
    const base = t.line === null ? t.name : `${t.name}-L${String(t.line)}`;
    let cue: number | null = null;
    if (t.line !== null) {
      const text = all[t.index - 1];
      if (text === undefined) throw new Error(`no text of chapter ${t.name}`);
      cue = paragraphCue(capabilities, text, t.name, t.line);
    }
    const out = path.join(folder, base);
    return { ...t, base, cue, out, video: path.join(out, `${t.name}.mp4`) };
  });
  return withWork(capabilities, async (work) => {
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    const windows = new Map<string, [number, number]>();
    const stopped: Diagnostic[] = [];
    await withHeavy(capabilities, () =>
      parallel(jobs, capabilities.env.parallelism, async (job) => {
        const lottie = path.join(work, `${job.base}.json`);
        const options = { fps: PREVIEW_FPS, video: job.video, lottie, cue: job.cue };
        const drawn = await drawChapter(capabilities, root, project, job.index, narrationAt(n, job.index), options);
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
      // A paragraph starts at the first animation at or after its cue. The next move can be after
      // the video (a paragraph window): then the still is its last frame.
      const window = windows.get(job.out) ?? [0, 0];
      const offset = window[0] / FPS;
      const mine = stills
        .filter((still) => still.chapter === job.index && (job.cue === null || still.cue === job.cue))
        .map((still) => ({ ...still, seconds: videoSeconds(still.frame, window, PREVIEW_FPS) }));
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
        narrations: n,
        audio: null,
        videos: jobs.map((job) => job.video),
        fps: PREVIEW_FPS,
        video,
        subtitles: path.join(work, "preview.srt"),
      });
      capabilities.log.out(video);
    }
    return true;
  });
}

/** `aula render`: checks on the estimated narration (it stops on an error or an open move),
 * narrates the script, draws every chapter at 15 fps in parallel on the narration, and assembles
 * `file` with the narration audio, and its subtitles `<file>.srt`. It keeps no narration. */
export async function render(
  capabilities: Capabilities<Draw | KokoroCapability>,
  root: string,
  project: Project,
  file: string,
): Promise<boolean> {
  if (!file.endsWith(".mp4")) throw wrongArgument(`the video path must end in .mp4: ${file}`);
  const srt = `${file.slice(0, -".mp4".length)}.srt`;
  const slug = project.slug;
  capabilities.log.out("== check");
  const checked = await checkProject(capabilities, root, project, null);
  const all = checked.texts;
  const open = all.flatMap((t) =>
    openMoves(t).map((m) =>
      error(`show: the move "${m.note}" has no animation yet`, {
        location: m.place,
        hint: "give the show its move, show`note`((s) => { … }), or make it a hold, show`note`(() => {})",
      }),
    ),
  );
  checked.findings.push(...(await withSources(capabilities, root, open)));
  checked.row.errors += open.length;
  printChecked(capabilities, checked);
  if (checked.row.errors > 0) {
    capabilities.log.out(`render ${slug}: stopped at check: fix the errors above`);
    return false;
  }

  await withWork(capabilities, async (work) => {
    capabilities.log.out("== narrate");
    const audio = path.join(work, "narration.wav");
    const cues = capabilities.engine.narrationScript(project.title, all);
    const n = await withHeavy(capabilities, () => narrate(capabilities, cues, audio));

    capabilities.log.out("== draw");
    const videos = project.names.map((name) => path.join(work, `${name}.mp4`));
    let done = 0;
    let failed = false;
    await withHeavy(capabilities, () =>
      parallel(
        project.names.map((_, index) => index),
        capabilities.env.parallelism,
        (index) => {
          const video = videos[index] ?? "";
          const lottie = path.join(work, `${project.names[index] ?? ""}.json`);
          const output = { fps: RENDER_FPS, video, lottie, cue: null };
          return drawChapter(capabilities, root, project, index, narrationAt(n, index), output);
        },
        (index, drawn) => {
          done += 1;
          const line = `[${String(done)}/${String(project.names.length)}] ${project.names[index] ?? ""}`;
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
    await assemble(capabilities, { work, narrations: n, audio, videos, fps: RENDER_FPS, video: file, subtitles: srt });
  });
  capabilities.log.out(file);
  capabilities.log.out(srt);
  return true;
}

/** `aula bundle`: writes `file`, the project zip of `project`: its folder as it is, and
 * `node_modules/<name>/` for each package that it imports (project-zip.ts). The bundle run reads
 * from the root of the file system, so it finds packages as Node does. It prints the path, the
 * file count and the size. */
export async function bundle(
  capabilities: Capabilities<FsCapability | LogCapability>,
  project: Project,
  file: string,
): Promise<boolean> {
  if (!file.endsWith(".zip")) throw new Error(`the zip path must end in .zip: ${file}`);
  const root = path.parse(project.folder).root;
  const folder = path.relative(root, project.folder).split(path.sep).join("/");
  const esbuild = await import("esbuild-wasm");
  const files = await projectFiles(capabilities, esbuild, root, folder).finally(() => esbuild.stop());
  const entries: Record<string, Uint8Array> = {};
  for (const [at, from] of [...files].toSorted(([a], [b]) => a.localeCompare(b))) {
    entries[at] = new Uint8Array(await capabilities.fs.readFile(path.join(root, from)));
  }
  // A fixed time, so the same files make the same zip.
  const zip = zipSync(entries, { mtime: "2000-01-01T12:00:00Z" });
  await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
  await capabilities.fs.writeFile(file, zip);
  capabilities.log.out(`${file}: ${String(files.size)} files, ${String(Math.ceil(zip.length / 1024))} kB`);
  return true;
}
