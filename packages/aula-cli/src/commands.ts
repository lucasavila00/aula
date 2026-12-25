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
import { Parsers as ContractParsers } from "aula-engine/parsers";
import path from "node:path";

import { printErrors } from "@beff/client";
import { Capabilities } from "@beff/diy";

import {
  type LazyVideo,
  namedVoices,
  resolveChapters,
  noticeText,
  renderChapter,
  type ResolvedVideo,
} from "@beff/aula";
import {
  chapterNames,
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
  getEngineMemoized,
  type SceneFile,
} from "aula-engine";
import { seriesChecks } from "aula-music";
import { type NarratedChapter, projectNarrator, type NarratorCapability } from "aula-voice";
import {
  checkTimed,
  chapterReadings,
  checkedChapter,
  clockPredicted,
  checkModel,
  checkModelSnapshot,
  exportAudio,
  narrationAt,
  targetChapters,
  texts,
  type Checked,
  type SnapshotVideoData,
  type VideoTimeline,
  videoTimeline,
} from "aula-video";
import { type EsbuildCapability, thumbnailModule, thumbnailScene } from "aula-project";
import { diskPath, type SiteCapability } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";
import type { DrawCapability, EnvCapability, FfmpegCapability, RepositoryModulesCapability } from "./capabilities.ts";

import { duration, ffmpeg, hasAudio, quiet, succeeded } from "./media.ts";
import { exportHost } from "./export-host.ts";
import { narrate } from "./narrate.ts";
import { Parsers } from "./parsers.ts";

import { musicBed } from "./mix.ts";
import { tempFolder } from "./temp.ts";
import { cliVersion } from "./package.ts";
import { repositoryRuleFindings, repositoryPartFindingsOf, withRepository } from "./repository-load.ts";

/** The capabilities of the commands that draw frames. */
type Draw = AssetsCapability | EnvCapability | FsCapability | LogCapability | NarratorCapability | RunStorageCapability;

/** One finding of the check of a repository, as `aula build --json-metadata` writes it to its metadata file: its
 * video (null: of the repository), its chapter (null: of the video or the repository), the message, the fix and
 * the name of its rule. */
export interface CheckFinding {
  readonly severity: Diagnostic["severity"];
  readonly video: string | null | undefined;
  readonly chapter: number | null | undefined;
  readonly message: string;
  readonly fix: string | null | undefined;
  readonly rule: string | null | undefined;
}

/** The findings `diagnostics` of `video` and `chapter`. */
const findingsOf = (
  video: string | null | undefined,
  chapter: number | null | undefined,
  diagnostics: readonly Diagnostic[],
): CheckFinding[] =>
  diagnostics.map(({ severity, message, hint, code }) => ({
    severity,
    video,
    chapter,
    message,
    fix: hint == null ? null : hint,
    rule: code == null ? null : code,
  }));

/** The findings of the checked model `model` of `video`: those of the video, then those of each chapter and
 * its items. Chapter numbers count the title card as 0. */
const findingsOfModel = (video: string, model: VideoTimeline): CheckFinding[] => [
  ...findingsOf(video, null, model.findings),
  ...model.chapters.flatMap((chapter, index) =>
    findingsOf(video, index + 1, [...chapter.findings, ...chapter.items.flatMap((item) => item.findings)]),
  ),
];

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

/** Draws chapter `index` against its `narration`, and writes its scene file to `scene`. An
 * open move runs as a hold. The callers report the problems that stopped it, and go on. */
async function drawChapter(
  capabilities: Capabilities<FsCapability>,
  project: ResolvedVideo,
  index: number,
  narration: Narration,
  voice: string,
  scene: string,
  files: Host,
): Promise<Drawn> {
  const built = renderChapter(project, index, {
    host: files,
    narration,
    voice,
  });
  if (!built.ok || built.value == null) return { ok: false, findings: built.diagnostics };
  await writeScene(capabilities, scene, built.value.scene);
  return { ok: true, findings: built.diagnostics, timeline: built.value.timeline };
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
): Promise<VideoTimeline> {
  return await videoTimeline(capabilities, project, files, given, [], false, false);
}

/** Prints the stdout and stderr lines of a check-run step. */
function printCheckLines(capabilities: Capabilities<LogCapability>, lines: CheckLines): void {
  capabilities.log.progress?.(null);
  for (const line of lines.err) capabilities.log.err(line);
  for (const line of lines.out) capabilities.log.out(line);
}

/** Shows the progress lines of a check-run step, when stderr is a terminal. */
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
): Promise<{ ok: boolean; lines: CheckLines }> {
  const engine = await getEngineMemoized(capabilities);
  const model = await checkModel(capabilities, project, files, only, parts, openMovesAreErrors);
  using checks = new engine.engine.CheckRun(project.id, [project.id], json, project.warningsAreErrors, false);
  checks.checked(0, model);
  const end = checks.end();
  return { ok: end.ok, lines: end.lines };
}

