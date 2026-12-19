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

import { type LazyVideo, resolveChapters, noticeText, renderChapter, type ResolvedVideo } from "@beff/aula";
import {
  chapterNames,
  type ChapterFindings,
  type CheckLines,
  Problems,
  narrationScript,
  type DrawnTimeline,
  type Sheet,
  type Narration,
  type TimedVideo,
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
  checkedChapter,
  clock,
  checkModel,
  exportAudio,
  narrationAt,
  targetChapters,
  texts,
  type Checked,
  type VideoTimeline,
  videoTimeline,
} from "aula-video";
import { PoolFailure, thumbnailModule, thumbnailScene } from "aula-project";
import { stillPng } from "./still-png.ts";
import { diskPath, type SpawnCapability, withSource } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";
import type { EnvCapability, ThreadCapability } from "./capabilities.ts";

import { duration, ffmpeg, hasAudio } from "./media.ts";
import { narrate } from "./narrate.ts";
import { renderClip, renderPictures } from "./render.ts";
import { Parsers } from "./parsers.ts";
import { printDiagnostics } from "./problems.ts";

import { tempFolder } from "./temp.ts";
import { repositoryHost } from "./video.ts";
import { repositoryPartFindingsOf, withRepository } from "./workspace-load.ts";

/** The capabilities of the commands that draw frames. */
type Draw =
  | ClockCapability
  | AssetsCapability
  | EnvCapability
  | FsCapability
  | LogCapability
  | NarratorCapability
  | RunStorageCapability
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
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  project: ResolvedVideo,
  index: number,
  narration: Narration,
  voice: string,
  scene: string,
  files?: Host | null | undefined,
): Promise<Drawn> {
  const built = renderChapter(project, index, {
    host: files ?? repositoryHost(capabilities, repository, folder),
    narration,
    voice,
  });
  if (!built.ok || built.value == null) return { ok: false, findings: built.diagnostics };
  await capabilities.fs.writeFile(scene, built.value.scene);
  return { ok: true, findings: built.diagnostics, timeline: built.value.timeline };
}

/** The files of the clips of `video` on the disk (their paths are from `repository`, the working directory of the
 * run, as the host names them), and whether ffmpeg finds sound in each. */
function clipFiles(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  repository: string,
  video: TimedVideo,
): Promise<ExportClip[]> {
  return Promise.all(
    video.chapters
      .flatMap((chapter) => chapter.clips)
      .map(async (clip) => {
        const file = diskPath(capabilities, repository, clip.path);
        const heard = await hasAudio(capabilities, file);
        return clip.image == null
          ? { file, heard }
          : { file, picture: diskPath(capabilities, repository, clip.image), heard };
      }),
  );
}

/** `sheets` with the pictures of their `embed` stills as files on the disk (their paths are from
 * `repository`, the working directory of the run). */
const onDisk = (capabilities: Capabilities<FsCapability>, repository: string, sheets: readonly Sheet[]): Sheet[] =>
  sheets.map((sheet) => ({
    ...sheet,
    tiles: sheet.tiles.map((tile) => {
      const { embed } = tile;
      if (embed?.picture == null) return tile;
      return { ...tile, embed: { ...embed, picture: diskPath(capabilities, repository, embed.picture) } };
    }),
  }));

/** The model of `project` for the targets `given` (`<chapter>` or `<chapter>:<line>`; every
 * chapter when none), with the cues timed only with aula-voice's durations (#1384). The narrator
 * of the theme is not read. */
async function modelOf(
  capabilities: Capabilities<
    AssetsCapability | ClockCapability | FsCapability | RunStorageCapability | NarratorCapability
  >,
  repository: string,
  folder: string,
  project: ResolvedVideo,
  given: readonly string[],
  files?: Host | null | undefined,
): Promise<VideoTimeline> {
  return await videoTimeline(
    capabilities,
    project,
    files ?? repositoryHost(capabilities, repository, folder),
    given,
    () => capabilities.clock.pause(),
    [],
    false,
    false,
  );
}

/** The diagnostics with their source line from `repository` when the output is text: a file read; the
 * engine makes the text. */
async function findingsWithSources(
  capabilities: Capabilities<FsCapability>,
  repository: string,
  findings: readonly Diagnostic[],
  json: boolean,
): Promise<Diagnostic[]> {
  if (json) return [...findings];
  return await Promise.all(findings.map((finding) => withSource(capabilities, repository, finding)));
}

/** Prints the stdout and stderr lines of a check-run step. */
function printCheckLines(capabilities: Capabilities<LogCapability>, lines: CheckLines): void {
  for (const line of lines.err) capabilities.log.err(line);
  for (const line of lines.out) capabilities.log.out(line);
}

