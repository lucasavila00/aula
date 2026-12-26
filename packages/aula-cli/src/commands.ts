// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them). A failure that stops a command is thrown where it happens (Problems or an
// error) and goes up to the CLI entry, which prints it. Warnings do not change the result, except
// in `check` with the warnings-are-errors mode (#1409), where each warning becomes an error.
//
// The commands take the project that the CLI entry loaded, call the project operations of
// aula-video and print their results. `check` first runs the order pass (no clock), then
// times the moves on the predicted clock (#1362, #1384: the duration predictor of aula-voice
// alone, with no sound), so it prints the same kind of timing warnings as
// `aula timeline`. `timeline` and `preview` time the cues on the same predicted clock, and
// `preview` draws on it; `export` draws on the narration. Work files (the scene files) go to a
// temporary folder that the command removes. A result goes to the path that the command takes.

import type { HttpCapability, LogCapability } from "aula-engine/capability";
import type { Finding } from "aula-engine/contract";
import { Parsers as ContractParsers } from "aula-engine/parsers";
import path from "node:path";

import { printErrors } from "@beff/client";
import { Capabilities } from "@beff/diy";

import { type LazyVideo, resolveChapters, noticeText, type ResolvedVideo } from "@beff/aula";
import {
  chapterNames,
  definedAt,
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
  type VideoFormat,
  type Host,
  planned,
  settled,
  type AssetsCapability,
  type RunStorageCapability,
  getEngineMemoized,
  type SceneFile,
} from "aula-engine";
import { playlistChecks } from "aula-music";
import { type NarratedChapter, projectNarrator, type NarratorCapability } from "aula-voice";
import {
  type ChapterWork,
  type DrawKeeps,
  type DrawnChapter,
  checkTimed,
  checkedChapter,
  clockPredicted,
  checkModel,
  checkVideo,
  exportAudio,
  inChapterOrder,
  narrationAt,
  targetChapters,
  texts,
  type Checked,
  type SnapshotVideoData,
  type VideoTimeline,
  videoTimeline,
} from "aula-video";
import { type BundleCapability, thumbnailModule, thumbnailScene } from "aula-project";
import { diskPath, type SiteCapability } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";
import type {
  DrawCapability,
  EnvCapability,
  FfmpegCapability,
  IsolatesCapability,
  RepositoryModulesCapability,
  TypeCheckCapability,
} from "./capabilities.ts";
import { chapterIsolates, type ChapterPrint } from "./chapter-isolates.ts";

import { duration, ffmpeg, hasAudio, quiet, succeeded } from "./media.ts";
import { exportHost } from "./export-host.ts";
import { narrate } from "./narrate.ts";

import { musicBed } from "./mix.ts";
import { tempFolder } from "./temp.ts";
import { cliVersion } from "./package.ts";
import { repositoryPartsOf, repositoryRuleFindings, withRepository } from "./repository-load.ts";

/** The capabilities of the commands that draw frames. */
type Draw = AssetsCapability | EnvCapability | FsCapability | LogCapability | NarratorCapability | RunStorageCapability;

/** One finding of the check of a repository: `finding` is in the metadata file of `aula build --for-server`. */
export interface CheckFinding {
  readonly severity: Diagnostic["severity"];
  readonly finding: Finding;
}

/** The findings `diagnostics` of `video`: each of the chapter that threw it, else of `chapterNumber`. */
const findingsOf = (
  video: string | null | undefined,
  chapterNumber: number | null | undefined,
  diagnostics: readonly Diagnostic[],
): CheckFinding[] =>
  diagnostics.map(({ severity, message, hint, code, location, chapter }) => ({
    severity,
    finding: {
      video,
      chapterNumber: chapter ?? chapterNumber,
      message,
      fix: hint === "" ? null : hint,
      rule: code,
      file: location?.file,
      line: location?.line,
    },
  }));

/** The findings of the checked model `model` of `video`: those of the video, then those of each chapter and
 * its items. Chapter numbers count the title card as 0. */
const findingsOfModel = (video: string, model: VideoTimeline): CheckFinding[] => [
  ...findingsOf(video, null, model.findings),
  ...model.chapters.flatMap((chapter, index) =>
    findingsOf(video, index + 1, [...chapter.findings, ...chapter.items.flatMap((item) => item.findings)]),
  ),
];

/** The findings `left` of a repository that does not load. They have no video: the file says where each one is. */
export const loadFindings = (left: readonly Diagnostic[]): CheckFinding[] => findingsOf(null, null, left);

