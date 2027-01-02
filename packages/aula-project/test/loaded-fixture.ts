// Load a fixture project in Node, for the tests that need its videos. Vitest imports the modules, and removes their
// types. The loader of the aula program is native code, which Node does not have: crates/aula-runtime/tests/load.rs has
// the tests of its rules.

import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { ResolvedVideo } from "@beff/aula";
import { resolveChapters, videoRun } from "@beff/aula/commands";
import {
  type AssetsCapability,
  type HighlightCapability,
  type Host,
  Problems,
  type RunProject,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { NarrationLanguage } from "aula-contract";
import { projectVideos } from "../src/loaded-project.ts";
import { diskHost } from "./disk-host.ts";

/** The project of the fixtures. */
export const FIXTURES = path.dirname(fileURLToPath(import.meta.resolve("fixture-videos/aula.json")));

/** What the tests read of an `aula.json`. */
interface AulaJson {
  readonly language: NarrationLanguage;
  readonly theme: string;
  readonly playlists: readonly {
    readonly theme?: string | null | undefined;
    readonly videos: readonly {
      readonly localId: string;
      readonly title: string;
      readonly music: false | { readonly seed: string };
      readonly theme?: string | null | undefined;
      readonly thumbnail: string;
      readonly intro?: string | null | undefined;
      readonly chapters: readonly string[];
    }[];
  }[];
}

type LoadCapabilities = Capabilities<AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability>;

/** The video `localId` (or the first video) of the project `folder` (`loadFixtures`), and the host
 * of its files. */
export async function loadFixture(
  capabilities: LoadCapabilities,
  folder: string,
  localId?: string | null | undefined,
): Promise<{ video: ResolvedVideo; host: Host }> {
  const { videos, host } = await loadFixtures(capabilities, folder, localId);
  const [video] = videos;
  if (video == null) throw new Error(`the project has no video ${String(localId)}`);
  return { video, host };
}

/** The videos of the project `folder`, or the one with the `localId`, with the host of its files. */
export async function loadFixtures(
  capabilities: LoadCapabilities,
  folder: string,
  localId?: string | null | undefined,
): Promise<{ videos: ResolvedVideo[]; host: Host }> {
  const project = path.resolve(folder);
  const json: AulaJson = JSON.parse(await fs.readFile(path.join(project, "aula.json"), "utf8"));
  const run: RunProject = {
    language: json.language,
    warningsAreErrors: false,
    theme: json.theme,
    videos: json.playlists.flatMap(({ theme, videos }) =>
      videos
        .filter(({ localId: each }) => localId == null || each === localId)
        .map(({ music, theme: own, ...video }) => ({
          ...video,
          intro: video.intro,
          theme: own,
          place: { id: "aula.json", line: 1, col: 1 },
          seed: music === false ? null : music.seed,
          playlistTheme: theme,
        })),
    ),
  };
  const load = (at: string): Promise<unknown> => import(pathToFileURL(path.join(project, at)).href);
  const host = diskHost(capabilities);
  await using _run = await videoRun(capabilities);
  const loaded = await projectVideos(capabilities, run, host, load);
  if (loaded._tag === "Left") throw new Problems(loaded.left);
  const videos = loaded.right.map((video) => {
    if (video._tag === "Left") throw new Problems(video.left);
    return resolveChapters(video.right, host);
  });
  return { videos: await Promise.all(videos), host };
}
