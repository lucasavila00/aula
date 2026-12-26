// Load a fixture repository in Node, for the tests that need its videos. Vitest imports the modules, and removes their
// types. The loader of the aula program is native code, which Node does not have: crates/aula-runtime/tests/load.rs has
// the tests of its rules.

import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import { resolveChapters, videoRun, type ResolvedVideo } from "@beff/aula";
import {
  type AssetsCapability,
  type HighlightCapability,
  getCatalogMemoized,
  type Host,
  Problems,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { DeclaredRepository } from "aula-engine/site";
import { host as diskHost } from "../src/program.ts";
import { loadBuiltVideos } from "../src/loaded-repository.ts";
import type { FsCapability } from "../src/fs.ts";

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)));

type LoadCapabilities = Capabilities<
  AssetsCapability | FsCapability | HighlightCapability | RunStorageCapability | TexCapability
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

/** The projects of the repository `folder`, or the one with the id `videoId`, with the host of its files. */
export async function loadFixtures(
  capabilities: LoadCapabilities,
  folder: string,
  videoId?: string | null | undefined,
): Promise<{ projects: ResolvedVideo[]; host: Host }> {
  const repository = path.resolve(folder);
  /** `language` is the tag of a language of the catalog: `pt-BR`. */
  const json: { entry: string; theme: string; language: string } = JSON.parse(
    await fs.readFile(path.join(repository, "aula.json"), "utf8"),
  );
  const language = (await getCatalogMemoized(capabilities)).languages.find(
    (row) => row.language === json.language,
  )?.language;
  if (language == null) throw new Error(`the catalog has no language ${json.language}`);
  const rel = (at: string): string => path.relative(ROOT, path.resolve(repository, at)).split(path.sep).join("/");
  const declared: DeclaredRepository = {
    ...json,
    language,
    warningsAreErrors: false,
    cloud: null,
    folder: repository,
    treeRoot: ROOT,
    file: rel("aula.json"),
    entryPath: rel(json.entry),
    themePath: rel(json.theme),
    entryName: rel(json.entry),
  };
  const load = async (): Promise<unknown> => {
    const [entry, theme] = await Promise.all(
      [json.entry, json.theme].map(
        (at): Promise<{ default?: unknown | null | undefined }> =>
          import(pathToFileURL(path.join(repository, at)).href),
      ),
    );
    return { default: entry?.default, __aulaTheme: theme?.default };
  };
  const host = diskHost(capabilities, ROOT, []);
  await using _run = await videoRun(capabilities);
  const loaded = await loadBuiltVideos(capabilities, declared, host, load, true);
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  const videos = loaded.right.videos.filter((each) => videoId == null || each.id === videoId);
  return { projects: await Promise.all(videos.map((video) => resolveChapters(video))), host };
}