/** What the check drew of a video, for the steps after it: they draw nothing on the clock of the check again. */
export interface VideoDraws {
  /** Each chapter, the title card first, on the clock of the live voice: with `keeps` "scene". */
  chapters: readonly DrawnChapter[] | null | undefined;
  /** The scene of its thumbnail. */
  thumbnail: SceneFile;
}

/** What the check of a repository gives. */
export type RepositoryCheck =
  | {
      ok: false;
      /** The findings of the videos in their order, then those of the repository. */
      findings: CheckFinding[];
    }
  | {
      ok: true;
      findings: CheckFinding[];
      /** Each video that was checked whole, by its id. */
      drawn: ReadonlyMap<string, VideoDraws>;
      /** The JSON of the snapshot, with `keeps` "files". */
      snapshot: string | null | undefined;
    };

/** What `checkRepository` checks, and how it prints it. */
export interface RepositoryCheckOptions {
  folder: string;
  /** The chapters of `aula check <chapter> ...`: every chapter when empty. */
  only: readonly string[];
  json: boolean;
  videoId?: string | null | undefined;
  /** True for the check of a plain `aula build`, which prints no `next:` line. */
  site: boolean;
  /** What the check keeps of each chapter that it draws: "scene" for a site whose sentences the browser speaks, and
   * "files" for the snapshot of the videos. */
  keeps: DrawKeeps;
  /** Each prebuilt voice must be one that this computer speaks (`aula build --prebuilt`). */
  prebuilt: boolean;
}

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

/** Writes the scene file `file`, and the files of its pictures in the same folder, each with its
 * name: the renderer reads them there. */
export async function writeScene(
  capabilities: Capabilities<FsCapability>,
  file: string,
  { bytes, pictures }: SceneFile,
): Promise<void> {
  await capabilities.fs.writeFile(file, bytes);
  for (const picture of pictures) {
    await capabilities.fs.writeFile(path.join(path.dirname(file), picture.name), picture.bytes);
  }
}

/** Draws chapter `index` against its `narration`, and writes its scene file to `file`. An
 * open move runs as a hold. The callers report the problems that stopped it, and go on. */
async function drawChapter(
  capabilities: Capabilities<FsCapability>,
  work: ChapterWork,
  project: ResolvedVideo,
  index: number,
  narration: Narration,
  file: string,
): Promise<Drawn> {
  const drawn = await work.draw(project.id, index, narration, "scene");
  if (drawn.scene == null || drawn.timeline == null) return { ok: false, findings: drawn.diagnostics };
  await writeScene(capabilities, file, drawn.scene);
  return { ok: true, findings: drawn.diagnostics, timeline: drawn.timeline };
}

/** The files of the clips of `video` on the disk (their paths are from `repository`, the working directory of the
 * run, as the host names them), and whether ffmpeg finds sound in each. */
function clipFiles(
  capabilities: Capabilities<FfmpegCapability | FsCapability | RunStorageCapability>,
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
const onDisk = (
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  sheets: readonly Sheet[],
): Sheet[] =>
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
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | NarratorCapability>,
  project: ResolvedVideo,
  given: readonly string[],
  files: Host,
  work: ChapterWork,
): Promise<VideoTimeline> {
  return await videoTimeline(capabilities, project, files, work, given, [], false, false);
}

/** Prints the stdout and stderr lines of a check-run step. */
function printCheckLines(capabilities: Capabilities<LogCapability>, lines: CheckLines): void {
  capabilities.log.progress?.(null);
  for (const line of lines.err) capabilities.log.err(line);
  for (const line of lines.out) capabilities.log.out(line);
}

/** Shows the progress lines of a check-run step. */
function showProgress(capabilities: Capabilities<LogCapability>, lines: CheckLines): void {
  for (const line of lines.err) capabilities.log.progress?.(line);
}

/** What a check uses, besides the log. */
type CheckCapability = AssetsCapability | NarratorCapability | RunStorageCapability;

/** `aula check`: every check, with no frames, on `project` (on its chapters `only`, when given):
 * the order pass, and with no error the timing on the predicted clock (#1362, #1384: the duration
 * predictor of aula-voice alone, whatever the voice of the run) with its warnings (narration
 * waits, slow moves, long paragraphs and fast chapters). After the findings, it prints a note for
 * each word of the narration of those chapters whose reading is not clear: a note does not change
 * the result. With `json`, it prints one JSON object in place of the text: the counts, the findings
 * and the notes. When the `warningsAreErrors` of the repository's `aula.json` is true (#1409, #1652), each warning
 * of the model becomes an error here — this one funnel for the text, the JSON and the exit code —
 * after every pass has run; `timeline`, `preview` and `export` do not take this form. `parts`
 * has the diagnostics of the lazy parts, which the caller runs (ADR 16). `ok` is false when it
 * found an error, and `lines` are the lines that it prints. With `openMovesAreErrors` (`aula
 * export`), each open move is an error. */
