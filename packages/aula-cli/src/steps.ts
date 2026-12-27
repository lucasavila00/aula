// The steps that run the code of a project. The program (crates/aula-runtime/src/checking.rs and chapters.rs) asks for them:
// a step takes data and gives data. The first isolate of a run does the steps of the videos, and the other isolates do the
// steps of the chapters (ADR 02).

import {
  checkFonts,
  checkLexicon,
  checkNarrator,
  type LazyVideo,
  noticeText,
  repositoryFindings,
  resolveChapters,
  type ResolvedVideo,
  rulesOf,
} from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  chapterNames,
  type ChapterStep,
  definedAt,
  type Diagnostic,
  diagnosticsOf,
  type Either,
  fault,
  getEngine,
  type Host,
  type ListedProject,
  type LoadedVideo,
  type LoadStep,
  type Location,
  Problems,
  type ProjectStep,
  type RuleFindings,
  type RulesStep,
  type RunStorageCapability,
  type SceneFile,
  type ThumbnailDrawn,
  settled,
  videoText,
} from "aula-engine";
import type { LogCapability } from "aula-engine/capability";
import { playlistChecks } from "aula-music";
import { loadedVideo, slideTextScenes, thumbnailModule, thumbnailScene } from "aula-project";
import type { FsCapability } from "aula-project/program";

import type { CommandProjectCapability, ProjectCapability } from "./capabilities.ts";
import { type ChapterMade, chapterStep, sceneBytes } from "./chapter-work.ts";
import { loadOpenProject } from "./repository-load.ts";

/** What a step gives in an isolate, or its errors. */
interface StepAnswer {
  value: Either<
    readonly Diagnostic[],
    | ChapterMade["value"]
    | ListedProject
    | readonly Either<readonly Diagnostic[], LoadedVideo>[]
    | ThumbnailDrawn
    | RuleFindings
    | null
    | undefined
  >;
  /** The files of the value: those of the drawing of a chapter, the scene of each thumbnail, the scene of one with its
   * pictures, or the scene of the texts of each chapter. */
  bytes?: readonly Uint8Array[] | null | undefined;
  /** True when the step stopped the engine of the isolate: a new isolate does the next step of a chapter. */
  last: boolean;
}

/** Does a step. */
export type Steps = (step: ChapterStep | ProjectStep) => Promise<StepAnswer>;

/** The value of `one`. A Left is thrown. */
function valueOf<T>(one: Either<readonly Diagnostic[], T>): T {
  if (one._tag === "Left") throw new Problems([...one.left]);
  return one.right;
}

/** The place of the define call of `definition`, from the root of the tree of the modules. */
const placeOf = (definition: { readonly call: Error }, host: Host): Location => {
  const { file, line, col } = definedAt(definition, host);
  return { file, line, col };
};

/** The findings of `project` that no chapter gives: those of its narrator, its fonts and its lexicon. */
const ownFindings = (project: ResolvedVideo, host: Host): Diagnostic[] => [
  ...checkNarrator(project, { host }),
  ...checkFonts(project, { host }),
  ...checkLexicon(project, { host }),
];

/** What a check reads of `project` besides its chapters. `thumbnail` has the findings of its thumbnail. */
function loadedData(project: ResolvedVideo, host: Host, thumbnail: readonly Diagnostic[]): LoadedVideo {
  const { theme, music } = project;
  return {
    title: project.title,
    storyboard: project.storyboard ?? "",
    names: chapterNames(project),
    ambientMotions: ["off", ...project.chapters.map((chapter) => chapter.ambientMotion ?? "off")],
    chapters: project.chapters.flatMap((chapter, at) => (project.unloaded.has(at + 1) ? [] : [placeOf(chapter, host)])),
    text: videoText(project, [], host),
    findings: ownFindings(project, host),
    thumbnail,
    look: {
      narrator: theme.narration.narrator,
      notice: noticeText(theme.picture.notice),
      captions: theme.captions,
      music: music === false ? null : { track: music.track, seed: music.seed },
    },
    background: theme.picture.background,
  };
}

/** What the steps use. */
type StepCapabilities = Capabilities<
  AssetsCapability | CommandProjectCapability | FsCapability | LogCapability | ProjectCapability | RunStorageCapability
>;

/** Loads the open project, and gives the function that does a step on it. A chapter loads at its first step, with no other
 * one. `drawn` keeps the scene of each thumbnail that the load of the videos draws. The caller has an aula run open
 * (`videoRun`). */