/** `aula check`: every check, with no frames, on `project` (on its chapters `only`, when given):
 * the order pass, and with no error the timing on the predicted clock (#1362, #1384: the duration
 * predictor of aula-voice alone, whatever the voice of the run) with its warnings (narration
 * waits, slow moves, long paragraphs and fast chapters). After the findings, it prints a note for
 * each word of the narration of those chapters whose reading is not clear: a note does not change
 * the result. With `json`, it prints one JSON object in place of the text: the counts, the findings
 * and the notes. When the `warningsAreErrors` of the repository's `aula.json` is true (#1409, #1652), each warning
 * of the model becomes an error here — this one funnel for the text, the JSON and the exit code —
 * after every pass has run; `timeline`, `preview` and `export` do not take this form. `parts`
 * has the diagnostics of the lazy parts, which the caller runs (ADR 16). */
export async function check(
  capabilities: Capabilities<CheckCapability | LogCapability>,
  repository: string,
  folder: string,
  project: ResolvedVideo,
  only: readonly string[],
  json: boolean,
  parts: readonly Diagnostic[],
  files?: Host | null | undefined,
): Promise<boolean> {
  const { ok, lines } = await checkProjectLines(
    capabilities,
    repository,
    folder,
    project,
    only,
    json,
    parts,
    false,
    files,
  );
  printCheckLines(capabilities, lines);
  return ok;
}

/** What `check` uses, besides the log. */
type CheckCapability = AssetsCapability | ClockCapability | FsCapability | NarratorCapability | RunStorageCapability;

/** The check-run of one video `project`: `ok` is false when it found an error, and `lines` are the
 * lines that it prints. With `openMovesAreErrors` (`aula export`), each open move is an error. */
async function checkProjectLines(
  capabilities: Capabilities<CheckCapability>,
  repository: string,
  folder: string,
  project: ResolvedVideo,
  only: readonly string[],
  json: boolean,
  parts: readonly Diagnostic[],
  openMovesAreErrors: boolean,
  files?: Host | null | undefined,
): Promise<{ ok: boolean; lines: CheckLines }> {
  const engine = await getEngineMemoized(capabilities);
  const model = await checkModel(
    capabilities,
    project,
    files ?? repositoryHost(capabilities, repository, folder),
    only,
    () => capabilities.clock.pause(),
    parts,
    openMovesAreErrors,
  );
  using checks = new engine.engine.CheckRun([{ id: project.id, skip: null }], json, project.warningsAreErrors, false);
  const findings = await findingsWithSources(capabilities, repository, engine.engine.checkFindings(model), json);
  const lines = checks.checked(0, model, findings, 0);
  return { ok: checks.ok(), lines };
}