async function checkProjectLines(
  capabilities: Capabilities<CheckCapability>,
  project: ResolvedVideo,
  only: readonly string[],
  json: boolean,
  parts: readonly Diagnostic[],
  openMovesAreErrors: boolean,
  files: Host,
  work: ChapterWork,
): Promise<{ ok: boolean; lines: CheckLines }> {
  const engine = await getEngineMemoized(capabilities);
  const model = await checkModel(capabilities, project, files, work, only, parts, openMovesAreErrors);
  using checks = new engine.report.CheckRun(project.id, [project.id], json, project.warningsAreErrors, false);
  checks.checked(0, model);
  const end = checks.end();
  return { ok: end.ok, lines: end.lines };
}

/** `aula check`: checks the videos of the entry module of the repository `folder` (a video, or a playlist in
 * the order of its `videos`), prints each result, and is
 * false when any fail. Chapters need one video: the repository gives one, or `videoId` (`--video <id>`)
 * picks one of its videos, as the engine's `runVideos` picks it for `timeline`, `preview` and `export`; the
 * picked video is the one `resolveVideos` derived from the playlist module, so the theme parts of the playlist
 * apply to it. With no `videoId`, it checks every video of a
 * playlist, and takes no chapters. A playlist of more than one video prints progress
 * and a short summary on stderr. All the videos run at the same time.
 * In a playlist a cue that fails fails only its video, and the other videos give their results. The
 * results print at the end in the order of the repository, and a progress line on stderr
 * (`checking N/M <id>`, when stderr is a terminal) follows the start of each video, and one its end. A Left has the errors of a
 * repository that does not load. */
