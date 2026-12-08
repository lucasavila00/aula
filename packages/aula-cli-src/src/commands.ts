// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them). A failure that stops a command is thrown where it happens (Problems or an
// error) and goes up to the CLI entry, which prints it. Warnings do not change the result.
//
// The commands take the project that the CLI entry loaded, call the project operations of
// @beff/aula-project and print their results. `check` first runs the order pass (no clock), then
// times the moves on the narrator's clock (`time`, no audio) with `lint: true` so it prints the
// same timing warnings as `aula preview`. `timeline` and `preview` also draw on that clock;
// `export` draws on the narration. Work files (the scene files) go to a temporary folder that the
// command removes. A result goes to the path that the command takes.

import path from "node:path";

import { Capabilities } from "@beff/diy";

import { DEFAULT_VOICE, m, renderChapter, type ProjectDefinition, type Voice } from "@beff/aula-core";
import { chapterNames } from "@beff/aula-core/run";
import { narrationScript, type Narration, type NarrationWait, type PlayedEmbed } from "@beff/aula-core/text";
import { NO_PROJECT_MESSAGE, projectModules } from "@beff/aula-bundle";
import { zipBytes } from "@beff/aula-bundle/zip";
import {
  bedName,
  iso639Code,
  loadMusicBed,
  type NarratedChapter,
  pickBed,
  srtText,
  type TokenBatch,
  VOICES,
  wav,
} from "@beff/aula-narration";
import {
  chapterIndexes,
  checkProject,
  type Checked,
  type CheckClock,
  clipPlan,
  clock,
  clockWithUnclear,
  type Diagnostic,
  draftSkipMessage,
  exportAudio,
  exportCheck,
  isError,
  movesMarkdown,
  narrationAt,
  noteLine,
  scriptSubtitles,
  notesLine,
  type Overlay,
  type ScriptUnclear,
  type TileGroup,
  overlayPlan,
  pictureGroups,
  pictureStills,
  previewJobs,
  previewTargets,
  Problems,
  scriptView,
  targetChapters,
  timedChapter,
  timelineView,
  musicCollisions,
  projectNarrator,
  runVoice,
  twoTimelines,
  textVoiceNotes,
  wordNotes,
  wrongArgument,
} from "@beff/aula-project";
import { diskPath, folderOf, nameOf } from "@beff/aula-project/node";
import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  LogCapability,
  MusicCapability,
  NarratorCapability,
  RenderCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { createNodeBundler, nodeTree } from "./bundler.ts";
import { assemble, ffmpeg, hasAudio, type Placed, VIDEO } from "./media.ts";
import { narrate } from "./narrate.ts";
import { Parsers } from "./parsers.ts";
import { printDiagnostics } from "./problems.ts";
import { nodeTask } from "./pool-node.ts";
import type * as checkModule from "./check-task.ts";
import { attempt, type Pool } from "@beff/aula-project/pool";
import { projectFiles } from "./project-zip.ts";
import { tempFolder } from "./temp.ts";
import { host, loadProject } from "./project.ts";

/** The capabilities of the commands that draw frames. */
type Draw = EnvCapability | FsCapability | LogCapability | NarratorCapability | RenderCapability;

/** Runs `f` with a new temporary folder for the work files of one command, then removes it. */
async function withWork<T>(
  capabilities: Capabilities<EnvCapability | FsCapability>,
  f: (work: string) => Promise<T>,
): Promise<T> {
  await using work = await tempFolder(capabilities, path.join(capabilities.env.temp, "aula-"));
  return await f(work.path);
}

/** Runs `task` on each item with at most `limit` at a time. Resolves when all ended; a task's
 * error goes up as it is. */
