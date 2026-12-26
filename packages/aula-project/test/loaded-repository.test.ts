import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import type { DeclaredRepository } from "aula-engine/site";
import type { FsCapability } from "aula-voice/program";
import { describe, expect, test } from "vitest";

import {
  AulaChapter,
  AulaVideo,
  AulaLibrary,
  AulaPlaylist,
  m,
  paragraph,
  resolveVideo,
  say,
  show,
  AulaThumbnail,
  resolveChapters,
  videoRun,
} from "@beff/aula";
import { host } from "../src/program.ts";

import { loadBuiltVideos, loadProject, localProject, bundledRepositoryHost } from "../src/loaded-repository.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

/** The engine as a capability. */
const engineCapabilities = await pageEngine();

/** The repository of the bundle. */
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

/** The exports of a bundle of a repository whose entry module exports `value`. */
const rooted = (value: unknown) => ({ default: value, __aulaTheme: {} });

describe("loadBuiltVideos", () => {
  test("loads the entry file of a built RepositoryBundle without invoking any bundler", async () => {
    await using _run = await videoRun(await pageEngine());
    const bundle = { entry: "course-abc.js" };
    const seen: string[] = [];
    const loaded = await loadBuiltVideos(
      engineCapabilities,
      bundle,
      declared,
      bundledRepositoryHost(() => []),
      (file) => {
        seen.push(file);
        return Promise.resolve({
          url: "blob:test",
          exports: rooted(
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
        });
      },
    );
    expect(seen).toEqual(["course-abc.js"]);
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

/** A chapter `id` whose `timeline` throws. */
const broken = (id: string) =>
  AulaChapter({
    id,
    heading: say`Broken`,
    metaphor: "a draft",
    camera: "off",
    timeline: () => {
      throw new ReferenceError("halfEditedSymbol is not defined");
    },
  });

describe("localProject", () => {
  test("chapters that throw: the script gives the diagnostics of every one, each with its prefix", async () => {
    await using _run = await videoRun(await pageEngine());
    const good = AulaChapter({
      id: "good",
      heading: say`Good`,
      metaphor: "a square",
      camera: "off",
      timeline: () => [
        paragraph({}, {}),
        say`A square appears.`,
        show`square``25%`((s) => s.play(m.FadeIn(m.Square()))),
      ],
    });
    const video = await resolveChapters(
      resolveVideo(
        AulaVideo({
          thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
          id: "w",
          music: false,
          title: say`W`,
          chapters: [good, broken("first"), broken("second")].map(
            (chapter) => () => Promise.resolve({ default: chapter }),
          ),
        }),
        { repositoryTheme: {}, language: "en", warningsAreErrors: false },
      ),
    );
    const root = fileURLToPath(new URL("../../..", import.meta.url));
    const files = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
      ...tested,
      fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
    });
    const project = localProject(files, video, host(files, root, []));
    const expected = ["halfEditedSymbol is not defined", "halfEditedSymbol is not defined"];
    const script = project.script();
    if (script._tag === "Right") throw new Error("the script did not fail");
    expect(script.left.map((d) => d.message)).toEqual(expected);
  });
});

describe("loadProject", () => {
  test("a chapter module with no AulaChapter as its default export is an error of that chapter, at the AulaVideo call", async () => {
    await using _run = await videoRun(await pageEngine());
    const video = resolveVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "w",
        music: false,
        title: say`W`,
        // @ts-expect-error The default export of a chapter module is a chapter.
        chapters: [() => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) })],
      }),
      { repositoryTheme: {}, language: "en", warningsAreErrors: false },
    );
    const loaded = await loadProject(
      tested,
      video,
      bundledRepositoryHost(() => []),
    );
    if (loaded._tag !== "Right") throw new Error("the video loads");
    const script = loaded.right.script();
    if (script._tag !== "Left") throw new Error("its chapter does not read");
    expect(script.left.map((d) => d.message)).toEqual(["the chapter module has no AulaChapter as its default export"]);
  });
});
