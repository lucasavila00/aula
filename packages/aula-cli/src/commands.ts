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
  DEFAULT_VOICE,
  isAulaVideo,
  type LazyVideo,
  resolveChapters,
  m,
  noticeBand,
  noticeText,
  renderChapter,
  videoRun,
  recommendedVoice,
  resolveVideos,
  type ResolvedVideo,
  catalogVoice,
  nonCommercial,
  VOICE_NOTICE,
} from "@beff/aula";
import {
  chapterNames,
  type ChapterFindings,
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
  planned,
  type AssetsCapability,
  type RunStorageCapability,
  getEngineMemoized,
  getTaggerMemoized,
} from "aula-engine";
import { bedName, loadMusicBed, musicStems, pickBed, seriesChecks, MUSIC_MIX } from "aula-music";
import { type NarratedChapter, projectNarrator, type NarratorCapability } from "aula-voice";
import {
  checkTimed,
  clock,
  checkModel,
  checkedChapter,
  exportAudio,
  narrationAt,
  NO_FINDINGS,
  targetChapters,
  texts,
  type Checked,
  type VideoTimeline,
  videoTimeline,
} from "aula-video";
import { PoolFailure, thumbnailModule, thumbnailScene } from "aula-project";
import { stillPng } from "./still-png.ts";
import { diskPath, inputsOf, withSource, type LoadedEntry, type SpawnCapability } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import type { EnvCapability, LoadUserModuleCapability, ThreadCapability } from "./capabilities.ts";

import { duration, ffmpeg, hasAudio } from "./media.ts";
import { narrate } from "./narrate.ts";
import { renderClip, renderPictures } from "./render.ts";
import { Parsers } from "./parsers.ts";
import { findingsJson, printDiagnostics } from "./problems.ts";

