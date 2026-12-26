// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them). A failure that stops a command is thrown where it happens (Problems or an
// error) and goes up to the CLI entry, which prints it. Warnings do not change the result.
//
// The commands take the project that the CLI entry loaded and print their results. `preview` times the cues on the
// predicted clock (#1362, #1384: the duration predictor of aula-voice alone, with no sound), as `aula check` and `aula
// timeline`, which are in the native code, and draws on it; `export` draws on the narration. Work files (the scene files) go
// to a temporary folder that the command removes. A result goes to the path that the command takes.

import type { LogCapability } from "aula-engine/capability";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import { type LazyVideo, noticeText, type ResolvedVideo } from "@beff/aula";
import {
  chapterNames,
  type BuildCheck,
  type CheckLines,
  type ProjectChecked,
  Problems,
  type DrawnTimeline,
  type Sheet,
  type TimedVideo,
  fault,
  type CaptionsMode,
  type Diagnostic,
  type Either,
  type ExportClip,
  isError,
  type VideoFormat,
  type Host,
  planned,
  type AssetsCapability,
  type RunStorageCapability,
  getEngineMemoized,
  type SceneFile,
  videoText,
} from "aula-engine";
import {
  type NarratedChapter,
  projectNarrator,
  projectScript,
  spokenDrawing,
  type NarratorCapability,
} from "aula-voice";
import { texts as textsOf, thumbnailModule, thumbnailScene } from "aula-project";
import type { SiteCapability, FsCapability } from "aula-project/program";
import type {
  Answer,
  ChaptersCapability,
  ChecksCapability,
  DrawCapability,
  EnvCapability,
  FfmpegCapability,
  CommandProjectCapability,
  ProjectCapability,
} from "./capabilities.ts";
import type { ChapterDraw } from "./chapter-work.ts";
import { exportAudio } from "./export-audio.ts";
import { loadedData, ownFindings, projectSteps, valueOf } from "./steps.ts";

import { duration, ffmpeg, hasAudio, quiet, succeeded } from "./media.ts";
import { narrate } from "./narrate.ts";

import { musicBed } from "./mix.ts";
import { tempFolder } from "./temp.ts";

/** The capabilities of the commands that draw frames. */
type Draw = AssetsCapability | EnvCapability | FsCapability | LogCapability | RunStorageCapability;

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
async function writeScene(
  capabilities: Capabilities<FsCapability>,
  file: string,
  { bytes, pictures }: SceneFile,
): Promise<void> {
  await capabilities.fs.writeFile(file, bytes);
  for (const picture of pictures) {
    await capabilities.fs.writeFile(path.join(path.dirname(file), picture.name), picture.bytes);
  }
}

/** Writes the first frame of `scene`, a thumbnail or a drawing, into the PNG file `file`. Its scene file goes into the
 * folder `work`. */
export async function writeFirstFrame(
  capabilities: Capabilities<DrawCapability | FsCapability>,
  scene: SceneFile,
  work: string,
  file: string,
): Promise<void> {
  const at = path.join(work, "first-frame.scene");
  await writeScene(capabilities, at, scene);
  await capabilities.fs.writeFile(file, await capabilities.draw.firstFrame(at));
}

/** Writes the scene file of `drawn` to `file`. An open move runs as a hold. The callers report the problems that stopped
 * the drawing, and go on. */
async function writeDrawn(capabilities: Capabilities<FsCapability>, drawn: ChapterDraw, file: string): Promise<Drawn> {
  if (drawn.scene == null || drawn.timeline == null) return { ok: false, findings: drawn.diagnostics };
  await writeScene(capabilities, file, drawn.scene);
  return { ok: true, findings: drawn.diagnostics, timeline: drawn.timeline };
}

/** The files of the clips of `video` on the disk, and whether ffmpeg finds sound in each. */
function clipFiles(
  capabilities: Capabilities<FfmpegCapability | CommandProjectCapability>,
  video: TimedVideo,
): Promise<ExportClip[]> {
  return Promise.all(
    video.chapters
      .flatMap((chapter) => chapter.clips)
      .map(async (clip) => {
        const file = capabilities.commandProject.file(clip.path);
        const heard = await hasAudio(capabilities, file);
        return clip.image == null
          ? { file, heard }
          : { file, picture: capabilities.commandProject.file(clip.image), heard };
      }),
  );
}

/** `sheets` with the pictures of their `embed` stills as files on the disk. */
const onDisk = (capabilities: Capabilities<CommandProjectCapability>, sheets: readonly Sheet[]): Sheet[] =>
  sheets.map((sheet) => ({
    ...sheet,
    tiles: sheet.tiles.map((tile) => {
      const { embed } = tile;
      if (embed?.picture == null) return tile;
      return { ...tile, embed: { ...embed, picture: capabilities.commandProject.file(embed.picture) } };
    }),
  }));

/** Prints the last lines of a check. */
function printLines(capabilities: Capabilities<LogCapability>, lines: readonly string[]): void {
  capabilities.log.progress?.(null);
  for (const line of lines) capabilities.log.out(line);
}

