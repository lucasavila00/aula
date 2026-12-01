// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them). A failure that stops a command is thrown where it happens (Problems or an
// error) and goes up to the CLI entry, which prints it. Warnings do not change the result.
//
// The commands take the project that the CLI entry loaded, and run its chapters with readChapter,
// checkChapter and renderChapter of @beff/aula. `check` needs no narration: a move fills its
// say, so its checks look at the pictures in the order of the moves. `timeline` and `preview`
// draw on the clock of the narrator (`time`: for Kokoro, its duration predictor), with no audio;
// `export` draws on the narration. Work files (the Lottie files) go to a temporary folder that
// the command removes. A result goes to the path that the command takes.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import { checkChapter, readChapter, renderChapter, type ProjectDefinition } from "@beff/aula";
import { zipBytes } from "@beff/aula-bundle/zip";
import { chapterNames, FPS } from "@beff/aula/run";
import { check as rules, narrationScript, timeline as timelineOf } from "@beff/aula/text";
import type { ChapterText, Narration, NarrationWait, ScriptCue } from "@beff/aula/text";
import { type Timing, timeChapter, withWaits } from "@beff/aula-narration";
import type {
  EnvCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NarratorCapability,
  RenderCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { assemble, ffmpeg, VIDEO, wav } from "./media.ts";
import { narrate } from "./narrate.ts";
import type { Diagnostic } from "./problems.ts";
import { error, isError, printDiagnostics, wrongArgument } from "./problems.ts";
import { projectFiles } from "./project-zip.ts";
import { chapterIndex, folderOf, header, host, nameOf } from "./project.ts";
import { paragraphWindow, parallel, stillsOf } from "./stills.ts";
import { chapterText, openCount, openMoves, paragraphCue, placeText, scriptView, texts } from "./texts.ts";

/** The capabilities of the commands that draw frames. */
type Draw = EnvCapability | FsCapability | LocksCapability | LogCapability | NarratorCapability | RenderCapability;

/** The narration of each chapter of `chapters` (the narration script) on the clock of the
 * narrator, with no audio. */
async function clock(
  capabilities: Capabilities<NarratorCapability>,
  chapters: readonly ScriptCue[][],
): Promise<Narration[]> {
  const narrations: Narration[] = [];
  for (const cues of chapters) {
    const timings: Timing[] = [];
    for (const cue of cues) timings.push(await capabilities.narrator.time(cue.text, cue.speed));
    narrations.push(timeChapter(cues, timings));
  }
  return narrations;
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
  /** The problems that stopped it, or the warnings at the moves that the narration waits for. */
  findings: Diagnostic[];
  /** The number of Lottie frames of the chapter. */
  frames: number;
  /** The waits of the narration. */
  waits: NarrationWait[];
  /** The narration on the clock of the picture: with the waits. */
  narration: Narration;
}

/** Draws chapter `index` against its `narration`, and writes its Lottie file to `lottie`. An
 * open move runs as a hold. The callers report the problems that stopped it, and go on. The
 * caller holds the heavy lock around draws. */
async function drawChapter(
  capabilities: Capabilities<FsCapability>,
  root: string,
  project: ProjectDefinition,
  index: number,
  narration: Narration,
  lottie: string,
): Promise<Drawn> {
  const built = renderChapter(project, index, { host: host(capabilities, root), narration });
  if (!built.ok || built.value === undefined) {
    return { ok: false, findings: built.diagnostics, frames: 0, waits: [], narration };
  }
  await capabilities.fs.writeFile(lottie, built.value.lottie, "utf8");
  const { frames, waits } = built.value;
  return { ok: true, findings: built.diagnostics, frames, waits, narration: built.value.narration };
}

/** The narration of chapter `index`. */
function narrationAt(narrations: readonly Narration[], index: number): Narration {
  const narration = narrations[index];
  if (narration === undefined) throw new Error(`no narration of chapter ${String(index)}`);
  return narration;
}

/** The line of `check` for one project. */
interface CheckProject {
  project: string;
  errors: number;
  warnings: number;
  /** The number of open moves (``show`note` `` with no move function) of the checked chapters. */
  open: number;
}

/** The findings of `check` on one project, its row and the text of each chapter. */
interface Checked {
  /** The findings of the checked chapters. */
  findings: Diagnostic[];
  /** The number of errors and warnings of the other chapters, when chapters are named. */
  others: { errors: number; warnings: number };
  row: CheckProject;
  texts: ChapterText[];
}

/** The narration script takes a text for each chapter: a chapter that did not load counts as
 * empty, so each chapter keeps its index. */
const EMPTY: ChapterText = { heading: "", metaphor: "", paragraphs: [] };

/** `check` on one project: reads every chapter (its text and text problems) and runs the text
 * rules on each chapter that loaded. With no error in chapters `only` (all when null), it runs
 * their moves in order with no clock (`checkChapter`), with every engine and kit check: the
 * paragraph checks run then, one time. It needs no narration. It counts the open moves of
 * chapters `only`. A chapter that does not load is an error finding and is not run. The
 * findings and the row are those of chapters `only`: the other chapters give only their
 * counts, so the check of one chapter does not report the half-written code of another. */
function checkProject(
  capabilities: Capabilities<FsCapability>,
  root: string,
  project: ProjectDefinition,
  only: readonly number[] | null,
): Checked {
  const h = host(capabilities, root);
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host: h }));
  const unloaded = new Map<number, Diagnostic[]>();
  reads.forEach((r, i) => {
    if (r.value === undefined) unloaded.set(i + 1, r.diagnostics);
  });
  const all = reads.map((r) => r.value ?? EMPTY);
  // The diagnostics of each chapter that loaded: its read, then the text rules.
  const own = new Map<number, Diagnostic[]>();
  reads.forEach((r, i) => {
    if (r.value !== undefined) own.set(i + 1, [...r.diagnostics, ...rules(r.value)]);
  });
  const targets = (only ?? chapterNames(project).map((_, i) => i)).filter((i) => !unloaded.has(i));
  const inScope = (index: number): boolean => only === null || only.includes(index);
  if (![...own].some(([index, d]) => inScope(index) && d.some(isError))) {
    for (const index of targets) {
      // The check runs the rows again: its diagnostics take the place of the read's.
      const run = checkChapter(project, index, { host: h });
      const text = all[index - 1];
      own.set(index, [...run.diagnostics, ...(index === 0 || text === undefined ? [] : rules(text))]);
    }
  }
  const byChapter = [...unloaded, ...[...own].toSorted(([a], [b]) => a - b)];
  const reported = byChapter.flatMap(([index, d]) => (inScope(index) ? d : []));
  const elsewhere = byChapter.flatMap(([index, d]) => (inScope(index) ? [] : d));
  const errors = reported.filter(isError).length;
  const otherErrors = elsewhere.filter(isError).length;
  return {
    findings: reported,
    others: { errors: otherErrors, warnings: elsewhere.length - otherErrors },
    row: {
      project: nameOf(project),
      errors,
      warnings: reported.length - errors,
      open: openCount(all, targets),
    },
    texts: all,
  };
}

