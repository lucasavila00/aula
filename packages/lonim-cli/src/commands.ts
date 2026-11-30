// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them), and throws (Problems or Error) with the reason when it could not run. Warnings
// do not change the result.
//
// The commands read the project's modules. Work files (the narration, the Lottie files and the
// chapter videos) go to the project's cache folder (cache.ts). A result goes to the path that
// the command takes.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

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
import type { ChapterText } from "@beff/lonim/text";
import { assemble } from "./media.ts";
import { narrate as narrateScript } from "./narrate.ts";
import type { Narration } from "./narration.ts";
import { LOTTIE_FPS, cueWindow, chapterStart } from "./narration.ts";
import type { CheckDocument, CheckProject } from "./parsers.ts";
import type { Diagnostic } from "./problems.ts";
import { Problems, diagnosticJson, diagnosticsOf, error, isError, withSources } from "./problems.ts";
import { Progress } from "./progress.ts";
import type { Workspace, Project } from "./project.ts";
import { chapterIndex, header } from "./project.ts";
import { grab, motion, parallel, stillTimes, tile } from "./stills.ts";
import {
  cachedNarration,
  chapterText,
  estimate,
  narrationFolder,
  narrationOrEstimate,
  openMoves,
  placeText,
  scriptView,
  texts,
  textsAndWarnings,
  writeScript,
} from "./texts.ts";

/** Frames per second of `render`. */
export const RENDER_FPS = 15;
/** Frames per second of `preview`. */
export const PREVIEW_FPS = 5;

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

/** The text of thrown problems: each diagnostic rendered, as the Rust tools printed them. */
export function problemsText(capabilities: Capabilities<EngineCapability>, e: unknown): string {
  return diagnosticsOf(e)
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
export function sortedJson(value: unknown): string {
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

/** `lonim narrate`: narrates the `say` texts into the cache, when the cache has no narration of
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

/** What a chapter draw reports. */
interface Drawn {
  findings: Diagnostic[];
  /** With a paragraph window, the chapter time where the video starts. */
  windowStart: number | null;
}

/** Runs the code of chapter `index` with every check and, with `options`, draws it at
 * `options.fps` into `options.video` (its Lottie file at `options.lottie`). An open move runs as
 * a hold. With `options.cue`, it draws only that paragraph (1 is the first). Throws the problems
 * that stopped it. The caller holds the heavy lock around draws. */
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
  if (!built.ok) throw new Problems(findings);
  const drawn: Drawn = { findings, windowStart: null };
  if (options === null) return drawn;
  let range: [number, number] = [0, built.frames];
  if (options.cue !== null) {
    try {
      range = cueWindow(narration, index, options.cue, built.frames);
    } catch (e) {
      throw new Problems([
        error(e instanceof Error ? e.message : String(e), { hint: "give a line of the chapter file" }),
      ]);
    }
    drawn.windowStart = range[0] / LOTTIE_FPS;
  }
  await capabilities.fs.mkdir(path.dirname(options.video), { recursive: true });
  try {
    await capabilities.render.video(options.lottie, options.video, options.fps, range);
  } catch (e) {
    throw new Problems([
      error(`the render failed: ${e instanceof Error ? e.message : String(e)}`, {
        hint: "make sure that ffmpeg is on the PATH",
      }),
    ]);
  }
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
 * the cache, or on the estimate. It draws no frames. */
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
  let all: ChapterText[];
  let warnings: Diagnostic[];
  try {
    ({ texts: all, warnings } = await textsAndWarnings(capabilities, workspace, project));
  } catch (e) {
    if (e instanceof Problems) return result(e.diagnostics, 0, null);
    throw e;
  }
  const n = (await cachedNarration(capabilities, project, all)) ?? estimate(capabilities, project, all);
  const findings = [
    ...warnings,
    ...(await withSources(capabilities, workspace.root, capabilities.engine.check(all, n.json))),
  ];
  const open = all.reduce((sum, t) => sum + openMoves(t).length, 0);
  if (findings.some(isError)) return result(findings, open, n);
  const targets = only ?? project.names.map((_, i) => i);
  const results = await Promise.all(
    targets.map(async (index) => {
      try {
        return (await drawChapter(capabilities, workspace, project, index, n)).findings;
      } catch (e) {
        return diagnosticsOf(e);
      }
    }),
  );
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

/** `lonim check`: every check that draws no frames, on `projects` (on chapters `only` of the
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

/** `lonim script`: the narration script with the chapter line of each heading and paragraph. */
export async function script(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<boolean> {
  capabilities.log.write(await scriptView(capabilities, workspace, project));
  return true;
}

/** `lonim timeline`: the clock, the storyboard header, then each say and move of the chapters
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

/** `lonim preview`: checks the chapters (all, or the given ones), then draws them at 5 fps into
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
    const windows = new Map<string, number>();
    await withHeavy(capabilities, () =>
      parallel(jobs, capabilities.env.parallelism, async (job) => {
        const lottie = path.join(work, `${job.base}.json`);
        const options = { fps: PREVIEW_FPS, video: job.video, lottie, cue: job.cue };
        const drawn = await drawChapter(capabilities, workspace, project, job.index, n, options);
        windows.set(job.out, drawn.windowStart ?? 0);
      }),
    );
    const stills = stillTimes(n, all);
    for (const job of jobs) {
      capabilities.log.out(job.video);
      // A paragraph starts at the first animation at or after its cue.
      const offset = windows.get(job.out) ?? 0;
      const start = chapterStart(n, job.index) + offset;
      const mine = stills
        .filter((still) => still.chapter === job.index && (job.cue === null || still.cue === job.cue))
        .map((still) => ({ ...still, seconds: still.seconds - start }));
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

/** `lonim render`: narrates when the cache has no narration of the current text, checks on the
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
          hint: "give the show its move, show(note, (s) => { … }), or make it a hold, show(note, () => {})",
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
          async (index): Promise<unknown> => {
            const video = videos[index] ?? "";
            const lottie = path.join(work, `${project.names[index] ?? ""}.json`);
            try {
              await drawChapter(capabilities, workspace, project, index, n, {
                fps: RENDER_FPS,
                video,
                lottie,
                cue: null,
              });
              return null;
            } catch (e) {
              return e;
            }
          },
          (index, e) => {
            progress.advance();
            const line = progress.line(project.names[index] ?? "");
            if (e === null) {
              capabilities.log.out(`${line}: drawn`);
            } else {
              capabilities.log.out(`${line}: FAILED`);
              capabilities.log.out(problemsText(capabilities, e));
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