/** Prints the stdout and stderr lines of a step of the engine. */
function printCheckLines(capabilities: Capabilities<LogCapability>, lines: CheckLines): void {
  capabilities.log.progress?.(null);
  for (const line of lines.err) capabilities.log.err(line);
  for (const line of lines.out) capabilities.log.out(line);
}

/** Prints what the code of the chapters wrote. */
function printChapters(capabilities: Capabilities<LogCapability>, printed: Answer<unknown>["printed"]): void {
  for (const { message, text } of printed) {
    if (message) capabilities.log.err(text.replace(/\n$/, ""));
    else capabilities.log.write(text);
  }
}

/** The value of a plan of the program. A Left is thrown. */
function planOf<T>(plan: Either<Diagnostic, T>): T {
  if (plan._tag === "Left") throw new Problems([plan.left]);
  return plan.right;
}

/** What the check of `aula build` gives: `drawn` has the scene of the thumbnail of each video, by its id. */
export type ProjectCheck = ProjectChecked & { drawn: ReadonlyMap<string, SceneFile> };

/** The check of the open project for `aula build`, whose lines it prints. A Left has the errors of a project that does not
 * load. */
export async function checkProject(
  capabilities: Capabilities<
    | AssetsCapability
    | ChecksCapability
    | CommandProjectCapability
    | FsCapability
    | LogCapability
    | ProjectCapability
    | RunStorageCapability
  >,
  build: BuildCheck,
): Promise<Either<Diagnostic[], ProjectCheck>> {
  capabilities.log.progress?.("loading the videos");
  const drawn = new Map<string, SceneFile>();
  const steps = await projectSteps(capabilities, drawn);
  const { value, printed } = await capabilities.checks.project(build, steps, (line, working) =>
    working ? capabilities.log.working?.(line) : capabilities.log.progress?.(line),
  );
  printChapters(capabilities, printed);
  if (value._tag === "Left") return value;
  printLines(capabilities, value.right.lines);
  return { _tag: "Right", right: { ...value.right, drawn } };
}

/** The chapters (from 1) that `aula preview` of the targets `given` needs, before its chapter modules load, or null for
 * every chapter. A chapter is its number here: the names of the chapters are in their modules. */
