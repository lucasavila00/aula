// A prebuilt site (`aula build`) as the page's build worker reads it: the files of the
// page (the site list, and the bundle of each video: its manifest, its code and the files that the
// engine reads), the modules of the bundles and the stages of a load are I/O of the bag. The
// listed projects of a load are a function of the bag.
//
// Each video plays from its bundle (`<video>/`): the engine reads its manifest (`read-bundle`),
// which names the entry file and every file of the bundle, and refuses a bundle of another
// version of aula. The build imports the entry file of the bundle and takes its video.

import type { Capabilities, Capability } from "@beff/diy";
import type { LazyVideo } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  engineCall,
  fault,
  getEngineMemoized,
  getTexMemoized,
  Lazy,
  type MediaSource,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import { readVideoScript, type VideoScript } from "aula-engine/contract";
import type { Formulas } from "aula-engine/site";
import { plainFrames } from "aula-video";

import type { ListedRepository } from "./videos.ts";
import {
  type LoadFile,
  type LocalVideo,
  loadBuiltVideos,
  loadProject,
  bundledRepositoryHost,
} from "./loaded-repository.ts";

/** A video of the site list: its id, and the URL of the folder of its bundle from the site root
 * (`<id>/`), and the name of its manifest in that folder (`aula-bundle-<hash>.json`). */
export interface ListedBundle {
  id: string;
  bundle: string;
  manifest: string;
}

/** The site list as the build reads it: the version of aula of the player, and the videos of the
 * site, in order. */
export interface SiteBundles {
  aula: string;
  videos: readonly ListedBundle[];
}

/** The files of the page: its site list (null when the page has no files), and the bytes of a file of the bundle of a video, by its path
 * from the folder of the bundle (`aula-bundle-<hash>.json`, `media/a-<hash>.png`). */
export interface RepositoryFiles {
  videos(): Promise<SiteBundles | null | undefined>;
  file(video: string, path: string): Promise<Uint8Array>;
}

/** The bundle of a video as `openBundle` reads it. */
export interface OpenedBundle {
  formulas: Formulas;
  script: () => Promise<VideoScript>;
  entry: string;
  bytes: (path: string) => Promise<Uint8Array | null | undefined>;
}

/** The bundle of the video `id` of `site`, as the engine reads its manifest: the parts that draw a
 * formula, its narration script, the path of its entry file from the site root, and the bytes of a file that a scene imports, by its path from the
 * repository (a clip of an `embed`, a picture of `m.Image`, a font file), null when the bundle has
 * no such file. A Left is the error of a manifest that this player does not read. */
export async function openBundle(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | RepositoryCapability>,
  site: SiteBundles,
  id: string,
): Promise<Either<Diagnostic[], OpenedBundle>> {
  const listed = site.videos.find((one) => one.id === id);
  if (listed == null) return { _tag: "Left", left: [] };
  const engine = await getEngineMemoized(capabilities);
  const manifest = new TextDecoder().decode(await capabilities.repository.file(id, listed.manifest));
  const read = engineCall(capabilities, () => engine.site.readBundle(id, manifest, site.aula));
  if (read._tag === "Left") return { _tag: "Left", left: [read.left] };
  const media = new Map(read.right.media);
  return {
    _tag: "Right",
    right: {
      formulas: read.right.formulas,
      script: async () => {
        const file = await capabilities.repository.file(id, read.right.script);
        const script = readVideoScript(new TextDecoder().decode(file));
        return "refused" in script ? fault(`${id}: ${script.refused}`, "build the site again") : script.value;
      },
      entry: `${listed.bundle}${read.right.entry}`,
      bytes: async (path) => {
        const file = media.get(path);
        return file == null ? null : capabilities.repository.file(id, file);
      },
    },
  };
}

/** The files of the page. */
export type RepositoryCapability = Capability<"repository", RepositoryFiles>;