export async function checkRepository(
  capabilities: Capabilities<
    | AssetsCapability
    | NarratorCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | BundleCapability
    | IsolatesCapability
    | RepositoryModulesCapability
    | SiteCapability
    | TypeCheckCapability
  >,
  cwd: string,
  { folder, only, json, videoId, site, keeps, prebuilt }: RepositoryCheckOptions,
): Promise<Either<Diagnostic[], RepositoryCheck>> {
  capabilities.log.progress?.("loading the repository");
  return await withRepository(
    capabilities,
    cwd,
    folder,
    {
      rules: true,
      folderLabel: path.relative(cwd, folder) || ".",
      command: "check",
      prebuilt,
      only: videoId,
      one: only.length > 0,
    },
    async (built): Promise<Either<Diagnostic[], RepositoryCheck>> => {
      const engine = await getEngineMemoized(capabilities);
      const listed = built.loaded.videos;
      // The videos of the check (`run-videos` of the run that loaded the repository): with
      // `--video <id>` only that one, as the commands of one video pick theirs.
      const videos = built.ids.map((id) => listed.find((video) => video.id === id) ?? fault(`no listed video ${id}`));
      // The snapshot data of each video that the check makes, by id (with `keeps` "files").
      const snapshots = new Map<
        string,
        { checked: VideoTimeline; snapshot: SnapshotVideoData; thumbnail: SceneFile }
      >();
      const drawn = new Map<string, VideoDraws>();
      const collected: CheckFinding[] = [];
      using checks = new engine.report.CheckRun(
        path.basename(folder),
        [...built.ids],
        json,
        built.declared.warningsAreErrors,
        site,
      );

      // The chapters that the run asks for: chapters need one video. A wrong one fails its check.
      const [first] = videos;
      const askedChapters = async () => (first == null ? null : targetChapters(capabilities, first, only, false));
      const targets = await settled(askedChapters());
      const asked = targets._tag === "Right" ? targets.right : null;
      using work = chapterIsolates(capabilities, built, asked);
      // The chapters of a video load one time, when its check starts (a keyed lazy, ADR 17).
      await using lazies = Lazy.scope();
      const chapters = lazies.keyed(async (id: string): Promise<Either<Error, ResolvedVideo>> => {
        const video = videos.find((each) => each.id === id) ?? fault(`no checked video ${id}`);
        try {
          if (targets._tag === "Left") throw targets.left;
          return { _tag: "Right", right: await resolveChapters(video, targets.right) };
        } catch (error: unknown) {
          if (!(error instanceof Error)) throw error;
          return { _tag: "Left", left: error };
        }
      });
      // A check of whole videos reads the lazy parts from the bundle of the repository, as `aula build`
      // does (ADR 16): the one bundle of the repository. It draws each thumbnail, so it finds a thumbnail
      // that throws. A video whose chapters do not resolve fails in its own check.
      if (only.length === 0) capabilities.log.progress?.("drawing the thumbnails");
      const parts = only.length > 0 ? null : await repositoryPartsOf(capabilities, built, built.ids);
      // Two videos of the repository can have one `linkId`, so the check of one video reads all of them.
      const links = capabilities.site.linkIds(
        listed.map((video) => {
          const { file, line, col } = definedAt(video, built.host);
          return { id: video.id, linkId: video.linkId, place: { file, line, col } };
        }),
        built.declared.cloud != null,
      );
      const linkFindings = new Map(listed.map(({ id }, at) => [id, links[at]]));
      const errors = new Set<Error>();
      const failedVideo = (index: number, { id }: LazyVideo, error: Error): (() => void) => {
        // A stopped engine gives its one error to each video after it: the first one reports it.
        if (errors.has(error)) return () => undefined;
        errors.add(error);
        const diagnostics = diagnosticsOf(capabilities, error, built.host);
        collected.push(...findingsOf(id, null, diagnostics));
        return () => showProgress(capabilities, checks.failed(index, diagnostics));
      };
      const { working } = capabilities.log;
      // It gives the function that reports the check: the reports are in the order of the playlist.
      const checkOne = async (video: LazyVideo, index: number): Promise<() => void> => {
        const chapterLoad = await chapters(video.id);
        if (chapterLoad._tag === "Left") return failedVideo(index, video, chapterLoad.left);
        try {
          const own = parts?.get(video.id);
          const link = parts == null ? null : linkFindings.get(video.id);
          const made = await checkVideo(
            capabilities,
            chapterLoad.right,
            built.host,
            work,
            only,
            [...(link == null ? [] : [link]), ...(own?.findings ?? [])],
            keeps,
            working == null ? null : (line) => working(`${video.id}: ${line}`),
          );
          collected.push(...findingsOfModel(video.id, made.model));
          if (own?.thumbnail != null) {
            drawn.set(video.id, { chapters: made.drawn, thumbnail: own.thumbnail });
          }
          if (made.snapshot != null) {
            const thumbnail = own?.thumbnail ?? (await snapshotThumbnail(capabilities, chapterLoad.right, built.host));
            snapshots.set(video.id, { checked: made.model, snapshot: made.snapshot, thumbnail });
          }
          return () => showProgress(capabilities, checks.checked(index, made.model));
        } catch (error: unknown) {
          if (!(error instanceof Error)) throw error;
          return failedVideo(index, video, error);
        }
      };

      // Every video starts now, in the order of the playlist.
      const running = videos.map((video, index) => {
        showProgress(capabilities, checks.started(index));
        return settled(checkOne(video, index));
      });
      for (const [index, check] of running.entries()) {
        const report = await check;
        if (report._tag === "Left") throw report.left;
        report.right();
        capabilities.log.progress?.(`checked ${String(index + 1)}/${String(videos.length)} ${videos[index]?.id ?? ""}`);
      }
      work.print();

      // The playlist hooks of the rules: one call with every video of the check (two videos with
      // the same music bed). An error of a rule fails the check.
      const stopped = engine.stop.error != null;
      const found = stopped ? [] : playlistChecks(capabilities, videos, built.host);
      // The repository hooks of the rules: one call with the files of the repository.
      const files = stopped || only.length > 0 ? [] : await repositoryRuleFindings(capabilities, built, built.ids);
      const playlistFindings = [...found, ...files];
      collected.push(...findingsOf(null, null, playlistFindings));
      const placeOf = ({ finding: { video } }: CheckFinding): number =>
        video == null ? built.ids.length : built.ids.indexOf(video);
      const inOrder = collected.toSorted((a, b) => placeOf(a) - placeOf(b));
      const { warningsAreErrors } = built.declared;
      const findings = inOrder.map((one) => (warningsAreErrors ? { ...one, severity: "error" as const } : one));
      showProgress(capabilities, checks.playlist(path.basename(folder), playlistFindings));
      const end = checks.end();
      printCheckLines(capabilities, end.lines);
      if (!end.ok) return { _tag: "Right", right: { ok: false, findings } };
      let text: string | null | undefined = null;
      if (keeps === "files") {
        const checked = built.ids.map((id) => {
          const made = snapshots.get(id) ?? fault(`the snapshot of ${id} was not made`, "report it");
          return {
            checked: made.checked,
            description: made.snapshot.description,
            narrator: made.snapshot.narrator,
            language: made.snapshot.language,
            notice: made.snapshot.notice,
            captions: made.snapshot.captions,
            music: made.snapshot.music,
            titleCard: made.snapshot.titleCard,
            titleScript: made.snapshot.titleScript,
            titleTimeline: made.snapshot.titleTimeline,
            thumbnail: made.thumbnail.bytes,
            chapters: made.snapshot.chapters.map((chapter) => ({
              scene: chapter.scene,
              script: chapter.script,
              clips: chapter.clips,
              files: chapter.files,
            })),
          };
        });
        text = engine.engine.checkSnapshot(await cliVersion(capabilities), checked);
      }
      return { _tag: "Right", right: { ok: true, findings, drawn, snapshot: text } };
    },
  );
}

