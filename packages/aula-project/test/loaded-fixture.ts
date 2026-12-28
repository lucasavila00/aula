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
  type Host,
  type NarrationLanguage,
  Problems,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { RunProject } from "aula-engine/site";
import { projectVideos } from "../src/loaded-project.ts";
import { diskHost } from "./disk-host.ts";

/** What the tests read of an `aula.json`. */
interface AulaJson {
  readonly language: NarrationLanguage;
  readonly theme: string;
  readonly playlists: readonly {
    readonly theme?: string | null | undefined;
    readonly videos: readonly {
      readonly id: string;
      readonly title: string;
      readonly music: false | { readonly seed: string };
      readonly theme?: string | null | undefined;
      readonly thumbnail: string;
      readonly chapters: readonly string[];
    }[];
  }[];
}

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
  const json: AulaJson = JSON.parse(await fs.readFile(path.join(project, "aula.json"), "utf8"));
  const run: RunProject = {
    language: json.language,
    warningsAreErrors: false,
    theme: json.theme,
    videos: json.playlists.flatMap(({ theme, videos }) =>
      videos
        .filter(({ id }) => videoId == null || id === videoId)
        .map(({ music, theme: own, ...video }) => ({
          ...video,
          theme: own,
          place: { file: "aula.json", line: 1, col: 1 },
          seed: music === false ? null : music.seed,
          playlistTheme: theme,
        })),
    ),
  };
  const importOf = (at: string): Promise<unknown> => import(pathToFileURL(path.join(project, at)).href);
  const load = async (): Promise<unknown> => {
    const themes = [run.theme, ...run.videos.flatMap(({ playlistTheme, theme }) => [playlistTheme, theme])];
    const paths = new Set(themes.flatMap((at) => (at == null ? [] : [at])));
    const modules = [...paths].map(async (at): Promise<[string, unknown]> => [at, await importOf(at)]);
    const parts = run.videos.flatMap(({ thumbnail, chapters }) => [thumbnail, ...chapters]);
    return {
      default: Object.fromEntries(await Promise.all(modules)),
      parts: Object.fromEntries(parts.map((at) => [at, () => importOf(at)])),
    };
  };
  const host = diskHost(capabilities);
  await using _run = await videoRun(capabilities);
  const loaded = await projectVideos(capabilities, run, host, load);
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  return { videos: await Promise.all(loaded.right.map((video) => resolveChapters(video))), host };
}