async function parallel<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let item = items[next++]; item !== undefined; item = items[next++]) await task(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** What a chapter draw reports: `ok` is false when errors stopped it. */
interface Drawn {
  ok: boolean;
  /** The problems that stopped it, or the timing warnings: the narration waits, the slow moves, the long paragraphs and the fast chapters. */
  findings: Diagnostic[];
  /** The number of frames of the scene of the chapter. */
  frames: number;
  /** The waits of the narration. */
  waits: NarrationWait[];
  /** The clips of the `embed` rows that play, in order. */
  embeds: PlayedEmbed[];
  /** The frame where each move started, in order. */
  moves: number[];
  /** The narration on the clock of the picture: with the waits. */
  narration: Narration;
}

/** Draws chapter `index` against its `narration`, and writes its scene file to `scene`. An
 * open move runs as a hold. The callers report the problems that stopped it, and go on. */
async function drawChapter(
  capabilities: Capabilities<FsCapability>,
  root: string,
  project: ProjectDefinition,
  index: number,
  narration: Narration,
  scene: string,
): Promise<Drawn> {
  const built = renderChapter(project, index, { host: host(capabilities, root), narration });
  if (!built.ok || built.value === undefined) {
    return { ok: false, findings: built.diagnostics, frames: 0, waits: [], embeds: [], moves: [], narration };
  }
  await capabilities.fs.writeFile(scene, built.value.scene);
  const { frames, waits, embeds, moves } = built.value;
  return { ok: true, findings: built.diagnostics, frames, waits, embeds, moves, narration: built.value.narration };
}

/** The clips of `overlays` with their files (paths from `root`, the root of the run, as the host
 * names them), and what ffmpeg finds in them. */
async function placedClips(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  root: string,
  overlays: readonly Overlay[],
): Promise<Placed[]> {
  return Promise.all(
    overlays.map(async (o) => {
      const file = diskPath(capabilities, root, o.path);
      const picture = o.image === undefined ? undefined : diskPath(capabilities, root, o.image);
      const video = o.kind === "video";
      return {
        file,
        picture,
        seen: video || picture !== undefined,
        heard: !video || (await hasAudio(capabilities, file)),
        at: o.at,
        seconds: o.seconds,
      };
    }),
  );
}

/** `groups` with the pictures of its `embed` stills as files on the disk (their paths are from
 * `root`, the root of the run). */
const onDisk = (capabilities: Capabilities<FsCapability>, root: string, groups: readonly TileGroup[]): TileGroup[] =>
  groups.map((group) => ({
    ...group,
    tiles: group.tiles.map((tile) => {
      const { embed } = tile;
      if (embed?.picture === undefined) return tile;
      return { ...tile, embed: { ...embed, picture: diskPath(capabilities, root, embed.picture) } };
    }),
  }));

/** The line of one project in `check`. */
const rowLine = (project: ProjectDefinition, r: Checked): string =>
  `${nameOf(project)}: ${String(r.errors)} errors, ${String(r.warnings)} warnings, ${String(r.open)} open moves`;

/** Prints the findings and the line of a checked project, with one line for the findings of the
 * other chapters when there are some. */
async function printChecked(
  capabilities: Capabilities<FsCapability | LogCapability>,
  root: string,
  project: ProjectDefinition,
  checked: Checked,
): Promise<void> {
  await printDiagnostics(capabilities, root, checked.findings);
  printCounts(capabilities, project, checked);
}

/** Prints the line of a checked project, with one line for the findings of the other chapters
 * when there are some. */
function printCounts(capabilities: Capabilities<LogCapability>, project: ProjectDefinition, checked: Checked): void {
  const { errors, warnings } = checked.others;
  if (errors + warnings > 0)
    capabilities.log.out(`other chapters: ${String(errors)} errors, ${String(warnings)} warnings`);
  capabilities.log.out(rowLine(project, checked));
}

/** The timing warnings of chapters `only` (all when null) on the narrator's clock, with no
 * frames (`lint: true`). Same path as `preview`'s clock phase: `time` then `renderChapter`.
 * `cues` is the narration script of the project (shared with `wordNotes`). Also returns the
 * unclear words of each cue so `wordNotes` can reuse that list. */
async function timeChapters(
  capabilities: Capabilities<FsCapability>,
  root: string,
  project: ProjectDefinition,
  cues: ReturnType<typeof narrationScript>,
  only: readonly number[] | null,
  narrator: CheckClock,
): Promise<{ warnings: Diagnostic[]; unclear: ScriptUnclear }> {
  const names = chapterNames(project);
  const indexes = (only ?? names.map((_, i) => i)).filter((i) => i > 0);
  if (indexes.length === 0) return { warnings: [], unclear: cues.map((chapter) => chapter.map(() => [])) };
  const { narrations: n, unclear } = await clockWithUnclear(narrator, cues, only, names);
  const h = host(capabilities, root);
  const warnings: Diagnostic[] = [];
  for (const index of indexes) {
    const drawn = renderChapter(project, index, {
      host: h,
      narration: narrationAt(n, index),
      lint: true,
    });
    warnings.push(...drawn.diagnostics.filter((d) => !isError(d)));
  }
  return { warnings, unclear };
}

/** The timing warnings of `timeChapters` on the timeline of `voice`, and on the timeline of
 * aula-voice when `voice` is another voice: a viewer can get either (a page that cannot run the
 * voice plays aula-voice). A warning of one timeline only names its voice (`twoTimelines`). The
 * unclear words come from aula-voice's clock. */
async function timeVoices(
  capabilities: Capabilities<FsCapability | NarratorCapability>,
  root: string,
  project: ProjectDefinition,
  cues: ReturnType<typeof narrationScript>,
  only: readonly number[] | null,
  voice: Voice,
): Promise<{ warnings: Diagnostic[]; unclear: ScriptUnclear }> {
  const h = host(capabilities, root);
  const timelines = [];
  for (const each of new Set<Voice>([voice, DEFAULT_VOICE])) {
    const narrator = await projectNarrator(capabilities.narrator, project, each, h);
    timelines.push({ voice: each, ...(await timeChapters(capabilities, root, project, cues, only, narrator)) });
  }
  const [first, second] = timelines;
  if (first === undefined) throw new Error("timeVoices: no timeline");
  if (second === undefined) return first;
  return {
    warnings: twoTimelines(
      { voice: first.voice, warnings: first.warnings },
      { voice: second.voice, warnings: second.warnings },
    ),
    unclear: second.unclear,
  };
}

/** `aula check`: every check, with no frames, on `project` (on its chapters `only`, when given).
 * After the order-pass findings, when there is no error it times the moves on the narrator's
 * clock (`time`, no audio) and prints the timing warnings (narration waits, slow moves, long paragraphs and fast chapters), the
 * same texts as `aula preview`. After the findings, it prints a note
 * for each word of the narration of those chapters whose reading is not clear: a note does not
 * change the result. With `json`, it prints one JSON object in place of the text: the counts, the
 * findings and the notes. */
export async function check(
  capabilities: Capabilities<FsCapability | LogCapability | NarratorCapability>,
  root: string,
  project: ProjectDefinition,
  only: readonly string[],
  json = false,
  given?: Voice,
): Promise<boolean> {
  const chapters = chapterIndexes(project, only);
  const h = host(capabilities, root);
  const checked = checkProject(project, h, chapters);
  const cues = narrationScript(project, checked.texts);
  const voice = runVoice(project, given);
  const timed =
    checked.errors === 0
      ? await timeVoices(capabilities, root, project, cues, chapters, voice)
      : { warnings: [] as Diagnostic[], unclear: null };
  const findings = [...checked.findings, ...timed.warnings];
  const warnings = checked.warnings + timed.warnings.length;
  // The clock builds the unclear lists once; the notes reuse that value (like `cues`).
  const notes = [
    ...wordNotes(cues, chapters, timed.unclear),
    ...(VOICES[voice].family === "aula-voice" ? [] : textVoiceNotes(cues, chapters, voice)),
  ];
  if (json) {
    const { others, errors, open } = checked;
    const result = { name: nameOf(project), errors, warnings, openMoves: open, others, findings, notes };
    capabilities.log.out(JSON.stringify(result, null, 2));
    return errors === 0;
  }
  await printDiagnostics(capabilities, root, findings);
  for (const note of notes) capabilities.log.out(noteLine(note));
  if (notes.length > 0) capabilities.log.out(notesLine(notes));
  printCounts(capabilities, project, { ...checked, findings, warnings });
  return checked.errors === 0;
}

/** The total time of a playlist check, for the summary line on stderr. */
function checkElapsed(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return `${minutes}m ${rest}s`;
}

/** One progress line before a project of a playlist check (stderr). */
function checkProgressLine(index: number, total: number, label: string): string {
  return `checking ${String(index)}/${String(total)} ${label}`;
}

/** The short summary after a playlist check (stderr). */
function checkSummaryLine(passed: number, failed: number, skipped: number, ms: number): string {
  return `${String(passed)} passed, ${String(failed)} failed, ${String(skipped)} skipped, ${checkElapsed(ms)}`;
}

/** One project's captured check: its exit sense and the stdout lines to print in playlist order. */
interface CheckSlot {
  ok: boolean;
  lines: readonly string[];
  skipped: boolean;
}

/** Runs `check` in this process and captures its stdout lines (tests and single-project path). */
async function checkCaptured(
  capabilities: Capabilities<FsCapability | NarratorCapability>,
  cwd: string,
  project: ProjectDefinition,
  only: readonly string[],
  json: boolean,
  voice?: Voice,
): Promise<CheckSlot> {
  const lines: string[] = [];
  // Capture stdout for ordered playlist printing: a fresh log bag, not the parent's.
  const nested = Capabilities.extend(
    capabilities,
    Capabilities.create<LogCapability>({
      log: {
        out: (line) => void lines.push(line),
        write: (text) => void lines.push(text),
        err: () => undefined,
      },
    }),
  );
  return { ok: await check(nested, cwd, project, only, json, voice), lines, skipped: false };
}

/** The check task of check-task.ts. */
const CHECK = nodeTask<typeof checkModule.check>(
  new URL(import.meta.url.endsWith(".ts") ? "check-task.ts" : "check-task.js", import.meta.url),
  "check",
);

/** The check of one project of a playlist on the worker pool. A task whose worker stopped is a
 * failed check with the reason; a pool that failed stops the check of the playlist. */
async function checkTask(pool: Pool, job: checkModule.CheckJob): Promise<CheckSlot> {
  const ran = await attempt(pool.run(CHECK, job));
  if (ran._tag === "Left") return { ok: false, lines: [`error: ${ran.left.message}`], skipped: false };
  return { ...ran.right, skipped: false };
}

/** `aula check <folder>`: finds the projects in `folder` the same way as `aula web` /
 * `aula site`, skips drafts unless `includeDrafts`, loads each project with `loadProject`,
 * prints each result, and is false when any fail. Chapters need a list of one project.
 * A playlist (more than one listed project) prints progress and a short summary on stderr, and
 * checks projects at the same time up to `env.parallelism`. With `pool`, each project of a playlist
 * is a check task on the worker pool (check-task.ts: the engine and the narrator load once for each
 * worker); without `pool` (tests), checks share this process. Results print in playlist order. A
 * check task that fails (its worker stopped) is a failed project; a pool that fails stops the
 * check. */
export async function checkRoot(
  capabilities: Capabilities<ClockCapability | EnvCapability | FsCapability | LogCapability | NarratorCapability>,
  cwd: string,
  folder: string,
  only: readonly string[],
  json = false,
  includeDrafts = false,
  pool?: Pool,
  voice?: Voice,
): Promise<boolean> {
  const tree = nodeTree(capabilities, folder);
  const listed = await projectModules(tree, path.basename(folder));
  if (listed._tag === "Left") throw new Problems(listed.left);
  if (listed.right.length === 0) throw new Error(NO_PROJECT_MESSAGE);

  type Entry = { label: string; projectFolder: string; project: ProjectDefinition };
  const loaded: Entry[] = [];
  for (const mod of listed.right) {
    const projectFolder = mod.module === "index.ts" ? folder : path.join(folder, path.dirname(mod.module));
    const label = mod.module === "index.ts" ? path.basename(folder) : path.dirname(mod.module);
    // Pass chapters only when the root lists one project, so a broken other chapter keeps the
    // "stopped by an error in …" message.
    const project = await loadProject(capabilities, cwd, projectFolder, listed.right.length === 1 ? only : []);
    loaded.push({ label, projectFolder, project });
  }

  const projects: Entry[] = [];
  for (const entry of loaded) {
    if (!(entry.project.draft && !includeDrafts)) projects.push(entry);
  }
  // No project left after drafts: skip the chapter rules and still print progress for a playlist.
  if (projects.length > 0) {
    if (projects.length !== 1 && only.length > 0) {
      throw wrongArgument(
        "aula check takes chapters only when the folder gives one project",
        "pass a project folder, or omit the chapters to check every listed project",
      );
    }
    if (listed.right.length !== 1 && projects.length === 1 && only.length > 0) {
      const entry = projects[0];
      if (entry === undefined) throw new Error("checkRoot: missing project after draft filter");
      entry.project = await loadProject(capabilities, cwd, entry.projectFolder, only);
    }
  }

  // Progress lines only when the root lists more than one project, so a single-project run
  // keeps the same stdout and stderr as before.
  const progress = loaded.length > 1;
  const started = capabilities.clock.now();
  const slots: (CheckSlot | undefined)[] = Array.from({ length: loaded.length });
  let nextPrint = 0;
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let ok = true;

  const flush = (): void => {
    while (nextPrint < loaded.length) {
      const slot = slots[nextPrint];
      if (slot === undefined) break;
      for (const line of slot.lines) capabilities.log.out(line);
      if (slot.skipped) skipped += 1;
      else if (slot.ok) passed += 1;
      else {
        failed += 1;
        ok = false;
      }
      nextPrint += 1;
    }
  };

  const jobs = loaded.map((entry, index) => ({ entry, index }));
  // One project, or a playlist on one CPU: keep the in-process path (one engine). A playlist on
  // more CPUs gives its projects to the worker pool, so each core can work.
  const limit = progress ? Math.max(1, capabilities.env.parallelism) : 1;
  const tasks = progress && limit > 1 ? pool : undefined;
  await parallel(jobs, limit, async ({ entry, index }) => {
    // Print progress before the await so start order stays playlist order on one thread.
    if (progress) capabilities.log.err(checkProgressLine(index + 1, loaded.length, entry.label));
    if (entry.project.draft && !includeDrafts) {
      slots[index] = { ok: true, lines: [draftSkipMessage(entry.label)], skipped: true };
      flush();
      return;
    }
    const slot: CheckSlot =
      tasks === undefined
        ? await checkCaptured(capabilities, cwd, entry.project, only, json, voice)
        : await checkTask(tasks, {
            cwd,
            projectFolder: entry.projectFolder,
            json,
            includeDrafts: entry.project.draft,
            ...(voice === undefined ? {} : { voice }),
          });
    slots[index] = slot;
    flush();
  });

  // Two projects of the check with the same music bed: a warning, not an error.
  const beds = musicCollisions(projects, host(capabilities, cwd));
  if (beds.length > 0) await printDiagnostics(capabilities, cwd, beds);
  if (progress) {
    capabilities.log.err(checkSummaryLine(passed, failed, skipped, capabilities.clock.now() - started));
  }
  return ok;
}

/** `aula script`: the review script for people: each chapter with its length, each spoken beat
 * and what is on screen, on the narrator's clock (the same as `timeline`). */
export async function script(
  capabilities: Capabilities<FsCapability | LogCapability | NarratorCapability>,
  root: string,
  project: ProjectDefinition,
  only: readonly string[],
  given?: Voice,
): Promise<boolean> {
  const h = host(capabilities, root);
  const narrator = await projectNarrator(capabilities.narrator, project, runVoice(project, given), h);
  capabilities.log.write(await scriptView(project, h, narrator, only));
  return true;
}

/** `aula timeline`: the storyboard header, then the metaphor and the camera mode of each chapter
 * (all when none is given) and each of its says and moves with its line, its second and its note,
 * on the narrator's clock with the waits of the narration, and the pace of each chapter and of the
 * video. With `json`, only the camera mode and the pace, as one JSON object. */
export async function timeline(
  capabilities: Capabilities<FsCapability | LogCapability | NarratorCapability>,
  root: string,
  project: ProjectDefinition,
  only: readonly string[],
  json = false,
  given?: Voice,
): Promise<boolean> {
  const h = host(capabilities, root);
  const narrator = await projectNarrator(capabilities.narrator, project, runVoice(project, given), h);
  capabilities.log.write(await timelineView(project, h, narrator, only, json));
  return true;
}

/** `aula preview`: checks the chapters (all, or the given ones), then draws them on the
 * narrator's clock into `<folder>/<chapter>/` (or `<chapter>-L<line>/`, the frames of that
 * paragraph): one still for each move with `moves.md`, motion stills every 0.5 seconds, and
 * contact sheets. The pictures are the frames of the scene that the engine gives. It prints the
 * timing warnings (the narration waits, the slow moves, the long paragraphs and the fast
 * chapters), and the paths it wrote. */
export async function preview(
  capabilities: Capabilities<Draw>,
  root: string,
  project: ProjectDefinition,
  folder: string,
  given: readonly string[],
  voice?: Voice,
): Promise<boolean> {
  const targets = previewTargets(project, given);
  const only = targetChapters(targets, given);
  const checked = checkProject(project, host(capabilities, root), only);
  await printChecked(capabilities, root, project, checked);
  // Only an error of the chapters that it draws stops the preview.
  if (checked.errors > 0) return false;
  const all = checked.texts;
  const jobs = previewJobs(targets, all).map((job) => ({
    ...job,
    out: path.join(folder, job.base),
    written: [] as string[],
  }));
  return withWork(capabilities, async (work) => {
    const stopped: Diagnostic[] = [];
    const waits: Diagnostic[] = [];
    const narrator = await projectNarrator(
      capabilities.narrator,
      project,
      runVoice(project, voice),
      host(capabilities, root),
    );
    const n = await clock(narrator, narrationScript(project, all), only, chapterNames(project));
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    await parallel(jobs, capabilities.env.parallelism, async (job) => {
      const scene = path.join(work, `${job.base}.scene`);
      const drawn = await drawChapter(capabilities, root, project, job.index, narrationAt(n, job.index), scene);
      if (!drawn.ok) {
        stopped.push(...drawn.findings);
        return;
      }
      waits.push(...drawn.findings.filter((d) => !isError(d)));
      const { out } = job;
      // The narration with its waits: the frames of the moves and paragraphs.
      const { window, stills } = pictureStills(drawn.narration, job, drawn.frames, drawn.moves, drawn.embeds);
      const groups = onDisk(capabilities, root, pictureGroups(window, stills));
      const sheets = await capabilities.render.pictures({ scene, out, groups });
      await capabilities.fs.mkdir(out, { recursive: true });
      const moves =
        job.text === null
          ? "title card\n"
          : movesMarkdown(
              timedChapter(
                job.index,
                job.name,
                job.text,
                project.chapters[job.index - 1]?.camera ?? "off",
                drawn.narration,
                drawn.moves,
              ),
            );
      await capabilities.fs.writeFile(path.join(out, "moves.md"), moves);
      job.written.push(path.join(out, "moves.md"), ...sheets);
    });
    if (stopped.length) {
      await printDiagnostics(capabilities, root, stopped);
      return false;
    }
    await printDiagnostics(capabilities, root, waits);
    for (const line of jobs.flatMap((job) => job.written)) capabilities.log.out(line);
    return true;
  });
}

/** `aula export`: checks (it stops on an error or an open move), narrates the script with
 * the narrator, draws every chapter on the narration, in parallel, at 1280×720 and 60 fps, puts the
 * waits of the narration into its audio, and writes `file`: one H.264 and AAC MP4 file with the
 * captions as a `mov_text` subtitle track in the language of the voice (`VOICES`). With
 * `srt`, it also writes the same captions to that path as an SRT file. It keeps no narration. */
export async function exportVideo(
  capabilities: Capabilities<Draw | MusicCapability | NarratorCapability | SpawnCapability>,
  root: string,
  project: ProjectDefinition,
  file: string,
  srt?: string,
  given?: Voice,
): Promise<boolean> {
  const names = chapterNames(project);
  const voice = runVoice(project, given);
  const language = iso639Code(VOICES[voice].language);
  const checked = exportCheck(project, host(capabilities, root));
  await printChecked(capabilities, root, project, checked);
  if (checked.errors > 0) {
    capabilities.log.out(`export ${nameOf(project)}: stopped at check: fix the errors above`);
    return false;
  }
  // Before the narration, which takes minutes.
  await ffmpeg(capabilities, ["-version"]);

  return withWork(capabilities, async (work) => {
    const audio = path.join(work, "narration.wav");
    const cues = narrationScript(project, checked.texts);
    const narrator = await projectNarrator(capabilities.narrator, project, voice, host(capabilities, root));
    const narrated = await narrate(capabilities, narrator, cues);
    const scenes = names.map((name) => path.join(work, `${name}.scene`));
    const drawn: Drawn[] = [];
    const problems: Diagnostic[] = [];
    let done = 0;
    await parallel(
      names.map((_, index) => index),
      capabilities.env.parallelism,
      async (index) => {
        const narration = narrated[index]?.narration;
        if (narration === undefined) throw new Error(`no narration of chapter ${String(index)}`);
        const chapter = await drawChapter(capabilities, root, project, index, narration, scenes[index] ?? "");
        drawn[index] = chapter;
        if (!chapter.ok) problems.push(...chapter.findings);
        done += 1;
        capabilities.log.out(
          `[${String(done)}/${String(names.length)}] ${names[index] ?? ""}: ${chapter.ok ? "drawn" : "FAILED"}`,
        );
      },
    );
    if (problems.length) {
      await printDiagnostics(capabilities, root, problems);
      return false;
    }
    // The audio: each chapter mixed by the engine, with the waits of its narration and its music.
    const { samples, sampleRate } = await videoAudio(capabilities, project, narrated, drawn);
    await capabilities.fs.writeFile(audio, wav(samples, sampleRate));
    capabilities.log.out(`Narrated ${(samples.length / sampleRate / 60).toFixed(1)} minutes`);
    const plan = clipPlan(
      drawn.map((d) => d.narration),
      VIDEO.fps,
    );
    const clips = names.map((name) => path.join(work, `${name}.mp4`));
    await parallel(
      names.map((_, index) => index),
      capabilities.env.parallelism,
      async (index) => {
        const clip = plan.clips[index] ?? { from: 0, frames: 0 };
        await capabilities.render.clip({ scene: scenes[index] ?? "", out: clips[index] ?? "", ...clip });
      },
    );
    await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
    const placed = await placedClips(
      capabilities,
      root,
      overlayPlan(
        drawn.map((d) => d.narration),
        drawn.map((d) => d.embeds),
      ),
    );
    const background = (project.theme ?? m.theme).background;
    const captions = srtText(scriptSubtitles(drawn.map((d) => d.narration)));
    await assemble(capabilities, {
      work,
      clips,
      audio,
      seconds: plan.seconds,
      out: file,
      placed,
      background,
      captions,
      language,
    });
    capabilities.log.out(file);
    if (srt !== undefined) {
      await capabilities.fs.mkdir(path.dirname(srt), { recursive: true });
      await capabilities.fs.writeFile(srt, captions, "utf8");
      capabilities.log.out(srt);
    }
    return true;
  });
}

/** The audio of a video (`exportAudio`): each chapter's narration with its waits and the music
 * bed of `project`, mixed by the engine, and the chapters joined. */
async function videoAudio(
  capabilities: Capabilities<LogCapability | MusicCapability>,
  project: ProjectDefinition,
  narrated: readonly NarratedChapter[],
  drawn: readonly Drawn[],
): Promise<{ samples: Float32Array<ArrayBuffer>; sampleRate: number }> {
  const chapters = drawn.map((d, i) => {
    const chapter = narrated[i];
    if (!chapter) throw new Error(`no narration of chapter ${String(i)}`);
    return { narrated: chapter, waits: d.waits, embeds: d.embeds };
  });
  if (project.music === false) return exportAudio(null, chapters);
  const files = pickBed(project.music.seed);
  const bed = loadMusicBed(await capabilities.music(files));
  capabilities.log.out(`Music: ${bedName(files)} (seed ${JSON.stringify(project.music.seed)})`);
  return exportAudio(bed, chapters);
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
  const home = folderOf(project);
  const root = path.parse(home).root;
  const folder = path.relative(root, home).split(path.sep).join("/");
  await using bundler = createNodeBundler();
  const files = await projectFiles(capabilities, bundler, root, folder);
  const entries = new Map<string, Uint8Array>();
  for (const [at, from] of files)
    entries.set(at, new Uint8Array(await capabilities.fs.readFile(path.join(root, from))));
  const zip = zipBytes(entries);
  await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
  await capabilities.fs.writeFile(file, zip);
  capabilities.log.out(`${file}: ${String(files.size)} files, ${String(Math.ceil(zip.length / 1024))} kB`);
  return true;
}

/** `aula tokens`: for each JSON line of `lines` (`{"id"?, "text"}`), one JSON line with the id and
 * the token ids of each model run of the text (`{"id"?, "batches": [{"phonemes", "ids"}]}`), as
 * the narration makes them. Blank lines are skipped. A line that is not valid stops the command. */
export async function tokens(
  capabilities: Capabilities<LogCapability>,
  tokensOf: (text: string) => Promise<TokenBatch[]>,
  lines: AsyncIterable<string>,
): Promise<boolean> {
  let number = 0;
  for await (const line of lines) {
    number += 1;
    if (!line.trim()) continue;
    const parsed = Parsers.TokensLine.safeParse(JSON.parse(line));
    if (!parsed.success) throw wrongArgument(`stdin line ${String(number)}: expected {"id"?: string, "text": string}`);
    const { id, text } = parsed.data;
    capabilities.log.out(JSON.stringify({ ...(id === undefined ? {} : { id }), batches: await tokensOf(text) }));
  }
  return true;
}

/** Throws when `aula tokens` has arguments: it takes none. */
export function tokensArgs(positional: readonly string[]): void {
  if (positional.length > 0) throw wrongArgument("aula tokens takes no arguments", "run `aula help` for the usage");
}