import { tempFolder } from "./temp.ts";
import { host, loadEntry, rootHost } from "./video.ts";
import { rootPartFindings } from "./workspace-load.ts";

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
): Promise<Drawn> {
  const engine = await getEngineMemoized(capabilities);
  await using run = await videoRun(capabilities);
  const built = renderChapter(project, index, { host: rootHost(capabilities, engine, root, folder), narration });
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
): Promise<VideoTimeline> {
  const engine = await getEngineMemoized(capabilities);
  await using run = await videoRun(capabilities);
  return await videoTimeline(
    capabilities,
    project,
    rootHost(capabilities, engine, root, folder),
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
): Promise<boolean> {
  const { ok, lines } = await checkLines(capabilities, root, folder, project, only, json, parts, false);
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
): Promise<{ ok: boolean; lines: string[] }> {
  const engine = await getEngineMemoized(capabilities);
  await using run = await videoRun(capabilities);
  const model = await checkModel(
    capabilities,
    project,
    rootHost(capabilities, engine, root, folder),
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
): Promise<CheckSlot> {
  const engine = await getEngineMemoized(capabilities);
  const diagnostics = diagnosticsOf(engine, error, host(capabilities, engine, cwd));
  if (json) return { ok: false, lines: [await findingsJson(capabilities, name, diagnostics)], skipped: false };
  const text: string[] = [];
  await printDiagnostics(capabilities, cwd, diagnostics, (part) => text.push(part.trimEnd()));
  return { ok: false, lines: (text.length > 0 ? text.join("\n") : error.message).split("\n"), skipped: false };
}

/** The videos of the entry `root`, each as its root gives it, in an aula run. */
async function resolvedVideos(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | TexCapability>,
  root: LoadedEntry,
): Promise<ReturnType<typeof resolveVideos>> {
  await using run = await videoRun(capabilities);
  // `check` has no voice and no notice (#1384): each video as its root gives it (#1461).
  return resolveVideos(root.entry, inputsOf(root, recommendedVoice, undefined));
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
    | LoadUserModuleCapability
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
  const root = await loadEntry(capabilities, cwd, folder);
  const engine = await getEngineMemoized(capabilities);
  const listed = await resolvedVideos(capabilities, root);
  // The videos of the check (the engine's `runVideos`): with `--video <id>` only that one, as the
  // commands of one video pick theirs; a draft is skipped with its line unless `includeDrafts`.
  const loaded = planned(engine, () =>
    engine.engine.runVideos(
      {
        command: "check",
        entry: path.relative(cwd, root.file),
        series: !isAulaVideo(root.entry),
        ...(videoId == null ? {} : { only: videoId }),
        includeDrafts,
        one: only.length > 0,
      },
      listed.videos.map((video) => ({ id: video.id, draft: video.draft ?? false })),
    ),
  ).map(({ id, skip }) => ({
    label: id,
    skip,
    video: listed.videos.find((video) => video.id === id) ?? fault(`no listed video ${id}`),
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

  // Print a finished project's lines at once, in completion order: its own lines stay together,
  // and a draft prints its skip line as soon as it resolves instead of waiting for earlier videos.
  // The tally only counts, so the order of publishing does not change the summary or the result.
  const publish = (slot: CheckSlot, index: number, label: string, projectStarted: number): void => {
    if (progress) {
      const elapsed = capabilities.clock.now() - projectStarted;
      capabilities.log.err(engine.engine.checkDoneLine(index + 1, loaded.length, label, slot.skipped, elapsed / 1000));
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
  // A check of whole videos reads the lazy parts from the bundle of the root, as `aula site` does
  // (ADR 16): it bundles the root one time. `aula check` also draws each thumbnail, so Node finds a
  // thumbnail that throws; the checks of `aula site` (`site`) draw none: the page draws them. A
  // chapter that does not load in Node has Node's error only. A video whose chapters do not
  // resolve fails in its own check.
  const unloadedInNode = async (id: string): Promise<ReadonlySet<number>> => {
    const inNode = await chapters(id);
    return inNode._tag === "Right" ? inNode.right.unloaded : new Set();
  };
  const parts =
    only.length > 0
      ? new Map<string, Diagnostic[]>()
      : await rootPartFindings(
          capabilities,
          folder,
          includeDrafts,
          projects.map((each) => each.video.id),
          site !== true,
          unloadedInNode,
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
      : await failedCheck(capabilities, cwd, video.id, json, checked.left);
  };

  // Every video starts now, in the order of the series, so its cues go into the queue of the pool
  // in that order.
  await Promise.all(
    loaded.map(async (entry, index) => {
      const projectStarted = capabilities.clock.now();
      if (progress) capabilities.log.err(engine.engine.checkProgressLine(index + 1, loaded.length, entry.label));
      const slot: CheckSlot =
        entry.skip == null ? await checkOne(entry.video) : { ok: true, lines: [entry.skip], skipped: true };
      publish(slot, index, entry.label, projectStarted);
    }),
  );

  // The series hooks of the rules: one call with every video of the check (two videos with the
  // same music bed). An error of a rule fails the check. A series finding is one finding for the
  // whole folder, not for one video: with the warnings-are-errors mode of the root's
  // aula.json (#1409, #1652), its warnings become errors here too, as in `check`.
  // Every chapter module is imported now.
  await using run = await videoRun(capabilities);
  const built = seriesChecks(
    engine,
    projects.map((each) => each.video),
    rootHost(capabilities, engine, cwd, folder),
  );
  const series = root.warningsAreErrors ? asErrors(built) : built;
  if (series.length > 0 && json) capabilities.log.out(await findingsJson(capabilities, path.basename(folder), series));
  else if (series.length > 0) await printDiagnostics(capabilities, cwd, series, (text) => capabilities.log.out(text));
  if (series.some((d) => d.severity === "error")) ok = false;
  if (progress) {
    const seconds = (capabilities.clock.now() - started) / 1000;
    capabilities.log.err(engine.engine.checkSummaryLine(passed, failed, skipped, seconds));
  }
  return ok;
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
): Promise<boolean> {
  const model = await modelOf(capabilities, root, folder, project, given);
  const { engine } = await getEngineMemoized(capabilities);
  capabilities.log.write(json ? engine.timelineJson(model) : engine.timelineText(model));
  return model.errors === 0;
}

/** The lines at the end of a preview (`preview-end`): the errors and the count line when a
 * chapter stopped it, or the paths of the pictures and the count line. */
async function endPreview(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability>,
  root: string,
  project: ResolvedVideo,
  checked: Checked,
  timing: ReadonlyMap<number, readonly Diagnostic[]>,
  written: readonly string[],
  stopped: boolean,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const source = (d: Diagnostic) => withSource(capabilities, root, d);
  const sourceAll = (diagnostics: readonly Diagnostic[]) => Promise.all(diagnostics.map(source));
  const sourceFindings = async (findings: ChapterFindings): Promise<ChapterFindings> => ({
    read: await sourceAll(findings.read),
    rules: await sourceAll(findings.rules),
    ...(findings.order == null ? {} : { order: await sourceAll(findings.order) }),
    timing: await sourceAll(findings.timing),
    unspoken: await sourceAll(findings.unspoken),
  });
  const indexes = [...checked.chapters.keys()].filter((index) => index > 0).toSorted((a, b) => a - b);
  const chapters = await Promise.all(
    indexes.map(async (index) => ({
      index,
      chapter: {
        ...checkedChapter(project, checked, index, {}),
        findings: await sourceFindings(checked.chapters.get(index) ?? NO_FINDINGS),
      },
    })),
  );
  const titleCard = await sourceFindings(checked.chapters.get(0) ?? NO_FINDINGS);
  const timings = await Promise.all(
    [...timing.entries()].map(async ([chapter, findings]) => ({
      chapter,
      findings: await sourceAll(findings),
    })),
  );
  const end = engine.engine.previewEnd(
    { name: project.id, stopped, video: await sourceAll(checked.video), titleCard, chapters },
    timings,
    [...written],
  );
  for (const line of end.lines.out) capabilities.log.out(line);
  for (const line of end.lines.err) capabilities.log.err(line);
  return end.ok;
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
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const names = chapterNames(project);
  const targets = planned(engine, () => engine.engine.previewTargets(names, [...given]));
  if (targets.jobs === 0) return previewThumbnail(capabilities, root, folder, project, out);
  const only = targets.chapters == null ? null : [...targets.chapters];
  const files = rootHost(capabilities, engine, root, folder);
  // The cues go to the narrator during the order pass.
  await using run = await videoRun(capabilities);
  const { checked, timed: n } = await checkTimed(
    capabilities,
    project,
    files,
    only,
    () => capabilities.clock.pause(),
    async (cues) => clock(capabilities, await projectNarrator(capabilities, project, DEFAULT_VOICE, files), cues, only),
    // The thumbnail is drawn last, from its module (`previewThumbnail`).
    [],
  );
  // Only an error of the chapters that it draws stops the preview (and then there is no clock).
  if (checked.failed || n == null) {
    return endPreview(capabilities, root, project, checked, new Map(), [], true);
  }
  const jobPlan = planned(engine, () => engine.engine.previewJobs(names, [...given], checked.texts));
  const jobs = jobPlan.jobs.map((job) => ({
    ...job,
    out: path.join(out, job.folder),
  }));
  return withWork(capabilities, async (work) => {
    // What the drawing of each chapter found: the engine joins it with the order pass.
    const timing = new Map<number, Diagnostic[]>();
    let stopped = false;
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    const drawn: { job: (typeof jobs)[number]; scene: string; pages: Sheet[] }[] = [];
    for (const job of jobs) {
      const scene = path.join(work, `${job.folder}.scene`);
      const chapter = await drawChapter(
        capabilities,
        root,
        folder,
        project,
        job.chapter,
        narrationAt(n, job.chapter),
        scene,
      );
      timing.set(job.chapter, [...(timing.get(job.chapter) ?? []), ...chapter.findings]);
      if (!chapter.ok) {
        stopped = true;
        continue;
      }
      // One task for each contact sheet, so that the idle workers of the pool draw too.
      const pages = onDisk(capabilities, root, engine.engine.previewPlan(chapter.timeline, job.cue));
      drawn.push({ job, scene, pages });
    }
    const writes = drawn.map(({ job, scene, pages }) =>
      Promise.all(
        pages.map((page) =>
          renderPictures(capabilities, {
            scene,
            out: job.out,
            page,
            guides: !noGuides,
            noticeBand: noticeBand(project.theme),
          }),
        ),
      ),
    );
    const written = (await Promise.all(writes)).flat();
    const ok = await endPreview(capabilities, root, project, checked, timing, written, stopped);
    if (!ok) return false;
    return jobPlan.thumbnail ? previewThumbnail(capabilities, root, folder, project, out) : true;
  });
}

/** The scene of the thumbnail of `project`: its thunk imports its module in Node, and the module
 * draws one frame. A Left has the diagnostics. */
async function nativeThumbnail(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
): Promise<Either<Diagnostic[], Uint8Array<ArrayBuffer>>> {
  const engine = await getEngineMemoized(capabilities);
  const files = rootHost(capabilities, engine, root, folder);
  const module = await thumbnailModule(engine, project, files);
  if (module._tag === "Left") return module;
  await using run = await videoRun(capabilities);
  return thumbnailScene(project, module.right, files);
}

/** `aula preview <out> thumbnail`: draws the thumbnail of the video into
 * `<out>/thumbnail.png` and prints its path, or prints its errors. */
async function previewThumbnail(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | LogCapability | TexCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  out: string,
): Promise<boolean> {
  const drawn = await nativeThumbnail(capabilities, root, folder, project);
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
  out: string,
  format: VideoFormat,
  captions: CaptionsMode | null | undefined,
): Promise<boolean> {
  const voice = project.theme.narration.narrator;
  const engine = await getEngineMemoized(capabilities);
  const file = planned(engine, () => engine.engine.exportPath(root, out));
  if (nonCommercial(catalogVoice(engine.site.catalog(), voice))) capabilities.log.out(VOICE_NOTICE);
  const names = chapterNames(project);
  const files = rootHost(capabilities, engine, root, folder);
  // The checks of `aula check` first: an error means no output (ADR 10). Warnings print, and do
  // not stop it.
  // An open move is an error too: a video has no hold for a move that is not written.
  const thumbnail = await nativeThumbnail(capabilities, root, folder, project);
  const parts = thumbnail._tag === "Left" ? thumbnail.left : [];
  const checked = await checkLines(capabilities, root, folder, project, [], false, parts, true);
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
    for (const [index, name] of names.entries()) {
      const narration = narrated[index]?.narration;
      if (narration == null) throw new Error(`no narration of chapter ${String(index)}`);
      const chapter = await drawChapter(capabilities, root, folder, project, index, narration, scenes[index] ?? "");
      if (chapter.ok) drawn[index] = chapter.timeline;
      else problems.push(...chapter.findings);
      done += 1;
      const drawnLine = { done, total: names.length, name, ok: chapter.ok };
      capabilities.log.out(engine.engine.exportLine({ tag: "drawn", val: drawnLine }));
    }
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
      captionSize: theme.captions.size,
      captionColors: theme.captions.colors,
      noticeBand: noticeBand(theme) / m.FRAME_HEIGHT,
      background: theme.picture.background,
      ...(notice == null ? {} : { notice }),
      language: project.language,
      clips: await clipFiles(capabilities, root, video),
    });
    await capabilities.fs.writeFile(plan.audio, engine.music.wavFile(samples, sampleRate));
    await Promise.all(
      plan.chapters.map(async (chapter, index) => {
        await renderClip(capabilities, {
          captions: chapter.captions,
          scene: scenes[index] ?? "",
          out: chapter.video,
          width: format.width,
          height: format.height,
          fps: format.fps,
          frames: chapter.frames,
        });
      }),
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
  const files = pickBed(engine, track, project.music.seed);
  const bed = loadMusicBed(engine, track, await musicStems(capabilities, files), MUSIC_MIX);
  const music = { bed: bedName(track, files), seed: project.music.seed };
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
