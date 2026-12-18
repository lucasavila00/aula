// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them). A failure that stops a command is thrown where it happens (Problems or an
// error) and goes up to the CLI entry, which prints it. Warnings do not change the result, except
// in `check` with the warnings-are-errors mode (#1409), where each warning becomes an error.
//
// The commands take the project that the CLI entry loaded, call the project operations of
// aula-video and print their results. `check` first runs the order pass (no clock), then
// times the moves on the predicted clock (#1362, #1384: the duration predictor of aula-voice
// alone, with no sound) with `lint: true`, so it prints the same kind of timing warnings as
// `aula timeline`. `timeline` and `preview` time the cues on the same predicted clock, and
// `preview` draws on it; `export` draws on the narration. Work files (the scene files) go to a
// temporary folder that the command removes. A result goes to the path that the command takes.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import {
  type LazyVideo,
  resolveChapters,
  m,
  noticeBand,
  noticeText,
  renderChapter,
  videoRun,
  recommendedVoice,
  type ResolvedVideo,
  catalogVoice,
  nonCommercial,
  VOICE_NOTICE,
} from "@beff/aula";
import {
  chapterNames,
  type EngineClient,
  Problems,
  narrationScript,
  type DrawnTimeline,
  type Sheet,
  type Narration,
  type TimedVideo,
  asErrors,
  fault,
  Lazy,
  type CaptionsMode,
  type Diagnostic,
  type Either,
  type ExportClip,
  isError,
  wrongArgument,
  diagnosticsOf,
  parseJson,
  type TokenBatch,
  videoTimeline as timedVideo,
  type TexCapability,
  type VideoFormat,
  type Host,
  planned,
  type AssetsCapability,
  type RunStorageCapability,
  getCatalogMemoized,
  getEngineMemoized,
  getTaggerMemoized,
} from "aula-engine";
import { loadMusicBed, musicStems, pickBed, seriesChecks } from "aula-music";
import { type NarratedChapter, projectNarrator, type NarratorCapability } from "aula-voice";
import {
  checkTimed,
  clock,
  checkModel,
  exportAudio,
  narrationAt,
  orderCheck,
  targetChapters,
  texts,
  type VideoTimeline,
  videoTimeline,
} from "aula-video";
import { PoolFailure, thumbnailModule, thumbnailScene } from "aula-project";
import { stillPng } from "./still-png.ts";
import { diskPath, type SpawnCapability } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import type { EnvCapability, ThreadCapability } from "./capabilities.ts";

import { duration, ffmpeg, hasAudio } from "./media.ts";
import { narrate } from "./narrate.ts";
import { renderClip, renderPictures } from "./render.ts";
import { Parsers } from "./parsers.ts";
import { findingsJson, printDiagnostics } from "./problems.ts";

import { tempFolder } from "./temp.ts";
import { host, rootHost } from "./video.ts";
import { rootPartFindingsOf, withRoot } from "./workspace-load.ts";

