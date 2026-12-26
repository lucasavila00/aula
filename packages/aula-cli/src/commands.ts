// The commands. Each resolves `true` when it found no error, `false` when it found errors (it
// printed them). A failure that stops a command is thrown where it happens (Problems or an
// error) and goes up to the CLI entry, which prints it. Warnings do not change the result.
//
// `aula check`, `aula timeline` and `aula preview` are in the native code. `export` takes the project that the CLI entry
// loaded, and draws on the narration. Work files (the scene files) go to a temporary folder that the command removes. A result
// goes to the path that the command takes.

import type { LogCapability } from "aula-engine/capability";
import path from "node:path";

import { Capabilities } from "@beff/diy";

import { noticeText, type ResolvedVideo } from "@beff/aula";
import {
  chapterNames,
  type BuildCheck,
  type CheckLines,
  type ProjectChecked,
  Problems,
  type DrawnTimeline,
  type TimedVideo,
  type CaptionsMode,
  type Diagnostic,
  type Either,
  type ExportClip,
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
import { loadedData, projectSteps, valueOf } from "./steps.ts";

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