/** `aula check`: checks the videos of the entry module of the repository `folder` (a video, or a series in
 * the order of its `videos`), skips drafts unless `includeDrafts`, prints each result, and is
 * false when any fail. Chapters need one video: the repository gives one, or `videoId` (`--video <id>`)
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
export async function checkRepository(
  capabilities: Capabilities<
    AssetsCapability | ClockCapability | NarratorCapability | FsCapability | RunStorageCapability | LogCapability
  >,
  cwd: string,
  folder: string,
  only: readonly string[],
  json: boolean,
  includeDrafts: boolean,
  videoId?: string | null | undefined,
  site?: boolean | null | undefined,
): Promise<boolean> {
  const found = await withRepository(
    capabilities,
    cwd,
    folder,
    includeDrafts,
    {
      rules: true,
      folderLabel: path.relative(cwd, folder) || ".",
    },
    async (built): Promise<Either<Diagnostic[], boolean>> => {
      const engine = await getEngineMemoized(capabilities);
      const listed = built.workspace.videos;
      // The videos of the check (the engine's `runVideos`): with `--video <id>` only that one, as
      // the commands of one video pick theirs; a draft is skipped with its line unless
      // `includeDrafts`.
      const loaded = planned(capabilities, () =>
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
      using checks = new engine.engine.CheckRun(
        loaded.map((entry) => ({ id: entry.label, skip: entry.skip })),
        json,
        built.declared.warningsAreErrors,
        site === true,
      );
      const started = capabilities.clock.now();

      // The chapters of a video load one time, when its check starts (a keyed lazy, ADR 17).
      await using lazies = Lazy.scope();
      const chapters = lazies.keyed(async (id: string): Promise<Either<Error, ResolvedVideo>> => {
        const video = projects.find((each) => each.video.id === id)?.video ?? fault(`no checked video ${id}`);
        try {
          const targets = targetChapters(capabilities, video, only, false);
          return { _tag: "Right", right: await resolveChapters(video, targets) };
        } catch (error: unknown) {
          if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
          return { _tag: "Left", left: error };
        }
      });
      // A check of whole videos reads the lazy parts from the bundle of the repository, as `aula site`
      // does (ADR 16): the one bundle of the repository. `aula check` also draws each thumbnail, so it
      // finds a thumbnail that throws; the checks of `aula site` (`site`) draw none: the page draws
      // them. A video whose chapters do not resolve fails in its own check.
      const parts =
        only.length > 0
          ? new Map<string, Diagnostic[]>()
          : await repositoryPartFindingsOf(
              capabilities,
              built,
              projects.map((each) => each.video.id),
              checks.thumbnails(),
            );
      const failedVideo = async (index: number, projectStarted: number, error: Error): Promise<void> => {
        const diagnostics = diagnosticsOf(capabilities, error, built.host);
        const findings = await findingsWithSources(capabilities, cwd, diagnostics, json);
        const seconds = (capabilities.clock.now() - projectStarted) / 1000;
        printCheckLines(capabilities, checks.failed(index, findings, seconds));
      };
      const checkOne = async (video: LazyVideo, index: number, projectStarted: number): Promise<void> => {
        const chapterLoad = await chapters(video.id);
        if (chapterLoad._tag === "Left") {
          await failedVideo(index, projectStarted, chapterLoad.left);
          return;
        }
        try {
          const model = await checkModel(
            capabilities,
            chapterLoad.right,
            built.host,
            only,
            () => capabilities.clock.pause(),
            parts.get(chapterLoad.right.id) ?? [],
            false,
          );
          const findings = await findingsWithSources(capabilities, cwd, engine.engine.checkFindings(model), json);
          const seconds = (capabilities.clock.now() - projectStarted) / 1000;
          printCheckLines(capabilities, checks.checked(index, model, findings, seconds));
        } catch (error: unknown) {
          if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
          await failedVideo(index, projectStarted, error);
        }
      };

      // Every video starts now, in the order of the series, so its cues go into the queue of the
      // pool in that order.
      await Promise.all(
        loaded.map(async (entry, index) => {
          const projectStarted = capabilities.clock.now();
          printCheckLines(capabilities, checks.started(index));
          if (entry.skip != null) {
            const seconds = (capabilities.clock.now() - projectStarted) / 1000;
            printCheckLines(capabilities, checks.skipped(index, seconds));
            return;
          }
          await checkOne(entry.video, index, projectStarted);
        }),
      );

      // The series hooks of the rules: one call with every video of the check (two videos with
      // the same music bed). An error of a rule fails the check.
      const checkedSeries = seriesChecks(
        capabilities,
        projects.map((each) => each.video),
        built.host,
      );
      const series = await findingsWithSources(capabilities, cwd, checkedSeries, json);
      printCheckLines(capabilities, checks.series(path.basename(folder), series));
      const end = checks.end((capabilities.clock.now() - started) / 1000);
      printCheckLines(capabilities, end.lines);
      return { _tag: "Right", right: end.ok };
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
    AssetsCapability | ClockCapability | FsCapability | RunStorageCapability | LogCapability | NarratorCapability
  >,
  repository: string,
  folder: string,
  project: ResolvedVideo,
  given: readonly string[],
  json: boolean,
  files?: Host | null | undefined,
): Promise<boolean> {
  const model = await modelOf(capabilities, repository, folder, project, given, files);
  const engine = await getEngineMemoized(capabilities);
  capabilities.log.write(json ? engine.engine.timelineJson(model) : engine.engine.timelineText(model));
  return model.errors === 0;
}

/** The lines at the end of a preview (`preview-end`): the errors and the count line when a
 * chapter stopped it, or the paths of the pictures and the count line. */
