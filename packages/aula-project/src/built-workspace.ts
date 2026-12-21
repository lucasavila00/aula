// A prebuilt site (`aula build`, `aula dev`) as the page's build worker reads it: the files of the
// page (the site list, and the bundle of each video: its manifest, its code and the files that the
// engine reads), the modules of the bundles and the stages of a load are I/O of the bag. The
// listed projects of a load are a function of the bag.
//
// Each video plays from its bundle (`<video>/`): the engine reads its manifest (`read-bundle`),
// which names the entry file and every file of the bundle, and refuses a bundle of another format
// or another version of aula. The build imports the entry file of the bundle and takes its video.

import type { Capabilities, Capability } from "@beff/diy";
import type { LazyVideo } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  engineCall,
  fault,
  getEngineMemoized,
  Lazy,
  type MediaSource,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { Pauses } from "./video-types.ts";
import { plainFrames } from "aula-video";

import type { ListedWorkspace } from "./videos.ts";
import { type LoadFile, type LocalVideo, loadBuiltVideos, loadProject, workspaceHost } from "./workspace.ts";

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

/** One snapshot of the files of the page: its site list (null when the page has no files; a Left
 * has the diagnostics of the code), and the bytes of a file of the bundle of a video, by its path
 * from the folder of the bundle (`aula-bundle-<hash>.json`, `media/a-<hash>.png`). */
export interface WorkspaceFiles {
  videos(): Promise<Either<Diagnostic[], SiteBundles> | null | undefined>;
  file(video: string, path: string): Promise<Uint8Array>;
}

/** The bundle of the video `id` of `site`, as the engine reads its manifest: the path of its entry
 * file from the site root, and the bytes of a file that a scene imports, by its path from the
 * repository (a clip of an `embed`, a picture of `m.Image`, a font file), null when the bundle has
 * no such file. A Left is the error of a manifest that this player does not read. */
export async function openBundle(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  files: WorkspaceFiles,
  site: SiteBundles,
  id: string,
): Promise<Either<Diagnostic[], { entry: string; bytes: (path: string) => Promise<Uint8Array | null | undefined> }>> {
  const listed = site.videos.find((one) => one.id === id);
  if (listed == null) return { _tag: "Left", left: [] };
  const engine = await getEngineMemoized(capabilities);
  const manifest = new TextDecoder().decode(await files.file(id, listed.manifest));
  const read = engineCall(capabilities, () => engine.site.readBundle(id, manifest, site.aula));
  if (read._tag === "Left") return { _tag: "Left", left: [read.left] };
  const media = new Map(read.right.media);
  return {
    _tag: "Right",
    right: {
      entry: `${listed.bundle}${read.right.entry}`,
      bytes: async (path) => {
        const file = media.get(path);
        return file == null ? null : files.file(id, file);
      },
    },
  };
}

/** The files of the page: each load of the projects and each thumbnail reads one snapshot. */
export type WorkspaceCapability = Capability<"workspace", { open(): WorkspaceFiles }>;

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

/** The engine and MathJax: what a read of the words of a chapter waits for. The G2P data and the
 * taggers load on the first text of their language. MathJax loads after the engine: it does not
 * take the bandwidth of the engine's wasm. */
export async function wordsReady(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | TexCapability>,
): Promise<void> {
  await getEngineMemoized(capabilities);
  if ("async" in capabilities.tex) await capabilities.tex.async(capabilities);
}

/** The listed projects of a snapshot of the page's files: the videos of the site list. A video
 * loads from its bundle when it is built, one time (a keyed lazy of `lazies`, ADR 17): the build
 * imports the entry file of the bundle, takes the video, loads its chapters and reads its clips
 * then. */
export async function listedWorkspace(
  capabilities: Capabilities<
    AssetsCapability | ModulesCapability | RunStorageCapability | StageCapability | TexCapability | WorkspaceCapability
  >,
  lazies: ReturnType<typeof Lazy.scope>,
): Promise<Either<Diagnostic[], ListedWorkspace>> {
  const files = capabilities.workspace.open();
  // The run is open and the engine loaded: its texts are ready for any Left of the site list.
  const site = await files.videos();
  capabilities.stage("engine");
  // No files: no videos.
  if (site == null) {
    capabilities.stage("project");
    return { _tag: "Right", right: { ids: [], project: () => null } };
  }
  if (site._tag === "Left") {
    capabilities.stage("project");
    return site;
  }
  // The script comes first, so the first request to the narrator goes at once: `readScript` runs
  // it, reads the clips that the `embed` items asked for, and runs it again only while a clip is
  // missing. A chapter reads its pictures (`m.Image`: a move makes them) just before it is drawn
  // (`readChapter` runs its moves with no clock). A path that was read is not asked for again.
  const opened = lazies.keyed(async (id: string): Promise<Either<Diagnostic[], LocalVideo>> => {
    const bundle = await openBundle(capabilities, files, site.right, id);
    if (bundle._tag === "Left") {
      capabilities.stage("project");
      return bundle;
    }
    const { media, read } = fileReader(bundle.right);
    const host = workspaceHost(await plainFrames(capabilities), media);
    const loaded = await loadBuiltVideos(capabilities, bundle.right, host, capabilities.modules);
    capabilities.stage("project");
    if (loaded._tag === "Left") return loaded;
    const video: LazyVideo =
      loaded.right.videos.find((one) => one.id === id) ?? fault(`the bundle of the video ${id} does not have it`);
    const loadedProject = await loadProject(capabilities, video, host);
    if (loadedProject._tag === "Left") return loadedProject;
    const one = loadedProject.right;
    const walked = new Set<number>();
    return {
      _tag: "Right",
      right: {
        ...one,
        readScript: async (pauses?: Pauses | null | undefined) => {
          await wordsReady(capabilities);
          return await read(() => one.script(pauses));
        },
        readChapter: async (index: number): Promise<void> => {
          if (walked.has(index)) return;
          await wordsReady(capabilities);
          await read(() => one.walk?.(index));
          walked.add(index);
        },
      },
    };
  });
  const ids = site.right.videos.map((one) => one.id);
  const project = (id: string): Promise<Either<Diagnostic[], LocalVideo>> | null | undefined =>
    ids.includes(id) ? opened(id) : null;
  return { _tag: "Right", right: { ids, project } };
}