/** `aula check`: checks the videos of the entry module of the repository `folder` (a video, or a series in
 * the order of its `videos`), prints each result, and is
 * false when any fail. Chapters need one video: the repository gives one, or `videoId` (`--video <id>`)
 * picks one of its series, as the engine's `runVideos` picks it for `timeline`, `preview` and `export`; the
 * picked video is the one `resolveVideos` derived from the series module, so the theme parts of the series
 * apply to it. With no `videoId`, it checks every video of a
 * series, and takes no chapters. A series of more than one video prints progress
 * and a short summary on stderr. All the videos run at the same time.
 * In a series a cue that fails fails only its video, and the other videos give their results. The
 * results print at the end in the order of the repository, and a progress line on stderr
 * (`checking N/M <id>`, when stderr is a terminal) follows the start of each video. With `site`
 * (the checks of a plain `aula build`), it draws no thumbnail: the page draws them. With `snapshot`,
 * it writes one JSON snapshot of the checked videos to that file after a running check with no
 * error: no file is written when an error stops the check. With
 * `thumbnails`, it keeps the thumbnail scene of each checked video in that map. With `findings`, it adds each
 * finding to that list, in the order of the videos, then those of the repository. */
export async function checkRepository(
  capabilities: Capabilities<
    | AssetsCapability
    | NarratorCapability
    | FsCapability
    | RunStorageCapability
    | LogCapability
    | EsbuildCapability
    | RepositoryModulesCapability
    | SiteCapability
  >,
  cwd: string,
  folder: string,
  only: readonly string[],
  json: boolean,
  videoId?: string | null | undefined,
  site?: boolean | null | undefined,
  snapshot?: string | null | undefined,
  findings?: CheckFinding[] | null | undefined,
  thumbnails?: Map<string, SceneFile> | null | undefined,
  prebuilt?: boolean | null | undefined,
): Promise<boolean> {
  const found = await withRepository(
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
    async (built): Promise<Either<Diagnostic[], boolean>> => {
      const engine = await getEngineMemoized(capabilities);
      const listed = built.loaded.videos;
      // The videos of the check (`run-videos` of the run that loaded the repository): with
      // `--video <id>` only that one, as the commands of one video pick theirs.
      const videos = built.ids.map((id) => listed.find((video) => video.id === id) ?? fault(`no listed video ${id}`));
      // The snapshot data of each video that the check makes, by id (when `snapshot` is given).
      const snapshots = new Map<
        string,
        { checked: VideoTimeline; snapshot: SnapshotVideoData; thumbnail: SceneFile }
      >();
      const thumbnailScenes = new Map<string, SceneFile>();
      const collected: CheckFinding[] = [];
      using checks = new engine.engine.CheckRun(
        path.basename(folder),
        [...built.ids],
        json,
        built.declared.warningsAreErrors,
        site === true,
      );

      // The chapters of a video load one time, when its check starts (a keyed lazy, ADR 17).
      await using lazies = Lazy.scope();
      const chapters = lazies.keyed(async (id: string): Promise<Either<Error, ResolvedVideo>> => {
        const video = videos.find((each) => each.id === id) ?? fault(`no checked video ${id}`);
        try {
          const targets = targetChapters(capabilities, video, only, false);
          return { _tag: "Right", right: await resolveChapters(video, targets) };
        } catch (error: unknown) {
          if (!(error instanceof Error)) throw error;
          return { _tag: "Left", left: error };
        }
      });
      // A check of whole videos reads the lazy parts from the bundle of the repository, as `aula build`
      // does (ADR 16): the one bundle of the repository. `aula check` also draws each thumbnail, so it
      // finds a thumbnail that throws; the checks of `aula build` (`site`) draw none: the page draws
      // them. A video whose chapters do not resolve fails in its own check.
      const parts =
        only.length > 0
          ? new Map<string, Diagnostic[]>()
          : await repositoryPartFindingsOf(
              capabilities,
              built,
              built.ids,
              checks.thumbnails() || snapshot != null || thumbnails != null,
              snapshot == null && thumbnails == null ? undefined : thumbnailScenes,
            );
      const failedVideo = async (index: number, id: string, error: Error): Promise<void> => {
        const diagnostics = diagnosticsOf(capabilities, error, built.host);
        collected.push(...findingsOf(id, null, diagnostics));
        showProgress(capabilities, checks.failed(index, diagnostics));
      };
      const checkOne = async (video: LazyVideo, index: number): Promise<void> => {
        const chapterLoad = await chapters(video.id);
        if (chapterLoad._tag === "Left") {
          await failedVideo(index, video.id, chapterLoad.left);
          return;
        }
        try {
          const made =
            snapshot != null
              ? await checkModelSnapshot(
                  capabilities,
                  chapterLoad.right,
                  built.host,
                  only,
                  parts.get(chapterLoad.right.id) ?? [],
                  false,
                )
              : {
                  model: await checkModel(
                    capabilities,
                    chapterLoad.right,
                    built.host,
                    only,
                    parts.get(chapterLoad.right.id) ?? [],
                    false,
                  ),
                  snapshot: null,
                };
          collected.push(...findingsOfModel(video.id, made.model));
          showProgress(capabilities, checks.checked(index, made.model));
          if (made.snapshot != null || thumbnails != null) {
            let thumbnail = thumbnailScenes.get(video.id);
            if (thumbnail == null) {
              const module = await thumbnailModule(capabilities, chapterLoad.right, built.host);
              if (module._tag === "Right") {
                const scene = thumbnailScene(chapterLoad.right, module.right, built.host);
                if (scene._tag === "Right") {
                  thumbnail = scene.right;
                  thumbnailScenes.set(video.id, thumbnail);
                }
              }
            }
            if (thumbnail != null && made.snapshot != null) {
              snapshots.set(video.id, {
                checked: made.model,
                snapshot: made.snapshot,
                thumbnail,
              });
            }
          }
        } catch (error: unknown) {
          if (!(error instanceof Error)) throw error;
          await failedVideo(index, video.id, error);
        }
      };

      // Every video starts now, in the order of the series.
      await Promise.all(
        videos.map(async (video, index) => {
          showProgress(capabilities, checks.started(index));
          await checkOne(video, index);
        }),
      );

      // The series hooks of the rules: one call with every video of the check (two videos with
      // the same music bed). An error of a rule fails the check.
      const series = seriesChecks(capabilities, videos, built.host);
      // The repository hooks of the rules: one call with the files of the repository.
      const files = only.length > 0 ? [] : await repositoryRuleFindings(capabilities, built, built.ids);
      const seriesFindings = [...series, ...files];
      collected.push(...findingsOf(null, null, seriesFindings));
      const placeOf = ({ video }: CheckFinding): number =>
        video == null ? built.ids.length : built.ids.indexOf(video);
      const inOrder = collected.toSorted((a, b) => placeOf(a) - placeOf(b));
      const { warningsAreErrors } = built.declared;
      findings?.push(...inOrder.map((one) => (warningsAreErrors ? { ...one, severity: "error" as const } : one)));
      showProgress(capabilities, checks.series(path.basename(folder), seriesFindings));
      const end = checks.end();
      printCheckLines(capabilities, end.lines);
      if (snapshot != null && end.ok) {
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
        const text = engine.engine.checkSnapshot(await cliVersion(capabilities), checked);
        await capabilities.fs.writeFile(snapshot, text);
      }
      if (thumbnails != null && end.ok) {
        for (const [id, scene] of thumbnailScenes) thumbnails.set(id, scene);
      }
      return { _tag: "Right", right: end.ok };
    },
  );
  if (found._tag === "Left") {
    if (findings != null) {
      // These errors have no video: the place says where each one is.
      const placed = found.left.map((one) =>
        one.location == null
          ? one
          : { ...one, message: `${one.location.file}:${one.location.line}:${one.location.col}: ${one.message}` },
      );
      findings.push(...findingsOf(null, null, placed));
      return false;
    }
    throw new Problems(found.left);
  }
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
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | LogCapability | NarratorCapability>,
  project: ResolvedVideo,
  given: readonly string[],
  json: boolean,
  files: Host,
): Promise<boolean> {
  const model = await modelOf(capabilities, project, given, files);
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
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const names = chapterNames(project);
  const targets = planned(capabilities, () => engine.engine.previewTargets(names, [...given]));
  if (targets.thumbnailOnly) return previewThumbnail(capabilities, project, out, files);
  const only = targets.chapters == null ? null : [...targets.chapters];
  // The cues go to the narrator during the order pass.
  const defaultVoice = engine.site.defaultVoice(project.language);
  const {
    checked,
    cues,
    timed: clocked,
  } = await checkTimed(
    capabilities,
    project,
    files,
    only,
    async (script) => {
      const narrator = await projectNarrator(capabilities, project, defaultVoice, files);
      const timed = await clockPredicted(capabilities, project.language, narrator, script, only);
      if (timed.unspoken.size > 0) throw new Problems([...timed.unspoken.values()].flat());
      return timed;
    },
    // The thumbnail is drawn last, from its module (`previewThumbnail`).
    [],
  );
  // Only an error of the chapters that it draws stops the preview (and then there is no clock).
  if (clocked == null) {
    return endPreview(capabilities, project, checked, new Map(), [], 0);
  }
  const n = clocked.narrations;
  const scope = only == null ? undefined : Uint32Array.from(only);
  const notes = engine.engine.wordNotes(
    cues,
    scope,
    clocked.unclear.map((chapter) => chapter.map((cue) => [...cue])),
    [...namedVoices(project.theme)],
  );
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
        project,
        job.chapter,
        narrationAt(n, job.chapter),
        defaultVoice,
        scene,
        files,
      );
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
      const made = await thumbnailFile(capabilities, project, work, out, files);
      if (made._tag === "Left") {
        const problems = engine.engine.renderDiagnostics(made.left.filter(isError));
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
    const problems = engine.engine.renderDiagnostics(made.left.filter(isError));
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
 * `--voice` (`givenVoice`) when given, else the initial narrator, checked by
 * `runVoice` of `Site`. Its notice, and the notice of the video, are `run-notice`: the log prints the
 * notice of the voice when its licence needs one. The engine's `exportPlan` gives the files and
 * the ffmpeg arguments; the file has the notice in its `comment` and `copyright` tags. With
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
  givenVoice?: string | null | undefined,
  hostUrl?: string | null | undefined,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const file = planned(capabilities, () => engine.engine.exportPath(repository, out));
  const chosen = capabilities.site.runVoice(
    givenVoice,
    project.theme.narration.narrator,
    project.language,
    hostUrl != null,
  );
  if (chosen._tag === "Left") throw new Problems([chosen.left]);
  const voice = chosen.right.id;
  if (chosen.right.notice != null) capabilities.log.out(chosen.right.notice);
  const names = chapterNames(project);
  // The checks of `aula check` first: an error means no output (ADR 10). Warnings print, and do
  // not stop it.
  // An open move is an error too: a video has no hold for a move that is not written.
  const thumbnail = await nativeThumbnail(capabilities, project, files);
  const parts = thumbnail._tag === "Left" ? thumbnail.left : [];
  const checked = await checkProjectLines(capabilities, project, [], false, parts, true, files);
  printCheckLines(capabilities, checked.lines);
  const stop = engine.engine.exportCheck(project.id, checked.ok);
  printCheckLines(capabilities, stop.lines);
  if (!stop.ok) return false;
  // Before the narration, which takes minutes.
  const ffmpegVersion = await ffmpeg(capabilities, ["-version"]);
  const host = hostUrl == null ? null : exportHost(capabilities, hostUrl);

  return withWork(capabilities, async (work) => {
    const cues = narrationScript(capabilities, project, texts(project, files));
    const narrator =
      host == null
        ? await projectNarrator(capabilities, project, voice, files)
        : host.narrator(voice, project.language);
    const narrated = await narrate(capabilities, narrator, cues);
    const scenes = engine.engine.exportScenes(work, [...names]);
    const drawn: DrawnTimeline[] = [];
    const problems: Diagnostic[] = [];
    const drawnLines: Parameters<typeof engine.engine.exportDrawnStop>[0] = [];
    let done = 0;
    for (const [index, name] of names.entries()) {
      const narration = narrated[index]?.narration;
      if (narration == null) throw new Error(`no narration of chapter ${String(index)}`);
      const chapter = await drawChapter(capabilities, project, index, narration, voice, scenes[index] ?? "", files);
      if (chapter.ok) drawn[index] = chapter.timeline;
      else problems.push(...chapter.findings);
      done += 1;
      const drawnLine = { done, total: names.length, name, ok: chapter.ok };
      drawnLines.push(drawnLine);
      capabilities.log.progress?.(engine.engine.exportLine({ tag: "drawn", val: drawnLine }));
    }
    if (engine.engine.exportDrawnStop(drawnLines)) {
      const text = engine.engine.renderDiagnostics(problems);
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

/** `aula tokens <chapter>`: for each `say` of the chapters `given` (`<chapter>` or `<chapter>:<line>`),
 * one JSON line with its file, its line, its text and the phonemes of its speech. */
export async function chapterTokens(
  capabilities: Capabilities<AssetsCapability | LogCapability | RunStorageCapability>,
  project: ResolvedVideo,
  given: readonly string[],
  files: Host,
): Promise<boolean> {
  for (const { place, text, phonemes } of await chapterReadings(capabilities, project, files, given))
    capabilities.log.out(JSON.stringify({ file: place.file, line: place.line, text, phonemes }));
  return true;
}

/** `aula tokens`: for each JSON line of `lines` (`{"id"?, "text"}`), one JSON line with the id and
 * the phonemes and token ids of the text in one batch (`{"id"?, "batches": [{"phonemes", "ids"}]}`), as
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
