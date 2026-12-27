import { Capabilities } from "@beff/diy";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import type { DeclaredRepository } from "aula-engine/site";
import { describe, expect, test } from "vitest";

import { AulaVideo, AulaLibrary, AulaPlaylist, m, say, AulaThumbnail, videoRun } from "@beff/aula";

import { entryVideos } from "../src/loaded-repository.ts";
import { pageEngine } from "aula-engine/test";
import { diskHost } from "./disk-host.ts";

/** The root bag of a test. */
const tested = await pageEngine();

const files = Capabilities.create<AssetsCapability | RunStorageCapability | TexCapability>({
  ...tested,
});

/** The engine as a capability. */
const engineCapabilities = await pageEngine();

/** The repository of the entry. */
const declared: DeclaredRepository = {
  entry: "./main.ts",
  theme: "./theme.ts",
  language: "en",
  warningsAreErrors: false,
  cloud: null,
  folder: "/repository",
  treeRoot: "/repository",
  file: "aula.json",
  entryPath: "main.ts",
  themePath: "theme.ts",
  entryName: "main.ts",
};

/** The exports of the entry of a repository whose entry module exports `value`. */
const rooted = (value: unknown) => ({ default: value, __aulaTheme: {} });

describe("entryVideos", () => {
  test("gives the site and the videos of the entry", async () => {
    await using _run = await videoRun(await pageEngine());
    const loaded = await entryVideos(engineCapabilities, declared, diskHost(files), () =>
      Promise.resolve(
        rooted(
          AulaLibrary({
            id: "course",
            title: "Course",
            description: "All of it.",
            playlists: [
              AulaPlaylist({
                id: "basics",
                title: "Basics",
                videos: [
                  AulaVideo({
                    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
                    id: "intro",
                    music: false,
                    title: say`Intro`,
                    chapters: [],
                  }),
                ],
              }),
            ],
          }),
        ),
      ),
    );
    expect(loaded._tag).toBe("Right");
    if (loaded._tag !== "Right") return;
    expect(loaded.right).toMatchObject({ root: "library", title: "Course", description: "All of it." });
    expect(loaded.right.playlists).toEqual([
      { id: "basics", title: "Basics", description: undefined, videos: ["intro"] },
    ]);
    expect(loaded.right.videos.map((v) => ({ id: v.id, playlist: v.playlist, title: v.title }))).toEqual([
      { id: "intro", playlist: "basics", title: "Intro" },
    ]);
  });
});