/** The capabilities of the commands that draw frames. */
type Draw =
  | ClockCapability
  | AssetsCapability
  | EnvCapability
  | FsCapability
  | LogCapability
  | NarratorCapability
  | RunStorageCapability
  | TexCapability
  | ThreadCapability;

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
    for (let item = items[next++]; item != null; item = items[next++]) await task(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** What a chapter draw reports: `ok` is false when errors stopped it. */
type Drawn =
  | {
      ok: true;
      /** The timing warnings: the narration waits, the slow moves, the long paragraphs and the fast chapters. */
      findings: Diagnostic[];
      /** The timeline of the chapter. */
      timeline: DrawnTimeline;
    }
  | {
      ok: false;
      /** The problems that stopped it. */
      findings: Diagnostic[];
    };

/** Draws chapter `index` against its `narration`, and writes its scene file to `scene`. An
 * open move runs as a hold. The callers report the problems that stopped it, and go on. */
async function drawChapter(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  index: number,
  narration: Narration,
  scene: string,
  files?: Host | null | undefined,
): Promise<Drawn> {
  const engine = await getEngineMemoized(capabilities);
  await using run = await videoRun(capabilities);
  const built = renderChapter(project, index, {
    host: files ?? rootHost(capabilities, engine, root, folder),
    narration,
  });
  if (!built.ok || built.value == null) return { ok: false, findings: built.diagnostics };
  await capabilities.fs.writeFile(scene, built.value.scene);
  return { ok: true, findings: built.diagnostics, timeline: built.value.timeline };
}

/** The files of the clips of `video` on the disk (their paths are from `root`, the root of the
 * run, as the host names them), and whether ffmpeg finds sound in each. */
function clipFiles(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  root: string,
  video: TimedVideo,
): Promise<ExportClip[]> {
  return Promise.all(
    video.chapters
      .flatMap((chapter) => chapter.clips)
      .map(async (clip) => {
        const file = diskPath(capabilities, root, clip.path);
        const heard = await hasAudio(capabilities, file);
        return clip.image == null
          ? { file, heard }
          : { file, picture: diskPath(capabilities, root, clip.image), heard };
      }),
  );
}

/** `sheets` with the pictures of their `embed` stills as files on the disk (their paths are from
 * `root`, the root of the run). */
const onDisk = (capabilities: Capabilities<FsCapability>, root: string, sheets: readonly Sheet[]): Sheet[] =>
  sheets.map((sheet) => ({
    ...sheet,
    tiles: sheet.tiles.map((tile) => {
      const { embed } = tile;
      if (embed?.picture == null) return tile;
      return { ...tile, embed: { ...embed, picture: diskPath(capabilities, root, embed.picture) } };
    }),
  }));

/** The counts of a check. */
interface Counts {
  name: string;
  errors: number;
  warnings: number;
  openMoves: number;
}

/** Prints the count line. */
function printCounts(capabilities: Capabilities<LogCapability>, engine: EngineClient, counts: Counts): void {
  capabilities.log.out(engine.engine.countLine(counts.name, counts.errors, counts.warnings, counts.openMoves));
}

/** The model of `project` for the targets `given` (`<chapter>` or `<chapter>:<line>`; every
 * chapter when none), with the cues timed only with aula-voice's durations (#1384). The narrator
 * of the theme is not read. */
async function modelOf(
  capabilities: Capabilities<
    AssetsCapability | ClockCapability | FsCapability | RunStorageCapability | NarratorCapability | TexCapability
  >,
  root: string,
  folder: string,
  project: ResolvedVideo,
  given: readonly string[],
  files?: Host | null | undefined,
): Promise<VideoTimeline> {
  const engine = await getEngineMemoized(capabilities);
  await using run = await videoRun(capabilities);
  return await videoTimeline(
    capabilities,
    project,
    files ?? rootHost(capabilities, engine, root, folder),
    given,
    () => capabilities.clock.pause(),
    [],
    false,
    false,
  );
}

/** `aula check`: every check, with no frames, on `project` (on its chapters `only`, when given):
 * the order pass, and with no error the timing on the predicted clock (#1362, #1384: the duration
 * predictor of aula-voice alone, whatever the voice of the run) with its warnings (narration
 * waits, slow moves, long paragraphs and fast chapters). After the findings, it prints a note for
 * each word of the narration of those chapters whose reading is not clear: a note does not change
 * the result. With `json`, it prints one JSON object in place of the text: the counts, the findings
 * and the notes. When the `warningsAreErrors` of the root's `aula.json` is true (#1409, #1652), each warning
 * of the model becomes an error here — this one funnel for the text, the JSON and the exit code —
 * after every pass has run; `timeline`, `preview` and `export` do not take this form. `parts`
 * has the diagnostics of the lazy parts, which the caller runs (ADR 16). */
export async function check(
  capabilities: Capabilities<CheckCapability | LogCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  only: readonly string[],
  json: boolean,
  parts: readonly Diagnostic[],
  files?: Host | null | undefined,
): Promise<boolean> {
  const { ok, lines } = await checkLines(capabilities, root, folder, project, only, json, parts, false, files);
  for (const line of lines) capabilities.log.out(line);
  return ok;
}

/** What `check` uses, besides the log. */
type CheckCapability =
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | NarratorCapability
  | RunStorageCapability
  | TexCapability;

/** `check`, with the lines that it prints in place of printing them: `ok` is false when it found
 * an error. A series check prints the lines of each video when its check ends. With
 * `openMovesAreErrors` (`aula export`), each open move is an error. */
async function checkLines(
  capabilities: Capabilities<CheckCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  only: readonly string[],
  json: boolean,
  parts: readonly Diagnostic[],
  openMovesAreErrors: boolean,
  files?: Host | null | undefined,
): Promise<{ ok: boolean; lines: string[] }> {
  const engine = await getEngineMemoized(capabilities);
  await using run = await videoRun(capabilities);
  const model = await checkModel(
    capabilities,
    project,
    files ?? rootHost(capabilities, engine, root, folder),
    only,
    () => capabilities.clock.pause(),
    parts,
    openMovesAreErrors,
  );
  const ok = model.errors === 0;
  if (json) return { ok, lines: [engine.engine.checkJson(model).trimEnd()] };
  const lines: string[] = [];
  await printDiagnostics(capabilities, root, engine.engine.checkFindings(model), (text) => void lines.push(text));
  lines.push(...engine.engine.checkText(model).trimEnd().split("\n"));
  return { ok, lines };
}

/** One project's captured check: its exit sense and the stdout lines to print when it finishes. */
interface CheckSlot {
  ok: boolean;
  lines: readonly string[];
  skipped: boolean;
}

/** A video `name` of a series whose check stopped with `error` (a cue that failed): a failed
 * check, with the diagnostics of the error as its lines (with `json`, one JSON object). */
async function failedCheck(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  cwd: string,
  name: string,
  json: boolean,
  error: Error,
  files?: Host | null | undefined,
): Promise<CheckSlot> {
  const engine = await getEngineMemoized(capabilities);
  const diagnostics = diagnosticsOf(engine, error, files ?? host(capabilities, engine, cwd));
  if (json) return { ok: false, lines: [await findingsJson(capabilities, name, diagnostics)], skipped: false };
  const text: string[] = [];
  await printDiagnostics(capabilities, cwd, diagnostics, (part) => text.push(part.trimEnd()));
  return { ok: false, lines: (text.length > 0 ? text.join("\n") : error.message).split("\n"), skipped: false };
}

/** `aula check`: checks the videos of the entry module of the root `folder` (a video, or a series in
 * the order of its `videos`), skips drafts unless `includeDrafts`, prints each result, and is
 * false when any fail. Chapters need one video: the root gives one, or `videoId` (`--video <id>`)
 * picks one of its series, as the engine's `runVideos` picks it for `timeline`, `preview` and `export`; the
 * picked video is the one `resolveVideos` derived from the series module, so the theme parts of the series
 * apply to it. With no `videoId`, it checks every video of a
 * series, and takes no chapters. A series of more than one video prints progress
 * and a short summary on stderr. All the videos run `check` in this process at the same time, and
 * each cue is one task of the pool: the queue of the pool is the only limit (ADR 02, rule 3).
 * In a series a cue that fails fails only its video, and the other videos give their results. A pool that fails stops the check. Each result
 * prints as its video finishes (a draft's skip line at once), headed on stderr by its
 * `checked N/M <id>, <time>` line (or `skipped ...` for a draft), so a finished video is never
 * hidden behind an earlier one that is still running. With `site` (the checks of `aula site`), it
 * draws no thumbnail: the page draws them. */
export async function checkRoot(
  capabilities: Capabilities<
    | AssetsCapability
    | ClockCapability
    | NarratorCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | TexCapability
  >,
  cwd: string,
  folder: string,
  only: readonly string[],
  json: boolean,
  includeDrafts: boolean,
  videoId?: string | null | undefined,
  site?: boolean | null | undefined,
): Promise<boolean> {
  const found = await withRoot(
    capabilities,
    cwd,
    folder,
    includeDrafts,
    {
      rules: true,
      voice: recommendedVoice,
      notice: undefined,
      folderLabel: path.relative(cwd, folder) || ".",
    },
    async (built): Promise<Either<Diagnostic[], boolean>> => {
      const engine = await getEngineMemoized(capabilities);
      const listed = built.workspace.videos;
      // The videos of the check (the engine's `runVideos`): with `--video <id>` only that one, as
      // the commands of one video pick theirs; a draft is skipped with its line unless
      // `includeDrafts`.
      const loaded = planned(engine, () =>
        engine.engine.runVideos(
          {
            command: "check",
            entry: path.relative(cwd, built.declared.entry),
            series: built.workspace.root !== "video",
            ...(videoId == null ? {} : { only: videoId }),
            includeDrafts,
            one: only.length > 0,
          },
          listed.map((video) => ({ id: video.id, draft: video.draft ?? false })),
        ),
      ).map(({ id, skip }) => ({
        label: id,
        skip,
        video: listed.find((video) => video.id === id) ?? fault(`no listed video ${id}`),
      }));
      const projects = loaded.filter((each) => each.skip == null);

      // Progress lines only when the root lists more than one project, so a single-project run
      // keeps the same stdout and stderr as before.
      const progress = loaded.length > 1;
      const started = capabilities.clock.now();
      let passed = 0;
      let failed = 0;
      let skipped = 0;
      let ok = true;

      // Print a finished project's lines at once, in completion order: its own lines stay
      // together, and a draft prints its skip line as soon as it resolves instead of waiting for
      // earlier videos. The tally only counts, so the order of publishing does not change the
      // summary or the result.
      const publish = (slot: CheckSlot, index: number, label: string, projectStarted: number): void => {
        if (progress) {
          const elapsed = capabilities.clock.now() - projectStarted;
          capabilities.log.err(
            engine.engine.checkDoneLine(index + 1, loaded.length, label, slot.skipped, elapsed / 1000),
          );
        }
        for (const line of slot.lines) capabilities.log.out(line);
        if (slot.skipped) skipped += 1;
        else if (slot.ok) passed += 1;
        else {
          failed += 1;
          ok = false;
        }
      };

      // The chapters of a video load one time, when its check starts (a keyed lazy, ADR 17).
      await using lazies = Lazy.scope();
      const chapters = lazies.keyed(async (id: string): Promise<Either<Error, ResolvedVideo>> => {
        const video = projects.find((each) => each.video.id === id)?.video ?? fault(`no checked video ${id}`);
        try {
          const targets = await targetChapters(capabilities, video, only, false);
          return { _tag: "Right", right: await resolveChapters(video, targets) };
        } catch (error: unknown) {
          if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
          return { _tag: "Left", left: error };
        }
      });
      // A check of whole videos reads the lazy parts from the bundle of the root, as `aula site`
      // does (ADR 16): the one bundle of the root. `aula check` also draws each thumbnail, so it
      // finds a thumbnail that throws; the checks of `aula site` (`site`) draw none: the page draws
      // them. A video whose chapters do not resolve fails in its own check.
      const parts =
        only.length > 0
          ? new Map<string, Diagnostic[]>()
          : await rootPartFindingsOf(
              capabilities,
              built,
              projects.map((each) => each.video.id),
              site !== true,
            );
      const checkOne = async (video: LazyVideo): Promise<CheckSlot> => {
        const chapterLoad = await chapters(video.id);
        let checked: Either<Error, CheckSlot>;
        if (chapterLoad._tag === "Left") {
          checked = chapterLoad;
        } else {
          try {
            const lines = await checkLines(
              capabilities,
              cwd,
              folder,
              chapterLoad.right,
              only,
              json,
              parts.get(chapterLoad.right.id) ?? [],
              false,
              built.host,
            );
            checked = { _tag: "Right", right: { ...lines, skipped: false } };
          } catch (error: unknown) {
            if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
            checked = { _tag: "Left", left: error };
          }
        }
        // One video: its error goes up as it is.
        if (!progress) {
          if (checked._tag === "Left") throw checked.left;
          return checked.right;
        }
        // A failure of the pool itself goes up.
        return checked._tag === "Right"
          ? checked.right
          : await failedCheck(capabilities, cwd, video.id, json, checked.left, built.host);
      };

      // Every video starts now, in the order of the series, so its cues go into the queue of the
      // pool in that order.
      await Promise.all(
        loaded.map(async (entry, index) => {
          const projectStarted = capabilities.clock.now();
          if (progress) capabilities.log.err(engine.engine.checkProgressLine(index + 1, loaded.length, entry.label));
          const slot: CheckSlot =
            entry.skip == null ? await checkOne(entry.video) : { ok: true, lines: [entry.skip], skipped: true };
          publish(slot, index, entry.label, projectStarted);
        }),
      );

      // The series hooks of the rules: one call with every video of the check (two videos with
      // the same music bed). An error of a rule fails the check. A series finding is one finding
      // for the whole folder, not for one video: with the warnings-are-errors mode of the root's
      // aula.json (#1409, #1652), its warnings become errors here too, as in `check`.
      // Every chapter module is imported now.
      await using run = await videoRun(capabilities);
      const checkedSeries = seriesChecks(
        engine,
        projects.map((each) => each.video),
        built.host,
      );
      const series = built.declared.warningsAreErrors ? asErrors(checkedSeries) : checkedSeries;
      if (series.length > 0 && json) {
        capabilities.log.out(await findingsJson(capabilities, path.basename(folder), series));
      } else if (series.length > 0) {
        await printDiagnostics(capabilities, cwd, series, (text) => capabilities.log.out(text));
      }
      if (series.some((d) => d.severity === "error")) ok = false;
      if (progress) {
        const seconds = (capabilities.clock.now() - started) / 1000;
        capabilities.log.err(engine.engine.checkSummaryLine(passed, failed, skipped, seconds));
      }
      return { _tag: "Right", right: ok };
    },
  );
  if (found._tag === "Left") throw new Problems(found.left);
  return found.right;
}

/** `aula timeline`: the one text view of a video, for the agent that makes it: the storyboard
 * header, then each chapter (all when none is given; `<chapter>:<line>` gives only the items of the
 * paragraph of that line) with its metaphor, its camera mode and each of its items (paragraph,
 * `say`, move and `embed`) with its line, its second on the narrator's clock and its note, each
 * finding of `aula check` under its item, the notes, the pace of each chapter and of the video, and
 * the count line of `check`. With `json`, the model, as one JSON object. False when its chapters
 * have an error. */
export async function timeline(
  capabilities: Capabilities<
    | AssetsCapability
    | ClockCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | TexCapability
  >,
  root: string,
  folder: string,
  project: ResolvedVideo,
  given: readonly string[],
  json: boolean,
  files?: Host | null | undefined,
): Promise<boolean> {
  const model = await modelOf(capabilities, root, folder, project, given, files);
  const { engine } = await getEngineMemoized(capabilities);
  capabilities.log.write(json ? engine.timelineJson(model) : engine.timelineText(model));
  return model.errors === 0;
}

/** `aula preview`: checks the chapters (all, or the given ones) with the order pass, then draws
 * them on the narrator's clock into `<out>/<chapter>/` (or `<chapter>-L<line>/`, the frames of
 * that paragraph): one still for each move, motion stills every 0.5 seconds, and contact sheets.
 * The pictures are the frames of the scene that the engine gives. It writes only PNG files. It
 * prints the errors that stop it, or the paths of the contact sheets; then the count line, as
 * `aula check` prints it: `aula timeline` shows each finding under its item. With `noGuides` the
 * stills leave out the dashed guide of the safe area, so each still is the frame as the player
 * and the export show it. */
export async function preview(
  capabilities: Capabilities<Draw>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  out: string,
  given: readonly string[],
  noGuides: boolean,
  hostFiles?: Host | null | undefined,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const plan = planned(engine, () => engine.engine.runTargets(chapterNames(project), [...given], true));
  if (plan.targets.length === 0) return previewThumbnail(capabilities, root, folder, project, out, hostFiles);
  const only = plan.chapters == null ? null : [...plan.chapters];
  const files = hostFiles ?? rootHost(capabilities, engine, root, folder);
  // The cues go to the narrator during the order pass.
  await using run = await videoRun(capabilities);
  const { defaultVoice } = await getCatalogMemoized(capabilities);
  const { checked, timed: n } = await checkTimed(
    capabilities,
    project,
    files,
    only,
    () => capabilities.clock.pause(),
    async (cues) => clock(capabilities, await projectNarrator(capabilities, project, defaultVoice, files), cues, only),
    // The thumbnail is drawn last, from its module (`previewThumbnail`).
    [],
  );
  // Only an error of the chapters that it draws stops the preview (and then there is no clock).
  if (checked.failed || n == null) {
    const found = await orderCheck(capabilities, project, checked, new Map());
    await printDiagnostics(capabilities, root, found.findings.filter(isError), (text) => capabilities.log.out(text));
    printCounts(capabilities, engine, { name: project.id, ...found });
    return false;
  }
  const all = checked.texts;
  // The cue of the paragraph of a `<chapter>:<line>` target (the title card has none).
  const jobs = plan.targets.map((target) => {
    const text = target.chapter === 0 ? null : (all[target.chapter - 1] ?? fault(`no text of chapter ${target.name}`));
    const { line } = target;
    const cue =
      text == null || line == null
        ? undefined
        : planned(engine, () => engine.engine.paragraphCue(text, target.name, line));
    return { ...target, cue, out: path.join(out, target.folder), written: [] as string[] };
  });
  return withWork(capabilities, async (work) => {
    // What the drawing of each chapter found: the engine joins it with the order pass.
    const timing = new Map<number, Diagnostic[]>();
    let stopped = false;
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    await parallel(jobs, capabilities.env.cores, async (job) => {
      const scene = path.join(work, `${job.folder}.scene`);
      const drawn = await drawChapter(
        capabilities,
        root,
        folder,
        project,
        job.chapter,
        narrationAt(n, job.chapter),
        scene,
        files,
      );
      timing.set(job.chapter, [...(timing.get(job.chapter) ?? []), ...drawn.findings]);
      if (!drawn.ok) {
        stopped = true;
        return;
      }
      // One task for each contact sheet, so that the idle workers of the pool draw too.
      const pages = onDisk(capabilities, root, engine.engine.previewPlan(drawn.timeline, job.cue));
      job.written.push(
        ...(await Promise.all(
          pages.map((page) =>
            renderPictures(capabilities, {
              scene,
              out: job.out,
              page,
              guides: !noGuides,
              noticeBand: noticeBand(project.theme),
            }),
          ),
        )),
      );
    });
    const found = await orderCheck(capabilities, project, checked, timing);
    if (stopped) {
      await printDiagnostics(capabilities, root, found.findings.filter(isError), (text) => capabilities.log.out(text));
      printCounts(capabilities, engine, { name: project.id, ...found });
      return false;
    }
    for (const line of jobs.flatMap((job) => job.written)) capabilities.log.out(line);
    printCounts(capabilities, engine, { name: project.id, ...found });
    return plan.thumbnail ? previewThumbnail(capabilities, root, folder, project, out, files) : true;
  });
}

/** The scene of the thumbnail of `project`: its thunk imports its module in Node, and the module
 * draws one frame. A Left has the diagnostics. */
async function nativeThumbnail(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  files?: Host | null | undefined,
): Promise<Either<Diagnostic[], Uint8Array<ArrayBuffer>>> {
  const engine = await getEngineMemoized(capabilities);
  const hostFiles = files ?? rootHost(capabilities, engine, root, folder);
  const module = await thumbnailModule(engine, project, hostFiles);
  if (module._tag === "Left") return module;
  await using run = await videoRun(capabilities);
  return thumbnailScene(project, module.right, hostFiles);
}

/** `aula preview <out> thumbnail`: draws the thumbnail of the video into
 * `<out>/thumbnail.png` and prints its path, or prints its errors. */
async function previewThumbnail(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability | TexCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  out: string,
  files?: Host | null | undefined,
): Promise<boolean> {
  const drawn = await nativeThumbnail(capabilities, root, folder, project, files);
  if (drawn._tag === "Left") {
    await printDiagnostics(capabilities, root, drawn.left.filter(isError), (text) => capabilities.log.out(text));
    return false;
  }
  const file = path.join(out, "thumbnail.png");
  await capabilities.fs.mkdir(out, { recursive: true });
  await capabilities.fs.writeFile(file, stillPng(drawn.right));
  capabilities.log.out(file);
  return true;
}

/** `aula export`: runs `aula check` on the video first, with each open move an error (`check`:
 * it stops on an error, ADR 10), then narrates the script with the narrator, draws every chapter on the narration, in parallel, at the size and rate of
 * `format` (the engine's `exportFormat`), puts the waits of the narration into its
 * audio, and writes `file`: one H.264 and AAC MP4 file. Its captions (`captions`): `"picture"`
 * draws them in the picture, in the style of `theme.captions` (with `theme.captions.on` false,
 * as `"track"`); `"track"` gives a clean picture and a `mov_text` subtitle track in the language
 * of the video (`project.language`); `"srt"` a clean picture and an SRT file next to `file`
 * (its name with `.srt` in place of `.mp4`); `"off"` none. It keeps no narration. The voice is the narrator of the
 * resolved theme, the run's `--voice` when given, and the notice is the resolved notice (with
 * `--notice`, and the voice notice first for a non-commercial voice). The engine's `exportPlan`
 * gives the files and the ffmpeg arguments; the file has the notice in its `comment` and
 * `copyright` tags. */
export async function exportVideo(
  capabilities: Capabilities<Draw | NarratorCapability | SpawnCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  file: string,
  format: VideoFormat,
  captions: CaptionsMode,
  hostFiles?: Host | null | undefined,
): Promise<boolean> {
  const voice = project.theme.narration.narrator;
  const engine = await getEngineMemoized(capabilities);
  if (nonCommercial(catalogVoice(engine.site.catalog(), voice))) capabilities.log.out(VOICE_NOTICE);
  const names = chapterNames(project);
  const files = hostFiles ?? rootHost(capabilities, engine, root, folder);
  // The checks of `aula check` first: an error means no output (ADR 10). Warnings print, and do
  // not stop it.
  // An open move is an error too: a video has no hold for a move that is not written.
  const thumbnail = await nativeThumbnail(capabilities, root, folder, project, files);
  const parts = thumbnail._tag === "Left" ? thumbnail.left : [];
  const checked = await checkLines(capabilities, root, folder, project, [], false, parts, true, files);
  for (const line of checked.lines) capabilities.log.out(line);
  if (!checked.ok) {
    capabilities.log.out(engine.engine.exportLine({ tag: "stopped", val: project.id }));
    return false;
  }
  await using run = await videoRun(capabilities);
  // Before the narration, which takes minutes.
  await ffmpeg(capabilities, ["-version"]);

  return withWork(capabilities, async (work) => {
    const cues = narrationScript(engine, project, texts(project, files));
    const narrator = await projectNarrator(capabilities, project, voice, files);
    const narrated = await narrate(capabilities, engine, narrator, cues);
    const scenes = names.map((name) => path.join(work, `${name}.scene`));
    const drawn: DrawnTimeline[] = [];
    const problems: Diagnostic[] = [];
    let done = 0;
    await parallel(
      names.map((_, index) => index),
      capabilities.env.cores,
      async (index) => {
        const narration = narrated[index]?.narration;
        if (narration == null) throw new Error(`no narration of chapter ${String(index)}`);
        const chapter = await drawChapter(
          capabilities,
          root,
          folder,
          project,
          index,
          narration,
          scenes[index] ?? "",
          files,
        );
        if (chapter.ok) drawn[index] = chapter.timeline;
        else problems.push(...chapter.findings);
        done += 1;
        const drawnLine = { done, total: names.length, name: names[index] ?? "", ok: chapter.ok };
        capabilities.log.out(engine.engine.exportLine({ tag: "drawn", val: drawnLine }));
      },
    );
    if (problems.length) {
      await printDiagnostics(capabilities, root, problems, (text) => capabilities.log.out(text));
      return false;
    }
    // The audio: each chapter mixed by the engine, with the waits of its narration and its music.
    const { samples, sampleRate } = await videoAudio(capabilities, project, narrated, drawn);
    capabilities.log.out(engine.engine.exportLine({ tag: "narrated", val: samples.length / sampleRate }));
    await getTaggerMemoized(capabilities, project.language);
    const video = timedVideo(
      engine,
      drawn.map((val) => ({ tag: "drawn", val })),
      format.fps,
      project.language,
    );
    const { theme } = project;
    const notice = noticeText(theme.picture.notice);
    const plan = engine.engine.exportPlan(video, {
      work,
      out: file,
      chapters: names,
      format,
      captions,
      captionsOn: theme.captions.on,
      noticeBand: noticeBand(theme) / m.FRAME_HEIGHT,
      background: theme.picture.background,
      ...(notice == null ? {} : { notice }),
      language: project.language,
      clips: await clipFiles(capabilities, root, video),
    });
    await capabilities.fs.writeFile(plan.audio, engine.music.wavFile(samples, sampleRate));
    await parallel(
      plan.chapters.map((chapter, index) => ({ chapter, scene: scenes[index] ?? "" })),
      capabilities.env.cores,
      async ({ chapter, scene }) => {
        // The captions of the chapter to burn, drawn over the video frames of each block: the
        // engine draws each one.
        const { size, colors } = theme.captions;
        await renderClip(capabilities, {
          captions: chapter.captions.map(({ from, to, lines }) => ({
            from,
            to,
            over: engine.engine.captionPicture(lines, size, colors, undefined),
          })),
          scene,
          out: chapter.video,
          width: format.width,
          height: format.height,
          fps: format.fps,
          frames: chapter.frames,
        });
      },
    );
    await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
    await capabilities.fs.writeFile(plan.concat[0], plan.concat[1]);
    await capabilities.fs.writeFile(plan.captions[0], plan.captions[1], "utf8");
    await ffmpeg(capabilities, plan.ffmpeg);
    capabilities.log.out(
      engine.engine.exportSync(file, await duration(capabilities, file), video.end.seconds, format.fps),
    );
    capabilities.log.out(file);
    if (plan.srt != null) {
      await capabilities.fs.mkdir(path.dirname(plan.srt), { recursive: true });
      await capabilities.fs.writeFile(plan.srt, plan.captions[1], "utf8");
      capabilities.log.out(plan.srt);
    }
    return true;
  });
}

/** The audio of a video (`exportAudio`): each chapter's narration with its waits and the music
 * bed of `project`, mixed by the engine, and the chapters joined. */
async function videoAudio(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | LogCapability>,
  project: ResolvedVideo,
  narrated: readonly NarratedChapter[],
  drawn: readonly DrawnTimeline[],
): Promise<{ samples: Float32Array<ArrayBuffer>; sampleRate: number }> {
  const chapters = drawn.map((placed, i) => {
    const chapter = narrated[i];
    if (!chapter) throw new Error(`no narration of chapter ${String(i)}`);
    return { timeline: placed, speeches: chapter.speeches };
  });
  const engine = await getEngineMemoized(capabilities);
  if (project.music === false) return exportAudio(engine, null, chapters);
  const { track } = project.music;
  const picked = pickBed(engine, track, project.music.seed);
  const { mix } = await getCatalogMemoized(capabilities);
  const bed = loadMusicBed(engine, track, await musicStems(capabilities, picked.files), mix);
  const music = { bed: picked.name, seed: project.music.seed };
  capabilities.log.out(engine.engine.exportLine({ tag: "music", val: music }));
  return exportAudio(engine, bed, chapters);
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
    const json = parseJson(line);
    if (json._tag === "Left") throw json.left;
    const parsed = Parsers.TokensLine.safeParse(json.right);
    if (!parsed.success) throw wrongArgument(`stdin line ${String(number)}: expected {"id"?: string, "text": string}`);
    const { id, text } = parsed.data;
    const batches = (await tokensOf(text)).map(({ phonemes, ids }) => ({ phonemes, ids: [...ids] }));
    capabilities.log.out(JSON.stringify({ ...(id == null ? {} : { id }), batches }));
  }
  return true;
}