/** `aula timeline`: the one text view of a video, for the agent that makes it: the storyboard
 * header, then each chapter (all when none is given; `<chapter>:<line>` gives only the items of the
 * paragraph of that line) with its metaphor, its camera mode and each of its items (paragraph,
 * `say`, move and `embed`) with its line, its second on the narrator's clock and its note, each
 * finding of `aula check` under its item, the notes, the pace of each chapter and of the video, and
 * the count line of `check`. With `json`, the model, as one JSON object. False when its chapters
 * have an error. */
export async function timeline(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | LogCapability | NarratorCapability>,
  project: ResolvedVideo,
  given: readonly string[],
  json: boolean,
  files: Host,
  work: ChapterWork & ChapterPrint,
): Promise<boolean> {
  const model = await modelOf(capabilities, project, given, files, work);
  work.print();
  const engine = await getEngineMemoized(capabilities);
  capabilities.log.write(json ? engine.engine.timelineJson(model) : engine.engine.timelineText(model));
  return model.errors === 0;
}

/** The lines at the end of a preview (`preview-end`): the errors and the count line when a
 * chapter stopped it, or one line for each chapter folder, the thumbnail, and the count line
 * when a count is not 0. */
async function endPreview(
  capabilities: Capabilities<AssetsCapability | LogCapability | RunStorageCapability>,
  project: ResolvedVideo,
  checked: Checked,
  timing: ReadonlyMap<number, readonly Diagnostic[]>,
  written: readonly string[],
  notes: number,
  thumbnail?: string | null | undefined,
): Promise<boolean> {
  const chapters = [...checked.chapters.entries()].map(([index]) => ({
    index,
    chapter: checkedChapter(project, checked, index, {}),
  }));
  const timings = [...timing.entries()].map(([chapter, findings]) => ({ chapter, findings: [...findings] }));
  const engine = await getEngineMemoized(capabilities);
  const end = engine.engine.previewEnd(
    { name: project.id, video: checked.video, chapters },
    timings,
    [...written],
    thumbnail,
    notes,
  );
  capabilities.log.progress?.(null);
  for (const line of end.lines.out) capabilities.log.out(line);
  for (const line of end.lines.err) capabilities.log.err(line);
  return end.ok;
}

/** `aula preview`: checks the chapters (all, or the given ones) with the order pass, then draws
 * them on the narrator's clock into `<out>/<chapter>/` (or `<chapter>-L<line>/`, the frames of
 * that paragraph): one still for each move, motion stills every 0.5 seconds, and contact sheets.
 * The pictures are the frames of the scene that the engine gives. It writes only PNG files. It
 * prints the errors that stop it, or one line for each chapter folder and the thumbnail, then the
 * count line when a count is not 0: `aula timeline` shows each finding under its item. With
 * `noGuides` the stills leave out the dashed guide of the safe area, so each still is the frame
 * as the player and the export show it. */
