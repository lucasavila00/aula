// Load a fixture project in Node, for the tests that need its videos. Vitest imports the modules, and removes their
// types. The loader of the aula program is native code, which Node does not have: crates/aula-runtime/tests/load.rs has
// the tests of its rules.

import * as fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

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
import type { DeclaredProject } from "aula-engine/site";
import { entryVideos } from "../src/loaded-project.ts";
import { diskHost, ROOT } from "./disk-host.ts";

type LoadCapabilities = Capabilities<AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability>;

/** The video `videoId` (or the first video) of the project `folder` (`loadFixtures`), and the host
 * of its files. */
export async function loadFixture(
  capabilities: LoadCapabilities,
  folder: string,
  videoId?: string | null | undefined,
): Promise<{ video: ResolvedVideo; host: Host }> {
  const { videos, host } = await loadFixtures(capabilities, folder, videoId);
  const [video] = videos;
  if (video == null) throw new Error(`the project has no video ${String(videoId)}`);
  return { video, host };
}

/** The videos of the project `folder`, or the one with the id `videoId`, with the host of its files. */
export async function loadFixtures(
  capabilities: LoadCapabilities,
  folder: string,
  videoId?: string | null | undefined,
): Promise<{ videos: ResolvedVideo[]; host: Host }> {
  const project = path.resolve(folder);
  /** `language` is the tag of a language of the catalog: `pt-BR`. */
  const json: { entry: string; theme: string; language: string } = JSON.parse(
    await fs.readFile(path.join(project, "aula.json"), "utf8"),
  );
  const language = (await getCatalogMemoized(capabilities)).languages.find(
    (row) => row.language === json.language,
  )?.language;
  if (language == null) throw new Error(`the catalog has no language ${json.language}`);
  const rel = (at: string): string => path.relative(ROOT, path.resolve(project, at)).split(path.sep).join("/");
  const declared: DeclaredProject = {
    ...json,
    language,
    warningsAreErrors: false,
    cloud: null,
    folder: project,
    treeRoot: ROOT,
    file: rel("aula.json"),
    entryPath: rel(json.entry),
    themePath: rel(json.theme),
    entryName: rel(json.entry),
  };
  const load = async (): Promise<unknown> => {
    const [entry, theme] = await Promise.all(
      [json.entry, json.theme].map(
        (at): Promise<{ readonly default: unknown }> => import(pathToFileURL(path.join(project, at)).href),
      ),
    );
    return { default: entry?.default, __aulaTheme: theme?.default };
  };
  const host = diskHost(capabilities);
  await using _run = await videoRun(capabilities);
  const loaded = await entryVideos(capabilities, declared, host, load);
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  const videos = loaded.right.videos.filter((each) => videoId == null || each.id === videoId);
  return { videos: await Promise.all(videos.map((video) => resolveChapters(video))), host };
}
