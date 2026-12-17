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
  nonCommercial,
  VOICE_NOTICE,
} from "@beff/aula";
import {
  chapterNames,
  type EngineClient,
  narrationScript,
  type DrawnTimeline,
  type Narration,
  type TimedVideo,
  asErrors,
  fault,
  Lazy,
  type Diagnostic,
  type Either,
  isError,
  wrongArgument,
  diagnosticsOf,
  type TokenBatch,
  videoTimeline as timedVideo,
  type EngineCapability,
  type G2pCapability,
  type TaggerCapability,
  type TexCapability,
} from "aula-engine";
import { bedName, loadMusicBed, pickBed, seriesChecks, MUSIC_MIX } from "aula-music";
import { type NarratedChapter, wav, projectNarrator } from "aula-voice";
import {
  checkTimed,
  clock,
  checkModel,
  exportAudio,
  exportCheck,
  narrationAt,
  pictureGroups,
  picturePages,
  pictureStills,
  previewJobs,
  previewTargets,
  chapterIndexes,
  chapterTargets,
  targetChapters,
  type TileGroup,
  type VideoTimeline,
  videoTimeline,
} from "aula-video";
import {
  draftSkipMessage,
  oneVideo,
  attempt,
  thumbnailModule,
  thumbnailScene,
  type PoolCapability,
} from "aula-project";
import { stillPng } from "./still-png.ts";
import { diskPath, inputsOf, type LoadedEntry } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import type {
  ClockCapability,
  CueGroupCapability,
  EnvCapability,
  LoadUserModuleCapability,
  LogCapability,
  MusicCapability,
  NarratorCapability,
  SourceMapsCapability,
  SpawnCapability,
} from "./capabilities.ts";

import { assemble, ffmpeg, hasAudio, type Placed, type VideoFormat } from "./media.ts";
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
  | EngineCapability
  | EnvCapability
  | FsCapability
  | LogCapability
  | NarratorCapability
  | PoolCapability
  | TexCapability;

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
  capabilities: Capabilities<EngineCapability | TexCapability | FsCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  index: number,
  narration: Narration,
  scene: string,
): Promise<Drawn> {
  const engine = await capabilities.getEngine();
  await using run = await videoRun(capabilities);
  const built = renderChapter(project, index, { host: rootHost(capabilities, engine, root, folder), narration });
  if (!built.ok || built.value == null) return { ok: false, findings: built.diagnostics };
  await capabilities.fs.writeFile(scene, built.value.scene);
  return { ok: true, findings: built.diagnostics, timeline: built.value.timeline };
}

/** The clips of `video` with their files (paths from `root`, the root of the run, as the host
 * names them), and what ffmpeg finds in them. */