export async function preview(
  capabilities: Capabilities<Draw | DrawCapability>,
  repository: string,
  project: ResolvedVideo,
  out: string,
  given: readonly string[],
  noGuides: boolean,
  files: Host,
  work: ChapterWork & ChapterPrint,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const names = chapterNames(project);
  const targets = planned(capabilities, () => engine.engine.previewTargets(names, [...given]));
  if (targets.thumbnailOnly) return previewThumbnail(capabilities, project, out, files);
  const only = targets.chapters == null ? null : [...targets.chapters];
  const {
    checked,
    cues,
    timed: clocked,
  } = await checkTimed(
    capabilities,
    project,
    files,
    work,
    only,
    async (script) => {
      const timed = await clockPredicted(capabilities, project, files, work, script, only, null);
      if (timed.unspoken.size > 0) throw new Problems([...timed.unspoken.values()].flat());
      return timed;
    },
    // The thumbnail is drawn last, from its module (`previewThumbnail`).
    [],
    null,
  );
  // Only an error of the chapters that it draws stops the preview (and then there is no clock).
  if (clocked == null) {
    work.print();
    return endPreview(capabilities, project, checked, new Map(), [], 0);
  }
  const n = clocked.narrations;
  const scope = only == null ? undefined : Uint32Array.from(only);
  const notes = engine.engine.wordNotes(
    cues,
    scope,
    clocked.unclear.map((chapter) => chapter.map((cue) => [...cue])),
  );
  const jobPlan = planned(capabilities, () => engine.engine.previewJobs(names, [...given], checked.texts));
  const jobs = jobPlan.jobs.map((job) => ({
    ...job,
    out: path.join(out, job.folder),
  }));
  return withWork(capabilities, async (temporary) => {
    // What the drawing of each chapter found: the engine joins it with the order pass.
    const timing = new Map<number, Diagnostic[]>();
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    const drawn: { job: (typeof jobs)[number]; scene: string; pages: Sheet[] }[] = [];
    const chapters = await inChapterOrder(
      jobs.map(async (job) => {
        const scene = path.join(temporary, `${job.folder}.scene`);
        const chapter = await drawChapter(capabilities, work, project, job.chapter, narrationAt(n, job.chapter), scene);
        return { job, scene, chapter };
      }),
    );
    work.print();
    for (const { job, scene, chapter } of chapters) {
      timing.set(job.chapter, [...(timing.get(job.chapter) ?? []), ...chapter.findings]);
      if (!chapter.ok) continue;
      // One job for each contact sheet, so that each thread that draws has work.
      const pages = onDisk(capabilities, repository, engine.engine.previewPlan(chapter.timeline, job.cue));
      drawn.push({ job, scene, pages });
    }
    const writes = drawn.map(({ job, scene, pages }) =>
      Promise.all(
        pages.map((page) =>
          capabilities.draw.pictures({
            scene,
            out: job.out,
            page,
            guides: !noGuides,
          }),
        ),
      ),
    );
    const written = (await Promise.all(writes)).flat();
    let thumbnail: string | null | undefined;
    if (jobPlan.thumbnail) {
      const made = await thumbnailFile(capabilities, project, temporary, out, files);
      if (made._tag === "Left") {
        const problems = engine.report.renderDiagnostics(made.left.filter(isError));
        if (problems !== "") capabilities.log.out(problems.trimEnd());
        return false;
      }
      thumbnail = made.right;
    }
    return endPreview(capabilities, project, checked, timing, written, notes.length, thumbnail);
  });
}

/** The scene of the thumbnail of `project`: its thunk imports its module, and the module draws
 * one frame. A Left has the diagnostics. */
async function nativeThumbnail(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  files: Host,
): Promise<Either<Diagnostic[], SceneFile>> {
  const module = await thumbnailModule(capabilities, project, files);
  if (module._tag === "Left") return module;
  return thumbnailScene(project, module.right, files);
}

/** The thumbnail of `project` for the snapshot of a check of some chapters, which does not check it. */
async function snapshotThumbnail(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  files: Host,
): Promise<SceneFile> {
  const drawn = await nativeThumbnail(capabilities, project, files);
  if (drawn._tag === "Left") throw new Problems(drawn.left);
  return drawn.right;
}

/** Writes the thumbnail of `project` into `<out>/thumbnail.png` and gives its path, or its
 * diagnostics. Its scene file goes into the folder `work`. */
async function thumbnailFile(
  capabilities: Capabilities<AssetsCapability | DrawCapability | FsCapability | RunStorageCapability>,
  project: ResolvedVideo,
  work: string,
  out: string,
  files: Host,
): Promise<Either<Diagnostic[], string>> {
  const drawn = await nativeThumbnail(capabilities, project, files);
  if (drawn._tag === "Left") return drawn;
  const engine = await getEngineMemoized(capabilities);
  const file = engine.engine.previewThumbnailFile(out);
  await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
  const scene = path.join(work, "thumbnail.scene");
  await writeScene(capabilities, scene, drawn.right);
  await capabilities.fs.writeFile(file, await capabilities.draw.firstFrame(scene));
  return { _tag: "Right", right: file };
}

/** `aula preview <out> thumbnail`: draws the thumbnail of the video into
 * `<out>/thumbnail.png` and prints its path, or prints its errors. */