/** The line of one project in `check`. */
const rowLine = (r: CheckProject): string =>
  `${r.project}: ${String(r.errors)} errors, ${String(r.warnings)} warnings, ${String(r.open)} open moves`;

/** Prints the findings and the line of a checked project, with one line for the findings of the
 * other chapters when there are some. */
async function printChecked(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  checked: Checked,
): Promise<void> {
  await printDiagnostics(capabilities, root, checked.findings);
  const { errors, warnings } = checked.others;
  if (errors + warnings > 0)
    capabilities.log.out(`other chapters: ${String(errors)} errors, ${String(warnings)} warnings`);
  capabilities.log.out(rowLine(checked.row));
}

/** `aula check`: every check, with no narration and no frames, on `project` (on its chapters
 * `only`, when given). */
export async function check(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  project: ProjectDefinition,
  only: readonly string[],
): Promise<boolean> {
  const names = chapterNames(project);
  const indexes = only.length === 0 ? null : only.map((name) => chapterIndex(names, name));
  const checked = checkProject(capabilities, root, project, indexes);
  await printChecked(capabilities, root, checked);
  return checked.row.errors === 0;
}

/** `aula script`: the narration script with the chapter line of each heading and paragraph. */
export async function script(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  project: ProjectDefinition,
): Promise<boolean> {
  capabilities.log.write(scriptView(capabilities, root, project));
  return true;
}