export async function projectSteps(capabilities: StepCapabilities, drawn: Map<string, SceneFile>): Promise<Steps> {
  const { loaded, host } = await loadOpenProject(capabilities);
  const { stop } = getEngine(capabilities);
  const chapters = new Map<string, Promise<ResolvedVideo>>();

  const video = (id: string): LazyVideo =>
    valueOf(loaded).videos.find((each) => each.id === id) ?? fault(`no listed video ${id}`);

  const withChapter = (id: string, chapter: number): Promise<ResolvedVideo> => {
    const key = JSON.stringify([id, chapter]);
    const before = chapters.get(key);
    if (before != null) return before;
    const now = resolveChapters(video(id), [chapter]);
    chapters.set(key, now);
    return now;
  };

  const list = (): ListedProject => {
    const { root, videos } = valueOf(loaded);
    return {
      single: root === "video",
      videos: videos.map((each) => {
        const { narrator, prebuiltVoices } = each.theme.narration;
        return {
          id: each.id,
          linkId: each.linkId,
          place: placeOf(each, host),
          chapters: each.chapters.length,
          voices: prebuiltVoices ?? [narrator],
        };
      }),
    };
  };

  /** The scene of each thumbnail. */
  const thumbnailsOf = async (projects: readonly ResolvedVideo[]): Promise<Either<Diagnostic[], SceneFile>[]> => {
    // Each module loads before the first one is drawn: a thumbnail can import a chapter.
    const modules = await Promise.all(projects.map((project) => thumbnailModule(capabilities, project, host)));
    return projects.map((project, at) => {
      const module = modules[at] ?? fault(`no thumbnail of ${project.id}`);
      const scene = module._tag === "Left" ? module : thumbnailScene(project, module.right, host);
      if (scene._tag === "Right") drawn.set(project.id, scene.right);
      capabilities.log.working?.(`drew ${String(at + 1)}/${String(projects.length)} thumbnails`);
      return scene;
    });
  };

  const load = async (step: LoadStep): Promise<Pick<StepAnswer, "value" | "bytes">> => {
    const videos = step.videos.map(video);
    // The errors of a video are at its `AulaVideo` call when its chapters are not the ones that the person asked for.
    const projects = step.thumbnails
      ? (await Promise.all(videos.map((each) => loadedVideo(capabilities, each, host)))).map(valueOf)
      : await Promise.all(
          videos.map((each) => resolveChapters(each, step.chapters == null ? null : [...step.chapters])),
        );
    const scenes = step.thumbnails ? await thumbnailsOf(projects) : [];
    const errors = new Set<unknown>();
    const right = await Promise.all(
      projects.map(async (project, at): Promise<Either<readonly Diagnostic[], LoadedVideo>> => {
        const scene = scenes[at];
        const made = await settled(
          Promise.resolve().then(() => loadedData(project, host, scene?._tag === "Left" ? scene.left : [])),
        );
        if (made._tag === "Right") return made;
        // A stopped engine gives its one error to each video after it: the first one reports it.
        if (errors.has(made.left)) return { _tag: "Left", left: [] };
        errors.add(made.left);
        return { _tag: "Left", left: diagnosticsOf(capabilities, made.left, host) };
      }),
    );
    const bytes = scenes.map((scene) => (scene._tag === "Right" ? scene.right.bytes : new Uint8Array()));
    return { value: { _tag: "Right", right }, bytes };
  };

  const drawnThumbnail = async (each: LazyVideo): Promise<Either<Diagnostic[], SceneFile>> => {
    const module = await thumbnailModule(capabilities, each, host);
    return module._tag === "Left" ? module : thumbnailScene(each, module.right, host);
  };

  const thumbnail = async (id: string): Promise<Pick<StepAnswer, "value" | "bytes">> => {
    const kept = drawn.get(id);
    const scene: Either<Diagnostic[], SceneFile> =
      kept == null ? await drawnThumbnail(video(id)) : { _tag: "Right", right: kept };
    if (scene._tag === "Left") return { value: { _tag: "Right", right: { diagnostics: scene.left, pictures: [] } } };
    const { pictures, bytes } = sceneBytes(scene.right);
    return { value: { _tag: "Right", right: { diagnostics: [], pictures } }, bytes };
  };

  const rules = async ({ videos: ids, facts }: RulesStep): Promise<RuleFindings> => {
    const { videos } = valueOf(loaded);
    const { language } = capabilities.commandProject.declared();
    return {
      playlist: playlistChecks(capabilities, ids.map(video), host),
      repository: facts == null ? [] : await repositoryFindings(rulesOf(videos), language, async () => facts),
    };
  };

  const made = async (step: ChapterStep | ProjectStep): Promise<Pick<StepAnswer, "value" | "bytes">> => {
    if (step.step === "list") return { value: { _tag: "Right", right: list() } };
    if (step.step === "load") return await load(step);
    if (step.step === "thumbnail") return await thumbnail(step.video);
    if (step.step === "slide-texts") {
      const { chapters: texts, seconds } = step;
      const scenes = slideTextScenes(capabilities, video(step.video), texts, seconds, host);
      return { value: { _tag: "Right", right: null }, bytes: scenes.map((scene) => scene.bytes) };
    }
    if (step.step === "rules") return { value: { _tag: "Right", right: await rules(step) } };
    const project = await withChapter(step.video, step.chapter);
    const { value, bytes } = chapterStep(capabilities, project, step, host);
    return { value: { _tag: "Right", right: value }, bytes };
  };

  return async (step) => {
    const answer = await settled(made(step));
    if (answer._tag === "Right") return { ...answer.right, last: stop.error != null };
    return {
      value: { _tag: "Left", left: diagnosticsOf(capabilities, answer.left, host) },
      last: stop.error != null,
    };
  };
}