async function previewThumbnail(
  capabilities: Capabilities<
    AssetsCapability | DrawCapability | EnvCapability | FsCapability | LogCapability | RunStorageCapability
  >,
  project: ResolvedVideo,
  out: string,
  files: Host,
): Promise<boolean> {
  const made = await withWork(capabilities, (work) => thumbnailFile(capabilities, project, work, out, files));
  if (made._tag === "Left") {
    const engine = await getEngineMemoized(capabilities);
    const problems = engine.report.renderDiagnostics(made.left.filter(isError));
    if (problems !== "") capabilities.log.out(problems.trimEnd());
    return false;
  }
  capabilities.log.out(made.right);
  return true;
}

/** `aula export`: runs `aula check` on the video first, with each open move an error (`check`:
 * it stops on an error, ADR 10), then narrates the script with the narrator, draws every chapter on the narration, in parallel, at the size and rate of
 * `format` (the engine's `exportFormat`), puts the waits of the narration into its
 * audio, and writes `file`: one H.264 and AAC MP4 file. Its captions (`captions`): with none,
 * a clean picture and a `mov_text` subtitle track in the language of the video
 * (`project.language`), on by default; `"picture"` draws them in the picture, in the style of
 * `theme.captions` (with `theme.captions.on` false, as `"track"`); `"track"` gives a clean picture
 * and a `mov_text` subtitle track in the language of the video (`project.language`); `"srt"` a
 * clean picture and an SRT file next to `file`
 * (its name with `.srt` in place of `.mp4`); `"off"` none. It keeps no narration. The voice is
 * the initial narrator; with no host it must be a live voice (`voice-not-live`). The engine's `exportPlan` gives
 * the files and the ffmpeg arguments; the file has the notice of the video in its `comment` and `copyright` tags. With
 * `hostUrl` (`--host-url`), the speech is that of the host, and the host
 * keeps the video of each chapter by its hash: a chapter that it has is not drawn. */
