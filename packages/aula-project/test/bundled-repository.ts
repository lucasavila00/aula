// Load a fixture repository through its bundle, as `aula check` does: the tree of files on the disk,
// the synthetic entry of `aula.json`, source maps that name the original modules and the host that
// reads the files of the tree. Tests read the project and use the host for the files it names.

import { existsSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import { resolveChapters, videoRun, type ResolvedVideo } from "@beff/aula";
import {
  type AssetsCapability,
  getCatalogMemoized,
  type Host,
  type MediaSource,
  Problems,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import { bundleFrames, getSourceMapsMemoized } from "aula-video";
import { bundleRepository, SOURCE_PREFIX, type Tree, type RepositoryBundle } from "../src/bundle.ts";
import type { EsbuildCapability } from "../src/bundler.ts";
import { writtenBundle } from "../src/program.ts";
import {
  declaredEntryTree,
  loadBuiltVideos,
  REPOSITORY_ENTRY,
  bundledRepositoryHost,
} from "../src/loaded-repository.ts";
import type { FsCapability } from "aula-voice/program";

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)));

/** The files of the checkout on the disk, as a `Tree`. */
function diskTree(): Tree {
  const root = ROOT;
  const at = (file: string): string => path.resolve(root, file);
  const kind = (file: string): "file" | "folder" | null | undefined => {
    const full = at(file);
    if (!existsSync(full)) return undefined;
    const stat = statSync(full);
    return stat.isFile() ? "file" : stat.isDirectory() ? "folder" : undefined;
  };
  return {
    read: async (file) => (kind(file) === "file" ? fs.readFile(at(file), "utf8") : null),
    list: async (sub) => {
      if (kind(sub) !== "folder") return [];
      const entries = await fs.readdir(at(sub), { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .toSorted();
    },
  };
}

type LoadCapabilities = Capabilities<
  AssetsCapability | EsbuildCapability | FsCapability | RunStorageCapability | TexCapability
>;

/** The project `videoId` (or the first video) of the repository `folder` (`loadFixtures`), and the host
 * of its files. */
export async function loadFixture(
  capabilities: LoadCapabilities,
  folder: string,
  videoId?: string | null | undefined,
): Promise<{ project: ResolvedVideo; host: Host }> {
  const { projects, host } = await loadFixtures(capabilities, folder, videoId);
  const [project] = projects;
  if (project == null) throw new Error(`the repository has no video ${String(videoId)}`);
  return { project, host };
}

/** The projects of the repository `folder`, or the one with the id `videoId`, loaded through
 * its bundle, and the host of its files. */
export async function loadFixtures(
  capabilities: LoadCapabilities,
  folder: string,
  videoId?: string | null | undefined,
): Promise<{ projects: ResolvedVideo[]; host: Host }> {
  const repository = path.resolve(folder);
  const declared = path.join(repository, "aula.json");
  /** `language` is the tag of a language of the catalog: `pt-BR`. */
  const json: { entry: string; theme: string; language: string } = JSON.parse(await fs.readFile(declared, "utf8"));
  const language = (await getCatalogMemoized(capabilities)).languages.find(
    (row) => row.tag === json.language,
  )?.language;
  if (language == null) throw new Error(`the catalog has no language ${json.language}`);
  const rel = (at: string): string => path.relative(ROOT, path.resolve(repository, at)).split(path.sep).join("/");
  const tree = diskTree();
  const modules = {
    file: rel(declared),
    entryWritten: json.entry,
    themeWritten: json.theme,
    entryPath: rel(json.entry),
    themePath: rel(json.theme),
    themeIsPackage: false,
    language,
    warningsAreErrors: false,
  };
  const bundled = await bundleRepository(
    capabilities,
    declaredEntryTree(tree, modules),
    path.basename(repository),
    REPOSITORY_ENTRY,
  );
  if (bundled._tag === "Left") throw new Problems(bundled.left);
  await using scratch = await fs.mkdtempDisposable(path.join(path.dirname(repository), "aula-bundled-"));
  const parts: RepositoryBundle = bundled.right.bundle;
  const maps = getSourceMapsMemoized(capabilities);
  const load = await writtenBundle(
    capabilities,
    path.join(scratch.path, "bundle"),
    parts.files,
    // Vitest finds the provided packages (vitest.config.ts).
    (code) => code,
    (url) => import(url),
    (file, map) => {
      maps.add(pathToFileURL(file).href, map, SOURCE_PREFIX);
      maps.add(file, map, SOURCE_PREFIX);
    },
  );
  const media = (file: string): MediaSource | null | undefined => {
    const full = path.resolve(ROOT, file);
    const stat = capabilities.fs.statSync(full, { throwIfNoEntry: false });
    return stat?.isFile() === true
      ? { size: stat.size, read: () => new Uint8Array(capabilities.fs.readFileSync(full)) }
      : undefined;
  };
  const host = bundledRepositoryHost(await bundleFrames(capabilities, maps.original), media);
  await using _run = await videoRun(capabilities);
  const loaded = await loadBuiltVideos(capabilities, parts, host, load, true);
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  const videos = loaded.right.videos.filter((each) => videoId == null || each.id === videoId);
  return { projects: await Promise.all(videos.map((video) => resolveChapters(video))), host };
}