export function previewChapters(
  capabilities: Capabilities<ChecksCapability>,
  video: LazyVideo,
  given: readonly string[],
): number[] | null | undefined {
  const names = Array.from({ length: video.chapters.length + 1 }, (_, i) => String(i));
  const { chapters } = planOf(capabilities.checks.previewTargets(names, given));
  return chapters == null ? null : [...chapters];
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
  capabilities: Capabilities<ChaptersCapability | ChecksCapability | CommandProjectCapability | Draw | DrawCapability>,
  project: ResolvedVideo,
  out: string,
  given: readonly string[],
  noGuides: boolean,
  files: Host,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const names = chapterNames(project);
  const targets = planOf(capabilities.checks.previewTargets(names, given));
  if (targets.thumbnailOnly) return previewThumbnail(capabilities, project, out, files);
  const chapters = targets.chapters ?? names.map((_, index) => index);
  // The findings of the chapters and of the video. The thumbnail is drawn last, from its module (`previewThumbnail`).
  const findings = ownFindings(project, files);
  const { value, drawn, printed } = await capabilities.chapters.check({
    video: project.id,
    language: project.language,
    text: videoText(project, [], files),
    count: project.chapters.length,
    chapters,
    draws: chapters,
    keeps: "scene",
    failed: findings.some(isError),
  });
  printChapters(capabilities, printed);
  const checked = valueOf(value);
  const drawings = new Map(drawn.map((one, at) => [chapters[at], valueOf(one)]));
  const unspoken = checked.chapters.flatMap((chapter) => chapter.unspoken);
  if (unspoken.length > 0) throw new Problems([...unspoken]);
  /** Prints the last lines: the errors and the count line when a chapter stopped it, or one line for each chapter folder,
   * the thumbnail, and the count line when a count is not 0. */
  const end = (
    timing: ReadonlyMap<number, readonly Diagnostic[]>,
    written: readonly string[],
    thumbnail: string | null | undefined,
  ): boolean => {
    const timings = [...timing].map(([chapter, found]) => ({ chapter, findings: found }));
    const last = capabilities.checks.previewEnd({ name: project.id, findings, checked }, timings, written, thumbnail);
    printLines(capabilities, last.lines);
    return last.ok;
  };
  // Only an error of the chapters that it draws stops the preview (and then there is no clock).
  if (!checked.timed) return end(new Map(), [], null);
  const texts = project.chapters.map((_, at) => checked.chapters.find(({ chapter }) => chapter === at + 1)?.text);
  const jobs = planOf(capabilities.checks.previewJobs(names, given, texts)).map((job) => ({
    ...job,
    out: path.join(out, job.folder),
  }));
  return withWork(capabilities, async (temporary) => {
    // What the drawing of each chapter found: the engine joins it with the order pass.
    const timing = new Map<number, Diagnostic[]>();
    for (const job of jobs) await capabilities.fs.rm(job.out, { recursive: true, force: true });
    const pictures: { job: (typeof jobs)[number]; scene: string; pages: Sheet[] }[] = [];
    for (const job of jobs) {
      const scene = path.join(temporary, `${job.folder}.scene`);
      const own = drawings.get(job.chapter) ?? fault(`no drawing of chapter ${String(job.chapter)}`);
      const chapter = await writeDrawn(capabilities, own, scene);
      timing.set(job.chapter, chapter.findings);
      if (!chapter.ok) continue;
      // One job for each contact sheet, so that each thread that draws has work.
      const pages = onDisk(capabilities, engine.engine.previewPlan(chapter.timeline, job.cue));
      pictures.push({ job, scene, pages });
    }
    const writes = pictures.map(({ job, scene, pages }) =>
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
    const sheets = (await Promise.all(writes)).flat();
    let thumbnail: string | null | undefined;
    if (targets.thumbnail) {
      const made = await thumbnailFile(capabilities, project, temporary, out, files);
      if (made._tag === "Left") {
        const problems = engine.report.renderDiagnostics(made.left.filter(isError));
        if (problems !== "") capabilities.log.out(problems.trimEnd());
        return false;
      }
      thumbnail = made.right;
    }
    return end(timing, sheets, thumbnail);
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
  await writeFirstFrame(capabilities, drawn.right, work, file);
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
 * the initial narrator, which must be a live voice (`voice-not-live`). The engine's `exportPlan` gives
 * the files and the ffmpeg arguments; the file has the notice of the video in its `comment` and `copyright` tags. */
export async function exportVideo(
  capabilities: Capabilities<
    | ChaptersCapability
    | ChecksCapability
    | CommandProjectCapability
    | Draw
    | DrawCapability
    | FfmpegCapability
    | NarratorCapability
    | SiteCapability
  >,
  repository: string,
  project: ResolvedVideo,
  out: string,
  format: VideoFormat,
  captions: CaptionsMode | null | undefined,
  files: Host,
): Promise<boolean> {
  const engine = await getEngineMemoized(capabilities);
  const file = planned(capabilities, () => engine.engine.exportPath(repository, out));
  const notLive = capabilities.site.notLive([project.theme.narration.narrator], project.language);
  if (notLive != null) throw new Problems([notLive]);
  const names = chapterNames(project);
  // The checks of `aula check` first: an error means no output (ADR 10). Warnings print, and do
  // not stop it.
  // An open move is an error too: a video has no hold for a move that is not written.
  const thumbnail = await nativeThumbnail(capabilities, project, files);
  const parts = thumbnail._tag === "Left" ? thumbnail.left : [];
  const check = await capabilities.checks.export(project.id, loadedData(project, files, parts));
  printChapters(capabilities, check.printed);
  const checked = valueOf(check.value);
  printLines(capabilities, checked.lines);
  const stop = engine.engine.exportCheck(project.id, checked.ok);
  printCheckLines(capabilities, stop.lines);
  if (!stop.ok) return false;
  // Before the narration, which takes minutes.
  await ffmpeg(capabilities, ["-version"]);

  return withWork(capabilities, async (temporary) => {
    const cues = await projectScript(
      capabilities,
      project.language,
      videoText(project, textsOf(project, files), files),
    );
    const narrator = await projectNarrator(capabilities, project, files);
    const narrated = await narrate(capabilities, narrator, cues);
    const scenes = engine.engine.exportScenes(temporary, [...names]);
    const drawn: DrawnTimeline[] = [];
    const problems: Diagnostic[] = [];
    const drawnLines: Parameters<typeof engine.engine.exportDrawnStop>[0] = [];
    let done = 0;
    const made = await capabilities.chapters.draw({
      video: project.id,
      chapters: narrated.map((chapter, index) => spokenDrawing(cues[index] ?? [], chapter, "scene")),
    });
    const chapters: Drawn[] = [];
    printChapters(capabilities, made.printed);
    valueOf(made.value);
    for (const [index, drawing] of made.drawn.map(valueOf).entries())
      chapters.push(await writeDrawn(capabilities, drawing, scenes[index] ?? ""));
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
      clips: await clipFiles(capabilities, video),
    });
    await capabilities.fs.writeFile(plan.audio, engine.music.wavFile(samples, sampleRate));
    await Promise.all(
      plan.chapters.map(async (chapter, index) => {
        const encoded = await capabilities.draw.clip({
          // The job goes to the renderer as JSON, which has no typed array.
          captions: chapter.captions.map(({ from, to, over }) => ({
            from,
            to,
            commands: [...over.commands],
            geometry: [...over.geometry],
          })),
          scene: scenes[index] ?? "",
          out: chapter.video,
          width: format.width,
          height: format.height,
          frames: [...chapter.frames],
          ffmpeg: quiet(chapter.ffmpeg),
        });
        succeeded(encoded);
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