export async function exportVideo(
  capabilities: Capabilities<Draw | DrawCapability | FfmpegCapability | HttpCapability | SiteCapability>,
  repository: string,
  project: ResolvedVideo,
  out: string,
  format: VideoFormat,
  captions: CaptionsMode | null | undefined,
  files: Host,
  work: ChapterWork & ChapterPrint,
  hostUrl?: string | null | undefined,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const file = planned(capabilities, () => engine.engine.exportPath(repository, out));
  const { narrator: voice } = project.theme.narration;
  // A host has the speech of each voice. This computer has only the live voice.
  const notLive = hostUrl == null ? capabilities.site.notLive([voice], project.language) : null;
  if (notLive != null) throw new Problems([notLive]);
  const names = chapterNames(project);
  // The checks of `aula check` first: an error means no output (ADR 10). Warnings print, and do
  // not stop it.
  // An open move is an error too: a video has no hold for a move that is not written.
  const thumbnail = await nativeThumbnail(capabilities, project, files);
  const parts = thumbnail._tag === "Left" ? thumbnail.left : [];
  const checked = await checkProjectLines(capabilities, project, [], false, parts, true, files, work);
  work.print();
  printCheckLines(capabilities, checked.lines);
  const stop = engine.engine.exportCheck(project.id, checked.ok);
  printCheckLines(capabilities, stop.lines);
  if (!stop.ok) return false;
  // Before the narration, which takes minutes.
  const ffmpegVersion = await ffmpeg(capabilities, ["-version"]);
  const host = hostUrl == null ? null : exportHost(capabilities, hostUrl);

  return withWork(capabilities, async (temporary) => {
    const cues = narrationScript(capabilities, project, texts(project, files));
    const narrator =
      host == null ? await projectNarrator(capabilities, project, files) : host.narrator(voice, project.language);
    const narrated = await narrate(capabilities, narrator, cues);
    const scenes = engine.engine.exportScenes(temporary, [...names]);
    const drawn: DrawnTimeline[] = [];
    const problems: Diagnostic[] = [];
    const drawnLines: Parameters<typeof engine.engine.exportDrawnStop>[0] = [];
    let done = 0;
    const chapters = await inChapterOrder(
      names.map(async (_, index) => {
        const narration = narrated[index]?.narration;
        if (narration == null) throw new Error(`no narration of chapter ${String(index)}`);
        return await drawChapter(capabilities, work, project, index, narration, scenes[index] ?? "");
      }),
    );
    work.print();
    for (const [index, chapter] of chapters.entries()) {
      if (chapter.ok) drawn[index] = chapter.timeline;
      else problems.push(...chapter.findings);
      done += 1;
      const drawnLine = { done, total: names.length, name: names[index] ?? "", ok: chapter.ok };
      drawnLines.push(drawnLine);
      capabilities.log.progress?.(engine.engine.exportLine({ tag: "drawn", val: drawnLine }));
    }
    if (engine.engine.exportDrawnStop(drawnLines)) {
      const text = engine.report.renderDiagnostics(problems);
      if (text !== "") capabilities.log.out(text.trimEnd());
      return false;
    }
    // The audio: each chapter mixed by the engine, with the waits of its narration and its music.
    const { samples, sampleRate } = await videoAudio(capabilities, project, narrated, drawn);
    const video = engine.engine.videoTimeline(
      drawn.map((val) => ({ tag: "drawn", val })),
      format.fps,
      project.language,
    );
    const { theme } = project;
    const notice = noticeText(theme.picture.notice);
    const plan = engine.engine.exportPlan(video, {
      work: temporary,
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
    const renderer = host == null ? null : await capabilities.draw.renderer();
    await Promise.all(
      plan.chapters.map(async (chapter, index) => {
        const scene = scenes[index] ?? "";
        const hash =
          renderer == null
            ? null
            : engine.engine.exportChapterHash(
                chapter,
                new Uint8Array(await capabilities.fs.readFile(scene)),
                renderer,
                ffmpegVersion,
              );
        if (hash != null && (await host?.readChapter(hash, chapter.video)) === true) return;
        const encoded = await capabilities.draw.clip({
          // The job goes to the renderer as JSON, which has no typed array.
          captions: chapter.captions.map(({ from, to, over }) => ({
            from,
            to,
            commands: [...over.commands],
            geometry: [...over.geometry],
          })),
          scene,
          out: chapter.video,
          width: format.width,
          height: format.height,
          frames: [...chapter.frames],
          ffmpeg: quiet(chapter.ffmpeg),
        });
        succeeded(encoded);
        if (hash != null) await host?.keepChapter(hash, chapter.video);
      }),
    );
    await capabilities.fs.mkdir(path.dirname(file), { recursive: true });
    await capabilities.fs.writeFile(plan.concat[0], plan.concat[1]);
    await capabilities.fs.writeFile(plan.captions[0], plan.captions[1], "utf8");
    await ffmpeg(capabilities, plan.ffmpeg);
    const seconds = await duration(capabilities, file);
    engine.engine.exportSync(file, seconds, video.end.seconds, format.fps);
    const music = project.music === false ? undefined : project.music.track;
    capabilities.log.out(engine.engine.exportLine({ tag: "result-line", val: { file, seconds, music } }));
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
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  project: ResolvedVideo,
  narrated: readonly NarratedChapter[],
  drawn: readonly DrawnTimeline[],
): Promise<{ samples: Float32Array<ArrayBuffer>; sampleRate: number }> {
  const chapters = drawn.map((placed, i) => {
    const chapter = narrated[i];
    if (!chapter) throw new Error(`no narration of chapter ${String(i)}`);
    return { timeline: placed, speeches: chapter.speeches };
  });
  return exportAudio(capabilities, await musicBed(capabilities, project.music), chapters);
}

/** Reads the snapshot `file` and checks its shape with Beff. A file that is not JSON or not a
 * snapshot is a `wrong-argument`. */
async function readSnapshot(capabilities: Capabilities<FsCapability>, file: string): Promise<string> {
  const text = await capabilities.fs.readFile(file, "utf8");
  const json = parseJson(text);
  if (json._tag === "Left") {
    throw wrongArgument(`${file}: ${json.left.message}`, "give a snapshot file written by `aula check --snapshot`");
  }
  const parsed = ContractParsers.Snapshot.safeParse(json.right);
  if (!parsed.success) {
    throw wrongArgument(
      `${file}: ${printErrors(parsed.errors)}`,
      "give a snapshot file written by `aula check --snapshot`",
    );
  }
  return text;
}

/** `aula diff`: compares the snapshot `base` (when given) with the snapshot `head` and prints the
 * JSON of what changed in each video and chapter. It reads only the snapshots: no repository, no
 * source file and no git. */
export async function diffSnapshots(
  capabilities: Capabilities<AssetsCapability | FsCapability | LogCapability | RunStorageCapability>,
  base: string | null | undefined,
  head: string,
): Promise<boolean> {
  const baseText = base == null ? undefined : await readSnapshot(capabilities, base);
  const headText = await readSnapshot(capabilities, head);
  const engine = await getEngineMemoized(capabilities);
  const text = planned(capabilities, () => engine.engine.diffSnapshots(baseText, headText));
  capabilities.log.write(text);
  return true;
}