async function endPreview(
  capabilities: Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>,
  repository: string,
  project: ResolvedVideo,
  checked: Checked,
  timing: ReadonlyMap<number, readonly Diagnostic[]>,
  written: readonly string[],
): Promise<boolean> {
  const source = (d: Diagnostic) => withSource(capabilities, repository, d);
  const sourceAll = (diagnostics: readonly Diagnostic[]) => Promise.all(diagnostics.map(source));
  const sourceFindings = async (findings: ChapterFindings): Promise<ChapterFindings> => ({
    read: await sourceAll(findings.read),
    rules: await sourceAll(findings.rules),
    ...(findings.order == null ? {} : { order: await sourceAll(findings.order) }),
    timing: await sourceAll(findings.timing),
    unspoken: await sourceAll(findings.unspoken),
  });
  const chapters = await Promise.all(
    [...checked.chapters.entries()].map(async ([index, findings]) => ({
      index,
      chapter: { ...checkedChapter(project, checked, index, {}), findings: await sourceFindings(findings) },
    })),
  );
  const timings = await Promise.all(
    [...timing.entries()].map(async ([chapter, findings]) => ({
      chapter,
      findings: await sourceAll(findings),
    })),
  );
  const engine = await getEngineMemoized(capabilities);
  const end = engine.engine.previewEnd({ name: project.id, video: await sourceAll(checked.video), chapters }, timings, [
    ...written,
  ]);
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
  repository: string,
  folder: string,
  project: ResolvedVideo,
  out: string,
  given: readonly string[],
  noGuides: boolean,
  hostFiles?: Host | null | undefined,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const names = chapterNames(project);
  const targets = planned(capabilities, () => engine.engine.previewTargets(names, [...given]));
  if (targets.thumbnailOnly) return previewThumbnail(capabilities, repository, folder, project, out, hostFiles);
  const only = targets.chapters == null ? null : [...targets.chapters];
  const files = hostFiles ?? repositoryHost(capabilities, repository, folder);
  // The cues go to the narrator during the order pass.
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
  if (n == null) {
    return endPreview(capabilities, repository, project, checked, new Map(), []);
  }
  const jobPlan = planned(capabilities, () => engine.engine.previewJobs(names, [...given], checked.texts));
  const jobs = jobPlan.jobs.map((job) => ({
    ...job,
    out: path.join(out, job.folder),
  }));
  return withWork(capabilities, async (work) => {
    // What the drawing of each chapter found: the engine joins it with the order pass.
    const timing = new Map<number, Diagnostic[]>();
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    const drawn: { job: (typeof jobs)[number]; scene: string; pages: Sheet[] }[] = [];
    for (const job of jobs) {
      const scene = path.join(work, `${job.folder}.scene`);
      const chapter = await drawChapter(
        capabilities,
        repository,
        folder,
        project,
        job.chapter,
        narrationAt(n, job.chapter),
        defaultVoice,
        scene,
        files,
      );
      timing.set(job.chapter, [...(timing.get(job.chapter) ?? []), ...chapter.findings]);
      if (!chapter.ok) continue;
      // One task for each contact sheet, so that the idle workers of the pool draw too.
      const pages = onDisk(capabilities, repository, engine.engine.previewPlan(chapter.timeline, job.cue));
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
          }),
        ),
      ),
    );
    const written = (await Promise.all(writes)).flat();
    const ok = await endPreview(capabilities, repository, project, checked, timing, written);
    if (!ok) return false;
    return jobPlan.thumbnail ? previewThumbnail(capabilities, repository, folder, project, out, files) : true;
  });
}

/** The scene of the thumbnail of `project`: its thunk imports its module in Node, and the module
 * draws one frame. A Left has the diagnostics. */
async function nativeThumbnail(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  project: ResolvedVideo,
  files?: Host | null | undefined,
): Promise<Either<Diagnostic[], Uint8Array<ArrayBuffer>>> {
  const hostFiles = files ?? repositoryHost(capabilities, repository, folder);
  const module = await thumbnailModule(capabilities, project, hostFiles);
  if (module._tag === "Left") return module;
  return thumbnailScene(project, module.right, hostFiles);
}

/** `aula preview <out> thumbnail`: draws the thumbnail of the video into
 * `<out>/thumbnail.png` and prints its path, or prints its errors. */