/** `aula timeline`: the storyboard header, then each say and move of the chapters
 * (all when none is given) with its line, its second and its note, on the narrator's clock with
 * the waits of the narration (each chapter is drawn with no frames). */
export async function timeline(
  capabilities: Capabilities<FsCapability | LogCapability | NarratorCapability>,
  root: string,
  project: ProjectDefinition,
  only: readonly string[],
): Promise<boolean> {
  const names = chapterNames(project);
  const indexes =
    only.length === 0 ? project.chapters.map((_, i) => i + 1) : only.map((name) => chapterIndex(names, name));
  if (indexes.includes(0)) throw wrongArgument("the title card has no timeline: give a chapter name");
  const all = texts(capabilities, root, project);
  const n = await clock(capabilities, narrationScript(project.title, all));
  const h = host(capabilities, root);
  capabilities.log.write(header(project));
  const stopped: Diagnostic[] = [];
  for (const index of indexes) {
    const text = chapterText(capabilities, root, project, index);
    capabilities.log.out(`\n## ${names[index] ?? ""}\nMetaphor: ${text.metaphor}`);
    const run = renderChapter(project, index, { host: h, narration: narrationAt(n, index), lint: true });
    if (!run.ok || run.value === undefined) {
      stopped.push(...run.diagnostics);
      continue;
    }
    for (const line of timelineOf(run.value.narration, text)) capabilities.log.out(line);
  }
  if (stopped.length) {
    await printDiagnostics(capabilities, root, stopped);
    return false;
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
function targetsOf(project: ProjectDefinition, given: readonly string[]): Target[] {
  const names = chapterNames(project);
  if (given.length === 0) return names.map((name, index) => ({ index, name, line: null }));
  return given.map((target) => {
    const m = /^(.*):([0-9]+)$/.exec(target);
    const index = chapterIndex(names, m?.[1] ?? target);
    if (index === 0 && m !== null) throw wrongArgument("the title card has no lines: give a chapter name with :<line>");
    return { index, name: names[index] ?? target, line: m?.[2] === undefined ? null : Number(m[2]) };
  });
}

/** `aula preview`: checks the chapters (all, or the given ones), then draws them on the
 * narrator's clock into `<folder>/<chapter>/` (or `<chapter>-L<line>/`, the frames of that
 * paragraph): one still for each move with `moves.md`, motion stills every 0.5 seconds, and
 * contact sheets. The pictures are the Lottie frames that the engine gives. It prints the
 * warnings at the moves that the narration waits for, and the paths it wrote. */
export async function preview(
  capabilities: Capabilities<Draw>,
  root: string,
  project: ProjectDefinition,
  folder: string,
  given: readonly string[],
): Promise<boolean> {
  const targets = targetsOf(project, given);
  const only = given.length === 0 ? null : [...new Set(targets.map((t) => t.index))];
  const checked = checkProject(capabilities, root, project, only);
  await printChecked(capabilities, root, checked);
  // Only an error of the chapters that it draws stops the preview.
  if (checked.row.errors > 0) return false;
  const all = checked.texts;
  const n = await clock(capabilities, narrationScript(project.title, all));

  const jobs = targets.map((t) => {
    const base = t.line === null ? t.name : `${t.name}-L${String(t.line)}`;
    const text = t.index === 0 ? null : all[t.index - 1];
    if (text === undefined) throw new Error(`no text of chapter ${t.name}`);
    const cue = text === null || t.line === null ? null : paragraphCue(text, t.name, t.line);
    return { ...t, base, text, cue, out: path.join(folder, base), written: [] as string[] };
  });
  return withWork(capabilities, async (work) => {
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    const stopped: Diagnostic[] = [];
    const waits: Diagnostic[] = [];
    await withHeavy(capabilities, () =>
      parallel(jobs, capabilities.env.parallelism, async (job) => {
        const lottie = path.join(work, `${job.base}.json`);
        const drawn = await drawChapter(capabilities, root, project, job.index, narrationAt(n, job.index), lottie);
        if (!drawn.ok) {
          stopped.push(...drawn.findings);
          return;
        }
        waits.push(...drawn.findings.filter((d) => !isError(d)));
        // The narration with its waits: the frames of the moves and paragraphs.
        const { narration } = drawn;
        const { text, cue, out } = job;
        const window: [number, number] =
          text === null || cue === null ? [0, drawn.frames] : paragraphWindow(narration, text, cue, drawn.frames);
        const stills = stillsOf(narration, text, drawn.frames).filter((s) => cue === null || s.cue === cue);
        const sheets = await capabilities.render.pictures({ lottie, out, window, stills });
        const moves = stills.map((still) => {
          const at = still.place ? placeText(still.place) : "title card";
          return `- ${at}, ${(still.frame / FPS).toFixed(1)} s: ${still.note} (stills/${still.name}.png)\n`;
        });
        await capabilities.fs.mkdir(out, { recursive: true });
        await capabilities.fs.writeFile(path.join(out, "moves.md"), moves.join(""));
        job.written.push(path.join(out, "moves.md"), ...sheets);
      }),
    );
    if (stopped.length) {
      await printDiagnostics(capabilities, root, stopped);
      return false;
    }
    await printDiagnostics(capabilities, root, waits);
    for (const line of jobs.flatMap((job) => job.written)) capabilities.log.out(line);
    return true;
  });
}

/** `aula export`: checks (it stops on an error or an open move), narrates the script, draws
 * every chapter on the narration, in parallel, at 1280×720 and 30 fps, puts the waits of the
 * narration into its audio, and writes `file`: one H.264 and AAC MP4 file. It keeps no
 * narration. */
export async function exportVideo(
  capabilities: Capabilities<Draw | NarratorCapability | SpawnCapability>,
  root: string,
  project: ProjectDefinition,
  file: string,
): Promise<boolean> {
  if (!file.endsWith(".mp4")) throw wrongArgument(`the video path must end in .mp4: ${file}`);
  const names = chapterNames(project);
  const checked = checkProject(capabilities, root, project, null);
  const open = checked.texts.flatMap((t) =>
    openMoves(t).map((m) =>
      error(`show: the move "${m.note}" has no animation yet`, {
        location: m.place,
        hint: "give the show its move, show`note`((s) => { … }), or make it a hold, show`note`(() => {})",
      }),
    ),
  );
  checked.findings.push(...open);
  checked.row.errors += open.length;
  await printChecked(capabilities, root, checked);
  if (checked.row.errors > 0) {
    capabilities.log.out(`export ${nameOf(project)}: stopped at check: fix the errors above`);
    return false;
  }
  // Before the narration, which takes minutes.
  await ffmpeg(capabilities, ["-version"]);

  return withWork(capabilities, async (work) => {
    const audio = path.join(work, "narration.wav");
    const cues = narrationScript(project.title, checked.texts);
    const narrated = await withHeavy(capabilities, () => narrate(capabilities, cues));
    const lotties = names.map((name) => path.join(work, `${name}.json`));
    const drawn: Drawn[] = [];
    const problems: Diagnostic[] = [];
    let done = 0;
    await withHeavy(capabilities, () =>
      parallel(
        names.map((_, index) => index),
        capabilities.env.parallelism,
        async (index) => {
          const narration = narrated[index]?.narration;
          if (narration === undefined) throw new Error(`no narration of chapter ${String(index)}`);
          const chapter = await drawChapter(capabilities, root, project, index, narration, lotties[index] ?? "");
          drawn[index] = chapter;
          if (!chapter.ok) problems.push(...chapter.findings);
          done += 1;
          capabilities.log.out(
            `[${String(done)}/${String(names.length)}] ${names[index] ?? ""}: ${chapter.ok ? "drawn" : "FAILED"}`,
          );
        },
      ),
    );
    if (problems.length) {
      await printDiagnostics(capabilities, root, problems);
      return false;
    }
    // The audio of each chapter with the waits of its drawing.
    const sounds = narrated.map((c, index) => withWaits(c.samples, drawn[index]?.waits ?? []));
    const samples = new Float32Array(sounds.reduce((sum, s) => sum + s.length, 0));
    let at = 0;
    for (const sound of sounds) {
      samples.set(sound, at);
      at += sound.length;
    }
    const rate = narrated.find((c) => c.narration.sampleRate > 0)?.narration.sampleRate ?? 0;
    await capabilities.fs.writeFile(audio, wav(samples, rate));
    capabilities.log.out(`Narrated ${(samples.length / rate / 60).toFixed(1)} minutes`);
    // Chapter `i` has the video frames from the frame of its start in the whole video to the
    // frame of the next chapter's start, so the frames stay on the narration.
    const starts = [0];
    for (const sound of sounds) starts.push((starts.at(-1) ?? 0) + sound.length / rate);
    const firsts = starts.map((seconds) => Math.round(seconds * VIDEO.fps));
    const clips = names.map((name) => path.join(work, `${name}.mp4`));
    await withHeavy(capabilities, () =>
      parallel(
        names.map((_, index) => index),
        capabilities.env.parallelism,
        async (index) => {
          const first = firsts[index] ?? 0;
          const frames = (firsts[index + 1] ?? first) - first;
          const from = first / VIDEO.fps - (starts[index] ?? 0);
          await capabilities.render.clip({ lottie: lotties[index] ?? "", out: clips[index] ?? "", from, frames });
        },
      ),
    );
    await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
    await assemble(capabilities, { work, clips, audio, seconds: starts.at(-1) ?? 0, out: file });
    capabilities.log.out(file);
    return true;
  });
}

/** `aula bundle`: writes `file`, the project zip of `project`: its folder as it is, and
 * `node_modules/<name>/` for each package that it imports (project-zip.ts). The bundle run reads
 * from the root of the file system, so it finds packages as Node does. It prints the path, the
 * file count and the size. */
export async function bundle(
  capabilities: Capabilities<FsCapability | LogCapability>,
  project: ProjectDefinition,
  file: string,
): Promise<boolean> {
  if (!file.endsWith(".zip")) throw new Error(`the zip path must end in .zip: ${file}`);
  const home = folderOf(project);
  const root = path.parse(home).root;
  const folder = path.relative(root, home).split(path.sep).join("/");
  const esbuild = await import("esbuild-wasm");
  const files = await projectFiles(capabilities, esbuild, root, folder).finally(() => esbuild.stop());
  const entries = new Map<string, Uint8Array>();
  for (const [at, from] of files)
    entries.set(at, new Uint8Array(await capabilities.fs.readFile(path.join(root, from))));
  const zip = zipBytes(entries);
  await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
  await capabilities.fs.writeFile(file, zip);
  capabilities.log.out(`${file}: ${String(files.size)} files, ${String(Math.ceil(zip.length / 1024))} kB`);
  return true;
}