async function placedClips(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  root: string,
  video: TimedVideo,
): Promise<Placed[]> {
  return Promise.all(
    video.chapters
      .flatMap((c) => c.clips)
      .map(async (o) => {
        const file = diskPath(capabilities, root, o.path);
        const picture = o.image == null ? undefined : diskPath(capabilities, root, o.image);
        const moving = o.kind === "video";
        return {
          file,
          picture,
          seen: moving || picture != null,
          heard: !moving || (await hasAudio(capabilities, file)),
          at: o.start.seconds,
          seconds: o.end.seconds - o.start.seconds,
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
    ClockCapability | EngineCapability | TaggerCapability | TexCapability | FsCapability | NarratorCapability
  >,
  root: string,
  folder: string,
  project: ResolvedVideo,
  given: readonly string[],
): Promise<VideoTimeline> {
  const engine = await capabilities.getEngine();
  await using run = await videoRun(capabilities);
  return await videoTimeline(
    capabilities.getTagger,
    engine,
    capabilities.narrator,
    project,
    rootHost(capabilities, engine, root, folder),
    given,
    capabilities.clock.pause,
    [],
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
  capabilities: Capabilities<
    | ClockCapability
    | EngineCapability
    | TaggerCapability
    | TexCapability
    | FsCapability
    | LogCapability
    | NarratorCapability
  >,
  root: string,
  folder: string,
  project: ResolvedVideo,
  only: readonly string[],
  json: boolean,
  parts: readonly Diagnostic[],
): Promise<boolean> {
  const engine = await capabilities.getEngine();
  await using run = await videoRun(capabilities);
  const model = await checkModel(
    capabilities.getTagger,
    engine,
    capabilities.narrator,
    project,
    rootHost(capabilities, engine, root, folder),
    only,
    capabilities.clock.pause,
    parts,
  );
  if (json) {
    capabilities.log.out(engine.engine.checkJson(model).trimEnd());
    return model.errors === 0;
  }
  await printDiagnostics(capabilities, root, engine.engine.checkFindings(model), (text) => capabilities.log.out(text));
  for (const line of engine.engine.checkText(model).trimEnd().split("\n")) capabilities.log.out(line);
  return model.errors === 0;
}

/** One project's captured check: its exit sense and the stdout lines to print when it finishes. */
interface CheckSlot {
  ok: boolean;
  lines: readonly string[];
  skipped: boolean;
}

/** Runs `check` in this process and captures its stdout lines, to print them when it finishes. */
async function checkCaptured(
  capabilities: Capabilities<
    ClockCapability | EngineCapability | TaggerCapability | TexCapability | FsCapability | NarratorCapability
  >,
  cwd: string,
  folder: string,
  project: ResolvedVideo,
  only: readonly string[],
  json: boolean,
  parts: readonly Diagnostic[],
): Promise<CheckSlot> {
  const lines: string[] = [];
  // Capture stdout for printing at the end: a fresh log bag, not the parent's.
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
  return { ok: await check(nested, cwd, folder, project, only, json, parts), lines, skipped: false };
}

/** A video `name` of a series whose check stopped with `error` (a cue that failed): a failed
 * check, with the diagnostics of the error as its lines (with `json`, one JSON object). */
async function failedCheck(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  cwd: string,
  name: string,
  json: boolean,
  error: Error,
): Promise<CheckSlot> {
  const engine = await capabilities.getEngine();
  const diagnostics = diagnosticsOf(engine, error, host(capabilities, engine, cwd));
  if (json) return { ok: false, lines: [await findingsJson(capabilities, name, diagnostics)], skipped: false };
  const text: string[] = [];
  await printDiagnostics(capabilities, cwd, diagnostics, (part) => text.push(part.trimEnd()));
  return { ok: false, lines: (text.length > 0 ? text.join("\n") : error.message).split("\n"), skipped: false };
}

/** The videos of the entry `root`, each as its root gives it, in an aula run. */
async function resolvedVideos(
  capabilities: Capabilities<EngineCapability | TexCapability>,
  root: LoadedEntry,
): Promise<ReturnType<typeof resolveVideos>> {
  await using run = await videoRun(capabilities);
  // `check` has no voice and no notice (#1384): each video as its root gives it (#1461).
  return resolveVideos(root.entry, inputsOf(root, recommendedVoice, undefined));
}

/** `aula check`: checks the videos of the entry module of the root `folder` (a video, or a series in
 * the order of its `videos`), skips drafts unless `includeDrafts`, prints each result, and is
 * false when any fail. Chapters need one video: the root gives one, or `videoId` (`--video <id>`)
 * picks one of its series, as `oneVideo` picks it for `timeline`, `preview` and `export`; the
 * picked video is the one `resolveVideos` derived from the series module, so the theme parts of the series
 * apply to it. With no `videoId`, it checks every video of a
 * series, and takes no chapters. A series of more than one video prints progress
 * and a short summary on stderr. All the videos run `check` in this process at the same time, and
 * each cue is one task of the pool: the queue of the pool is the only limit (ADR 02, rule 3).
 * Each video has its own cue group (`cueGroup`), so in a series a cue that fails fails only its
 * video, and the other videos give their results. A pool that fails stops the check. Each result
 * prints as its video finishes (a draft's skip line at once), headed on stderr by its
 * `checked N/M <id>, <time>` line (or `skipped ...` for a draft), so a finished video is never
 * hidden behind an earlier one that is still running. With `site` (the checks of `aula site`), it
 * draws no thumbnail: the page draws them. */
export async function checkRoot(
  capabilities: Capabilities<
    | ClockCapability
    | CueGroupCapability
    | EngineCapability
    | G2pCapability
    | TaggerCapability
    | TexCapability
    | FsCapability
    | LoadUserModuleCapability
    | LogCapability
    | SourceMapsCapability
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
  const engine = await capabilities.getEngine();
  const listed = await resolvedVideos(capabilities, root);
  const resolved = listed.videos.map((video) => ({ label: video.id, video }));
  // With `--video <id>`, only that video is checked, picked as the commands of one video pick
  // theirs (`oneVideo`): an unknown id lists the ids, a draft needs `--include-drafts`.
  const loaded =
    videoId == null
      ? resolved
      : [
          {
            label: videoId,
            video: oneVideo(
              resolved.map((each) => ({ id: each.video.id, draft: each.video.draft, video: each.video })),
              {
                command: "check",
                entry: path.relative(cwd, root.file),
                series: !isAulaVideo(root.entry),
                video: videoId,
                includeDrafts,
              },
            ).video,
          },
        ];
  const projects = loaded.filter((each) => includeDrafts || !each.video.draft);
  if (projects.length > 1 && only.length > 0) {
    throw wrongArgument(
      `aula check needs one video for its chapters: ${path.relative(cwd, root.file)} is a series; give --video <id>`,
      `the ids of the videos: ${projects.map((each) => each.video.id).join(", ") || "none"}`,
    );
  }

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
  const chapters = lazies.keyed((id: string) => {
    const video = projects.find((each) => each.video.id === id)?.video ?? fault(`no checked video ${id}`);
    return resolveChapters(video, chapterIndexes(video.chapters.length, only));
  });
  // A check of whole videos reads the lazy parts from the bundle of the root, as `aula site` does
  // (ADR 16): it bundles the root one time. `aula check` also draws each thumbnail, so Node finds a
  // thumbnail that throws; the checks of `aula site` (`site`) draw none: the page draws them. A
  // chapter that does not load in Node has Node's error only. A video whose chapters do not
  // resolve fails in its own check.
  const unloadedInNode = async (id: string): Promise<ReadonlySet<number>> => {
    const inNode = await attempt(chapters(id));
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
    const narrator = Capabilities.create<NarratorCapability>({ narrator: capabilities.cueGroup() });
    const checking = chapters(video.id).then((project) =>
      checkCaptured(
        Capabilities.extend(capabilities, narrator),
        cwd,
        folder,
        project,
        only,
        json,
        parts.get(project.id) ?? [],
      ),
    );
    // One video: its error goes up as it is.
    if (!progress) return await checking;
    // A failure of the pool itself goes up (`attempt`).
    const ran = await attempt(checking);
    return ran._tag === "Right" ? ran.right : await failedCheck(capabilities, cwd, video.id, json, ran.left);
  };

  // Every video starts now, in the order of the series, so its cues go into the queue of the pool
  // in that order.
  await Promise.all(
    loaded.map(async (entry, index) => {
      const projectStarted = capabilities.clock.now();
      if (progress) capabilities.log.err(engine.engine.checkProgressLine(index + 1, loaded.length, entry.label));
      const slot: CheckSlot =
        entry.video.draft && !includeDrafts
          ? { ok: true, lines: [draftSkipMessage(entry.label)], skipped: true }
          : await checkOne(entry.video);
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
    | ClockCapability
    | EngineCapability
    | TaggerCapability
    | TexCapability
    | FsCapability
    | LogCapability
    | NarratorCapability
  >,
  root: string,
  folder: string,
  project: ResolvedVideo,
  given: readonly string[],
  json: boolean,
): Promise<boolean> {
  const model = await modelOf(capabilities, root, folder, project, given);
  const { engine } = await capabilities.getEngine();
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
): Promise<boolean> {
  const wanted = previewTargets(given);
  if (wanted.only) return previewThumbnail(capabilities, root, folder, project, out);
  const targets = chapterTargets(project, wanted.chapters);
  const only = targetChapters(targets, wanted.chapters);
  const engine = await capabilities.getEngine();
  const files = rootHost(capabilities, engine, root, folder);
  // The cues go to the narrator during the order pass.
  await using run = await videoRun(capabilities);
  const { checked, timed: n } = await checkTimed(
    engine,
    project,
    files,
    only,
    capabilities.clock.pause,
    async (cues) =>
      clock(engine, await projectNarrator(capabilities.narrator, project, DEFAULT_VOICE, files), cues, only),
    // The thumbnail is drawn last, from its module (`previewThumbnail`).
    [],
  );
  const counts = { name: project.id, ...checked, openMoves: checked.open };
  // Only an error of the chapters that it draws stops the preview (and then there is no clock).
  if (checked.errors > 0 || n == null) {
    await printDiagnostics(capabilities, root, checked.findings.filter(isError), (text) => capabilities.log.out(text));
    printCounts(capabilities, engine, counts);
    return false;
  }
  const all = checked.texts;
  const jobs = previewJobs(engine, targets, all).map((job) => ({
    ...job,
    out: path.join(out, job.base),
    written: [] as string[],
  }));
  return withWork(capabilities, async (work) => {
    const stopped: Diagnostic[] = [];
    let warnings = 0;
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    await parallel(jobs, capabilities.env.parallelism, async (job) => {
      const scene = path.join(work, `${job.base}.scene`);
      const drawn = await drawChapter(capabilities, root, folder, project, job.index, narrationAt(n, job.index), scene);
      if (!drawn.ok) {
        stopped.push(...drawn.findings);
        return;
      }
      warnings += drawn.findings.filter((d) => !isError(d)).length;
      // The narration with its waits: the frames of the moves and paragraphs.
      const { window, stills } = pictureStills(engine, drawn.timeline, job);
      // One task for each contact sheet, so that the idle workers of the pool draw too.
      const pages = picturePages(onDisk(capabilities, root, pictureGroups(engine, window, stills)));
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
    if (stopped.length) {
      const errors = stopped.filter(isError);
      await printDiagnostics(capabilities, root, errors, (text) => capabilities.log.out(text));
      printCounts(capabilities, engine, { ...counts, errors: errors.length });
      return false;
    }
    for (const line of jobs.flatMap((job) => job.written)) capabilities.log.out(line);
    printCounts(capabilities, engine, { ...counts, warnings: counts.warnings + warnings });
    return wanted.thumbnail ? previewThumbnail(capabilities, root, folder, project, out) : true;
  });
}

/** The scene of the thumbnail of `project`: its thunk imports its module in Node, and the module
 * draws one frame. A Left has the diagnostics. */
async function nativeThumbnail(
  capabilities: Capabilities<EngineCapability | TexCapability | FsCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
): Promise<Either<Diagnostic[], Uint8Array<ArrayBuffer>>> {
  const engine = await capabilities.getEngine();
  const files = rootHost(capabilities, engine, root, folder);
  const module = await thumbnailModule(engine, project, files);
  if (module._tag === "Left") return module;
  await using run = await videoRun(capabilities);
  return thumbnailScene(project, module.right, files);
}

/** `aula preview <out> thumbnail`: draws the thumbnail of the video into
 * `<out>/thumbnail.png` and prints its path, or prints its errors. */
async function previewThumbnail(
  capabilities: Capabilities<EngineCapability | TexCapability | FsCapability | LogCapability>,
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

/** `aula export`: runs `aula check` on the video first (`check`: it stops on an error, ADR 10),
 * then stops on an open move, narrates the script with
 * the narrator, draws every chapter on the narration, in parallel, at the size and rate of
 * `format` (by default `VIDEO`: 1280×720 at 60 fps), puts the waits of the narration into its
 * audio, and writes `file`: one H.264 and AAC MP4 file. Its captions (`captions`): `"picture"`
 * draws them in the picture, in the style of `theme.captions` (with `theme.captions.on` false,
 * as `"track"`); `"track"` gives a clean picture and a `mov_text` subtitle track in the language
 * of the video (`project.language`); `"srt"` a clean picture and an SRT file next to `file`
 * (its name with `.srt` in place of `.mp4`); `"off"` none. It keeps no narration. The voice is the narrator of the
 * resolved theme, the run's `--voice` when given, and the notice is the resolved notice (with
 * `--notice`, and the voice notice first for a non-commercial voice, #1461). The file has the
 * notice in its `comment` and `copyright` tags. */
export async function exportVideo(
  capabilities: Capabilities<Draw | MusicCapability | NarratorCapability | SpawnCapability | TaggerCapability>,
  root: string,
  folder: string,
  project: ResolvedVideo,
  file: string,
  format: VideoFormat,
  captions: CaptionsMode,
): Promise<boolean> {
  const burn = captions === "picture" && project.theme.captions.on;
  const srt = captions === "srt" ? file.replace(/\.mp4$/, ".srt") : null;
  const voice = project.theme.narration.narrator;
  if (nonCommercial(voice)) capabilities.log.out(VOICE_NOTICE);
  const names = chapterNames(project);
  const engine = await capabilities.getEngine();
  const files = rootHost(capabilities, engine, root, folder);
  const language = engine.engine.subtitleLanguage(project.language);
  // The checks of `aula check` first: an error means no output (ADR 10). Warnings print, and do
  // not stop it.
  const thumbnail = await nativeThumbnail(capabilities, root, folder, project);
  if (!(await check(capabilities, root, folder, project, [], false, thumbnail._tag === "Left" ? thumbnail.left : []))) {
    capabilities.log.out(`export ${project.id}: stopped at check: fix the errors above`);
    return false;
  }
  await using run = await videoRun(capabilities);
  const checked = await exportCheck(engine, project, files, capabilities.clock.pause);
  if (checked.errors > 0) {
    // After `check`, the errors left are the open moves.
    await printDiagnostics(capabilities, root, checked.findings.filter(isError), (text) => capabilities.log.out(text));
    capabilities.log.out(`export ${project.id}: stopped at check: fix the errors above`);
    return false;
  }
  // Before the narration, which takes minutes.
  await ffmpeg(capabilities, ["-version"]);

  return withWork(capabilities, async (work) => {
    const audio = path.join(work, "narration.wav");
    const cues = narrationScript(engine, project, checked.texts);
    const narrator = await projectNarrator(capabilities.narrator, project, voice, files);
    const narrated = await narrate(capabilities, engine, narrator, cues);
    const scenes = names.map((name) => path.join(work, `${name}.scene`));
    const drawn: DrawnTimeline[] = [];
    const problems: Diagnostic[] = [];
    let done = 0;
    await parallel(
      names.map((_, index) => index),
      capabilities.env.parallelism,
      async (index) => {
        const narration = narrated[index]?.narration;
        if (narration == null) throw new Error(`no narration of chapter ${String(index)}`);
        const chapter = await drawChapter(capabilities, root, folder, project, index, narration, scenes[index] ?? "");
        if (chapter.ok) drawn[index] = chapter.timeline;
        else problems.push(...chapter.findings);
        done += 1;
        capabilities.log.out(
          `[${String(done)}/${String(names.length)}] ${names[index] ?? ""}: ${chapter.ok ? "drawn" : "FAILED"}`,
        );
      },
    );
    if (problems.length) {
      await printDiagnostics(capabilities, root, problems, (text) => capabilities.log.out(text));
      return false;
    }
    // The audio: each chapter mixed by the engine, with the waits of its narration and its music.
    const { samples, sampleRate } = await videoAudio(capabilities, project, narrated, drawn);
    await capabilities.fs.writeFile(audio, wav(samples, sampleRate));
    capabilities.log.out(`Narrated ${(samples.length / sampleRate / 60).toFixed(1)} minutes`);
    await capabilities.getTagger(project.language);
    const video = timedVideo(
      engine,
      drawn.map((val) => ({ tag: "drawn", val })),
      format.fps,
      project.language,
    );
    const clips = names.map((name) => path.join(work, `${name}.mp4`));
    await parallel(
      names.map((_, index) => index),
      capabilities.env.parallelism,
      async (index) => {
        const chapter = video.chapters[index];
        // The captions of the chapter, drawn over the video frames of each block: the engine
        // draws each one.
        const { size, colors } = project.theme.captions;
        const drawnCaptions = burn
          ? (chapter?.captions ?? []).map(({ from, to, lines }) => ({
              from,
              to,
              over: engine.engine.captionPicture(lines, size, colors, undefined),
            }))
          : [];
        await renderClip(capabilities, {
          captions: drawnCaptions,
          scene: scenes[index] ?? "",
          out: clips[index] ?? "",
          width: format.width,
          height: format.height,
          fps: format.fps,
          frames: chapter?.frames ?? new Uint32Array(),
        });
      },
    );
    await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
    const placed = await placedClips(capabilities, root, video);
    const { background } = project.theme.picture;
    const text = engine.engine.srtText(video.chapters.flatMap((chapter) => chapter.captions));
    await assemble(capabilities, {
      work,
      clips,
      audio,
      seconds: video.end.seconds,
      out: file,
      placed,
      background,
      captions: text,
      track: captions === "track" || (captions === "picture" && !burn),
      language,
      notice: noticeText(project.theme.picture.notice),
      noticeShare: noticeBand(project.theme) / m.FRAME_HEIGHT,
      format,
    });
    capabilities.log.out(file);
    if (srt != null) {
      await capabilities.fs.mkdir(path.dirname(srt), { recursive: true });
      await capabilities.fs.writeFile(srt, text, "utf8");
      capabilities.log.out(srt);
    }
    return true;
  });
}

/** The captions of `aula export` (`--captions`): drawn in the picture, a subtitle track, an SRT
 * file next to the MP4, or none. */
export type CaptionsMode = "picture" | "track" | "srt" | "off";

/** The audio of a video (`exportAudio`): each chapter's narration with its waits and the music
 * bed of `project`, mixed by the engine, and the chapters joined. */
async function videoAudio(
  capabilities: Capabilities<EngineCapability | LogCapability | MusicCapability>,
  project: ResolvedVideo,
  narrated: readonly NarratedChapter[],
  drawn: readonly DrawnTimeline[],
): Promise<{ samples: Float32Array<ArrayBuffer>; sampleRate: number }> {
  const chapters = drawn.map((placed, i) => {
    const chapter = narrated[i];
    if (!chapter) throw new Error(`no narration of chapter ${String(i)}`);
    return { timeline: placed, speeches: chapter.speeches };
  });
  const engine = await capabilities.getEngine();
  if (project.music === false) return exportAudio(engine, null, chapters);
  const { track } = project.music;
  const files = pickBed(engine, track, project.music.seed);
  const bed = loadMusicBed(engine, track, await capabilities.music(files), MUSIC_MIX);
  capabilities.log.out(`Music: ${bedName(track, files)} (seed ${JSON.stringify(project.music.seed)})`);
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
    const parsed = Parsers.TokensLine.safeParse(JSON.parse(line));
    if (!parsed.success) throw wrongArgument(`stdin line ${String(number)}: expected {"id"?: string, "text": string}`);
    const { id, text } = parsed.data;
    const batches = (await tokensOf(text)).map(({ phonemes, ids }) => ({ phonemes, ids: [...ids] }));
    capabilities.log.out(JSON.stringify({ ...(id == null ? {} : { id }), batches }));
  }
  return true;
}