async function previewThumbnail(
  capabilities: Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>,
  repository: string,
  folder: string,
  project: ResolvedVideo,
  out: string,
  files?: Host | null | undefined,
): Promise<boolean> {
  const drawn = await nativeThumbnail(capabilities, repository, folder, project, files);
  if (drawn._tag === "Left") {
    await printDiagnostics(capabilities, repository, drawn.left.filter(isError), (text) => capabilities.log.out(text));
    return false;
  }
  const engine = await getEngineMemoized(capabilities);
  const file = engine.engine.previewThumbnailFile(out);
  await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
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
 * (its name with `.srt` in place of `.mp4`); `"off"` none. It keeps no narration. The voice is
 * `--voice` (`givenVoice`) when given, else the voice that the resolved theme recommends, checked by
 * `run-voice`. Its notice, and the notice of the video, are `run-notice`: the log prints the
 * notice of the voice when its licence needs one. The engine's `exportPlan` gives the files and
 * the ffmpeg arguments; the file has the notice in its `comment` and `copyright` tags. */
export async function exportVideo(
  capabilities: Capabilities<Draw | NarratorCapability | SpawnCapability>,
  repository: string,
  folder: string,
  project: ResolvedVideo,
  out: string,
  format: VideoFormat,
  captions: CaptionsMode | null | undefined,
  hostFiles?: Host | null | undefined,
  givenVoice?: string | null | undefined,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const file = planned(capabilities, () => engine.engine.exportPath(repository, out));
  const chosen = planned(capabilities, () =>
    engine.site.runVoice(givenVoice, project.theme.narration.narrator, project.language),
  );
  const voice = chosen.id;
  if (chosen.notice != null) capabilities.log.out(chosen.notice);
  const names = chapterNames(project);
  const files = hostFiles ?? repositoryHost(capabilities, repository, folder);
  // The checks of `aula check` first: an error means no output (ADR 10). Warnings print, and do
  // not stop it.
  // An open move is an error too: a video has no hold for a move that is not written.
  const thumbnail = await nativeThumbnail(capabilities, repository, folder, project, files);
  const parts = thumbnail._tag === "Left" ? thumbnail.left : [];
  const checked = await checkProjectLines(capabilities, repository, folder, project, [], false, parts, true, files);
  printCheckLines(capabilities, checked.lines);
  const stop = engine.engine.exportCheck(project.id, checked.ok);
  printCheckLines(capabilities, stop.lines);
  if (!stop.ok) return false;
  // Before the narration, which takes minutes.
  await ffmpeg(capabilities, ["-version"]);

  return withWork(capabilities, async (work) => {
    const cues = narrationScript(capabilities, project, texts(project, files));
    const narrator = await projectNarrator(capabilities, project, voice, files);
    const narrated = await narrate(capabilities, narrator, cues);
    const scenes = engine.engine.exportScenes(work, [...names]);
    const drawn: DrawnTimeline[] = [];
    const problems: Diagnostic[] = [];
    const drawnLines: Parameters<typeof engine.engine.exportDrawnStop>[0] = [];
    let done = 0;
    for (const [index, name] of names.entries()) {
      const narration = narrated[index]?.narration;
      if (narration == null) throw new Error(`no narration of chapter ${String(index)}`);
      const chapter = await drawChapter(
        capabilities,
        repository,
        folder,
        project,
        index,
        narration,
        voice,
        scenes[index] ?? "",
        files,
      );
      if (chapter.ok) drawn[index] = chapter.timeline;
      else problems.push(...chapter.findings);
      done += 1;
      const drawnLine = { done, total: names.length, name, ok: chapter.ok };
      drawnLines.push(drawnLine);
      capabilities.log.out(engine.engine.exportLine({ tag: "drawn", val: drawnLine }));
    }
    if (engine.engine.exportDrawnStop(drawnLines)) {
      await printDiagnostics(capabilities, repository, problems, (text) => capabilities.log.out(text));
      return false;
    }
    // The audio: each chapter mixed by the engine, with the waits of its narration and its music.
    const { samples, sampleRate } = await videoAudio(capabilities, project, narrated, drawn);
    capabilities.log.out(engine.engine.exportLine({ tag: "narrated", val: samples.length / sampleRate }));
    await getTaggerMemoized(capabilities, project.language);
    const video = engine.engine.videoTimeline(
      drawn.map((val) => ({ tag: "drawn", val })),
      format.fps,
      project.language,
    );
    const { theme } = project;
    const notice = engine.site.runNotice(voice, noticeText(theme.picture.notice));
    const plan = engine.engine.exportPlan(video, {
      work,
      out: file,
      chapters: names,
      format,
      captions,
      captionsOn: theme.captions.on,
      captionSize: theme.captions.size,
      captionColors: theme.captions.colors,
      background: theme.picture.background,
      ...(notice == null ? {} : { notice }),
      language: project.language,
      clips: await clipFiles(capabilities, repository, video),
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
          frames: chapter.frames,
          ffmpeg: chapter.ffmpeg,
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
  if (project.music === false) return exportAudio(capabilities, null, chapters);
  const { track } = project.music;
  const picked = pickBed(capabilities, track, project.music.seed);
  const { mix } = await getCatalogMemoized(capabilities);
  const bed = loadMusicBed(capabilities, track, await musicStems(capabilities, picked.files), mix);
  const music = { bed: picked.name, seed: project.music.seed };
  const engine = await getEngineMemoized(capabilities);
  capabilities.log.out(engine.engine.exportLine({ tag: "music", val: music }));
  return exportAudio(capabilities, bed, chapters);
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