/** Imports the files of the bundle, by their paths from the site root. */
export type ModulesCapability = Capability<"modules", LoadFile>;

/** Tells the page a step of a project load: the engine is ready, the project's code ran. */
export type StageCapability = Capability<"stage", (stage: "engine" | "project") => void>;

/** The files that the engine reads of `files` (the clips of the `embed` items, the pictures of
 * `m.Image`, the font files): it reads their headers at once, so the build reads the files first.
 * `read` runs `run`, reads the files that it asked for, and runs it again only while a file is
 * missing. A path that was read is not asked for again. */
export function fileReader(files: { bytes: (path: string) => Promise<Uint8Array | null | undefined> }): {
  media: (path: string) => MediaSource | undefined | null;
  read: <T>(run: () => T) => Promise<T>;
} {
  const clips = new Map<string, Uint8Array | null | undefined>();
  const wanted = new Set<string>();
  return {
    media: (path) => {
      const found = clips.get(path);
      if (found == null) wanted.add(path);
      return found ? { size: found.length, read: () => found } : undefined;
    },
    read: async (run) => {
      for (;;) {
        wanted.clear();
        const result = run();
        const missing = [...wanted].filter((path) => !clips.has(path));
        if (missing.length === 0) return result;
        await Promise.all(missing.map(async (path) => clips.set(path, await files.bytes(path))));
      }
    },
  };
}

/** The listed projects of the page's files: the videos of the site list. A video
 * loads from its bundle when it is built, one time (a keyed lazy of `lazies`, ADR 17): the build
 * imports the entry file of the bundle, takes the video, loads its chapters and reads its clips
 * then. */
export async function listedRepository(
  capabilities: Capabilities<
    AssetsCapability | ModulesCapability | RunStorageCapability | StageCapability | TexCapability | RepositoryCapability
  >,
  lazies: ReturnType<typeof Lazy.scope>,
): Promise<ListedRepository> {
  const site = await capabilities.repository.videos();
  capabilities.stage("engine");
  // No files: no videos.
  if (site == null) {
    capabilities.stage("project");
    return { ids: [], project: () => null };
  }
  // A chapter reads its clips (`embed`) and its pictures (`m.Image`: a move makes them) just before it
  // is drawn: `readChapter` runs its moves with no clock, and again while a file is missing. A path that
  // was read is not asked for again.
  const opened = lazies.keyed(async (id: string): Promise<Either<Diagnostic[], LocalVideo>> => {
    const bundle = await openBundle(capabilities, site, id);
    if (bundle._tag === "Left") {
      capabilities.stage("project");
      return bundle;
    }
    // Before the code of the video: a formula is sync, so it cannot wait for MathJax.
    if (bundle.right.formulas.chapters) await getTexMemoized(capabilities);
    const { media, read } = fileReader(bundle.right);
    const host = bundledRepositoryHost(await plainFrames(capabilities), media);
    const [loaded, script] = await Promise.all([
      loadBuiltVideos(capabilities, bundle.right, host, capabilities.modules),
      bundle.right.script(),
    ]);
    capabilities.stage("project");
    if (loaded._tag === "Left") return loaded;
    const video: LazyVideo =
      loaded.right.videos.find((one) => one.id === id) ?? fault(`the bundle of the video ${id} does not have it`);
    const loadedProject = await loadProject(capabilities, video, host, script);
    if (loadedProject._tag === "Left") return loadedProject;
    const one = loadedProject.right;
    const walked = new Set<number>();
    return {
      _tag: "Right",
      right: {
        ...one,
        readChapter: async (index: number): Promise<void> => {
          if (walked.has(index)) return;
          await read(() => one.walk?.(index));
          walked.add(index);
        },
      },
    };
  });
  const ids = site.videos.map((one) => one.id);
  const project = (id: string): Promise<Either<Diagnostic[], LocalVideo>> | null | undefined =>
    ids.includes(id) ? opened(id) : null;
  return { ids, project };
}
