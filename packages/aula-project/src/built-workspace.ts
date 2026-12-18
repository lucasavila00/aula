// A prebuilt workspace (`aula site`, `aula web`) as the page's build worker reads it: the files of
// the page (the bundle and the files that the engine reads), the modules of the bundle and the
// stages of a load are I/O of the bag. The listed projects of a load are a function of the bag.

import type { Capabilities, Capability } from "@beff/diy";
import { type LazyVideo, videoRun } from "@beff/aula";
import {
  type AssetsCapability,
  type Diagnostic,
  type Either,
  type EngineClient,
  fault,
  getEngineMemoized,
  Lazy,
  type MediaSource,
  planned,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { Pauses } from "aula-site";
import { plainFrames } from "aula-video";
import { effectiveVoice, type VoiceChoice } from "aula-voice";

import type { WorkspaceBundle } from "./bundle.ts";
import type { ListedWorkspace } from "./videos.ts";
import { type LoadFile, type LocalVideo, loadBuiltVideos, loadProject, workspaceHost } from "./workspace.ts";

/** One snapshot of the files of the page: its prebuilt bundle (null when the page has no files),
 * and the bytes of a file (a clip of an `embed`, a picture of `m.Image`, a font file). */
export interface WorkspaceFiles {
  bundle(): Promise<Either<Diagnostic[], Pick<WorkspaceBundle, "entry" | "includeDrafts">> | null | undefined>;
  bytes(path: string): Promise<Uint8Array | null | undefined>;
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
export function fileReader(files: Pick<WorkspaceFiles, "bytes">): {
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
): Promise<EngineClient> {
  const engine = await getEngineMemoized(capabilities);
  if ("async" in capabilities.tex) await capabilities.tex.async();
  return engine;
}

/** The listed projects of a snapshot of the page's files, each video resolved for the voice that
 * speaks it with the player's setting `voices`. A video loads its chapters when it is built, one
 * time (a keyed lazy of `lazies`, ADR 17), and it reads its clips then. */
export async function listedWorkspace(
  capabilities: Capabilities<
    AssetsCapability | ModulesCapability | RunStorageCapability | StageCapability | TexCapability | WorkspaceCapability
  >,
  voices: VoiceChoice,
  lazies: ReturnType<typeof Lazy.scope>,
): Promise<Either<Diagnostic[], ListedWorkspace>> {
  const files = capabilities.workspace.open();
  const { media, read } = fileReader(files);
  // Fetch any prebuilt bundle in parallel with loading the engine WASM. Loading the engine
  // before returning a Left guarantees that the texts of its diagnostics have the engine ready.
  const [prebuilt, engine] = await Promise.all([
    files.bundle(),
    getEngineMemoized(capabilities).then((made) => {
      capabilities.stage("engine");
      return made;
    }),
  ]);
  // No files: no videos.
  if (prebuilt == null) {
    capabilities.stage("project");
    return { _tag: "Right", right: { ids: [], project: () => null } };
  }
  if (prebuilt._tag === "Left") {
    capabilities.stage("project");
    return prebuilt;
  }
  const includeDrafts = prebuilt.right.includeDrafts === true;
  const host = workspaceHost(await plainFrames(capabilities), media);
  const loaded = await loadBuiltVideos(capabilities, prebuilt.right, host, capabilities.modules, (recommended) =>
    effectiveVoice(recommended, voices),
  );
  capabilities.stage("project");
  if (loaded._tag === "Left") return loaded;
  const listed = planned(engine, () =>
    engine.engine.runVideos(
      {
        command: "site",
        entry: prebuilt.right.entry,
        series: loaded.right.root !== "video",
        includeDrafts,
        one: false,
      },
      loaded.right.videos.map((video) => ({ id: video.id, draft: video.draft ?? false })),
    ),
  )
    .filter((video) => video.skip == null)
    .map(({ id }) => loaded.right.videos.find((video) => video.id === id) ?? fault(`no listed video ${id}`));
  // The script comes first, so the first request to the narrator goes at once: `readScript` runs
  // it, reads the clips that the `embed` items asked for, and runs it again only while a clip is
  // missing. A chapter reads its pictures (`m.Image`: a move makes them) just before it is drawn
  // (`readChapter` runs its moves with no clock). A path that was read is not asked for again.
  const withReads = async (video: LazyVideo): Promise<Either<Diagnostic[], LocalVideo>> => {
    const loadedProject = await loadProject(engine, video, host);
    if (loadedProject._tag === "Left") return loadedProject;
    const one = loadedProject.right;
    const walked = new Set<number>();
    return {
      _tag: "Right",
      right: {
        ...one,
        readScript: async (pauses?: Pauses | null | undefined) => {
          await wordsReady(capabilities);
          await using run = await videoRun(capabilities);
          return await read(() => one.script(pauses));
        },
        readChapter: async (index: number): Promise<void> => {
          if (walked.has(index)) return;
          await wordsReady(capabilities);
          await using run = await videoRun(capabilities);
          await read(() => one.walk?.(index));
          walked.add(index);
        },
      },
    };
  };
  const opened = lazies.keyed((id: string) =>
    withReads(listed.find((one) => one.id === id) ?? fault(`no listed video ${id}`)),
  );
  const project = (id: string): Promise<Either<Diagnostic[], LocalVideo>> | null | undefined =>
    listed.some((one) => one.id === id) ? opened(id) : null;
  return { _tag: "Right", right: { ids: listed.map((one) => one.id), project } };
}
