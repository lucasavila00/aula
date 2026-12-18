import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import type { TexCapability, AssetsCapability, RunStorageCapability } from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import { describe, expect, test } from "vitest";

import {
  AulaChapter,
  AulaVideo,
  AulaLibrary,
  AulaSeries,
  m,
  paragraph,
  resolveVideo,
  say,
  show,
  recommendedVoice,
  AulaThumbnail,
  resolveChapters,
  videoRun,
} from "@beff/aula";
import { host } from "../src/node.ts";

import {
  declaredModulesOf,
  loadBuiltVideos,
  loadProject,
  localProject,
  loadVideos,
  workspaceHost,
  type WorkspaceFiles,
} from "../src/workspace.ts";
import { nodeEngine } from "@beff/aula/node";
import { getG2pMemoized } from "aula-engine";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());
/** The engine as a capability. */
const engineCapabilities = await nodeEngine();

/** A workspace in memory: the files `files`, by their paths. */
const workspace = (files: Record<string, string>): WorkspaceFiles => ({
  name: () => Promise.resolve("course"),
  read: (path) => Promise.resolve(files[path]),
  list: () => Promise.resolve([]),
});

/** The record of the root's `aula.json` that a bundle exports (`__aulaJson`). */
const record = {
  file: "aula.json",
  entry: "./main.ts",
  theme: "./theme.ts",
  entryPath: "main.ts",
  themePath: "theme.ts",
  language: "en",
  warningsAreErrors: false,
};

/** The exports of a bundle of a root whose entry module exports `value`. */
const rooted = (value: unknown) => ({ default: value, __aulaJson: record, __aulaTheme: {} });

/** A step that the test must not reach. */
const unreached = (): never => {
  throw new Error("the load went past the list of the projects");
};

/** A bundler's build that never answers. */
const unanswered = (): Promise<never> => new Promise(() => undefined);

describe("loadVideos", () => {
  test("it tells when the engine is loaded, while the bundle is still in progress", async () => {
    await using run = await videoRun(await nodeEngine());
    const loaded = Promise.withResolvers<void>();
    // A bundler that never answers: the load stays at the bundle, after the engine's load.
    void loadVideos(
      engineCapabilities,
      workspace({
        "aula.json": JSON.stringify({ entry: "./video.ts", theme: "./theme.ts", language: "en" }),
        "video.ts": "",
      }),
      workspaceHost(() => []),
      () => Promise.resolve(unreached),
      { build: unanswered },
      recommendedVoice,
      () => {
        loaded.resolve();
      },
    );
    await expect(loaded.promise).resolves.toBeUndefined();
  });
});

describe("loadBuiltVideos", () => {
  test("loads the entry file of a prebuilt WorkspaceBundle without invoking any bundler", async () => {
    await using run = await videoRun(await nodeEngine());
    const bundle = { entry: "course-abc.js" };
    const seen: string[] = [];
    let engineCalled = false;
    const loaded = await loadBuiltVideos(
      engineCapabilities,
      bundle,
      workspaceHost(() => []),
      (file) => {
        seen.push(file);
        return Promise.resolve({
          url: "blob:test",
          exports: rooted(
            AulaLibrary({
              id: "course",
              title: "Course",
              description: "All of it.",
              series: [
                AulaSeries({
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
      recommendedVoice,
      undefined,
      undefined,
      () => {
        engineCalled = true;
      },
    );
    expect(engineCalled).toBe(true);
    expect(seen).toEqual(["course-abc.js"]);
    expect(loaded._tag).toBe("Right");
    if (loaded._tag !== "Right") return;
    expect(loaded.right).toMatchObject({ root: "library", title: "Course", description: "All of it." });
    expect(loaded.right.series).toEqual([{ id: "basics", title: "Basics", description: undefined, videos: ["intro"] }]);
    expect(loaded.right.videos.map((v) => ({ id: v.id, series: v.series, title: v.title }))).toEqual([
      { id: "intro", series: "basics", title: "Intro" },
    ]);
    expect(loaded.right.videos[0]?.draft).toBe(false);
  });

  test("draft: true on AulaVideo is kept on the loaded project", async () => {
    await using run = await videoRun(await nodeEngine());
    const bundle = { entry: "course-abc.js" };
    const loaded = await loadBuiltVideos(
      engineCapabilities,
      bundle,
      workspaceHost(() => []),
      () =>
        Promise.resolve({
          url: "blob:test",
          exports: rooted(
            AulaVideo({
              thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
              id: "wip",
              music: false,
              title: say`WIP`,
              draft: true,
              chapters: [],
            }),
          ),
        }),
      recommendedVoice,
    );
    expect(loaded._tag).toBe("Right");
    if (loaded._tag !== "Right") return;
    expect(loaded.right.videos[0]?.draft).toBe(true);
  });
});

describe("declaredModulesOf", () => {
  test("a bundle with no __aulaJson throws, and the record is read as written", async () => {
    await using run = await videoRun(await nodeEngine());
    expect(() => declaredModulesOf({ default: [] })).toThrow("the bundle's __aulaJson does not have its format:");
    expect(declaredModulesOf({ __aulaJson: record })).toEqual({
      file: "aula.json",
      entryWritten: "./main.ts",
      themeWritten: "./theme.ts",
      entryPath: "main.ts",
      themePath: "theme.ts",
      language: "en",
      warningsAreErrors: false,
    });
    expect(declaredModulesOf({ __aulaJson: { ...record, language: "pt-br" } })).toEqual({
      file: "aula.json",
      entryWritten: "./main.ts",
      themeWritten: "./theme.ts",
      entryPath: "main.ts",
      themePath: "theme.ts",
      language: "pt-br",
      warningsAreErrors: false,
    });
  });

  test("a record that does not parse throws, naming __aulaJson and each failure", async () => {
    await using run = await videoRun(await nodeEngine());
    expect(() => declaredModulesOf({ __aulaJson: { ...record, entryPath: 3 } })).toThrow(
      "the bundle's __aulaJson does not have its format: (entryPath) expected string, received: 3",
    );
    expect(() => declaredModulesOf({ __aulaJson: { entry: "./main.ts" } })).toThrow(
      "the bundle's __aulaJson does not have its format:",
    );
    expect(() => declaredModulesOf({ __aulaJson: { entry: "./main.ts" } })).toThrow(
      "(file) expected string, received: undefined",
    );
    expect(() => declaredModulesOf({ __aulaJson: { entry: "./main.ts" } })).toThrow(
      '(language) expected one of "en", "es", "pt-br"..., received: undefined',
    );
    expect(() => declaredModulesOf({ __aulaJson: { ...record, language: "en-GB" } })).toThrow(
      '(language) expected one of "en", "es", "pt-br"..., received: "en-GB"',
    );
    expect(() => declaredModulesOf({ __aulaJson: "aula.json" })).toThrow(
      'the bundle\'s __aulaJson does not have its format: expected object, received: "aula.json"',
    );
  });

  test("loadBuiltVideos throws the bundle's __aulaJson fault", async () => {
    await using run = await videoRun(await nodeEngine());
    const bundle = { entry: "course-abc.js" };
    await expect(
      loadBuiltVideos(
        engineCapabilities,
        bundle,
        workspaceHost(() => []),
        () =>
          Promise.resolve({
            url: "blob:bundle",
            exports: {
              default: AulaVideo({
                thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
                id: "intro",
                music: false,
                title: say`Intro`,
                chapters: [],
              }),
              __aulaJson: { ...record, themePath: 3 },
            },
          }),
        recommendedVoice,
        undefined,
        undefined,
      ),
    ).rejects.toThrow("the bundle's __aulaJson does not have its format: (themePath) expected string, received: 3");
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
  test("chapters that throw: the script and the texts give the diagnostics of every one, each with its prefix", async () => {
    await using run = await videoRun(await nodeEngine());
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
        { rootTheme: {}, language: "en", warningsAreErrors: false, voice: recommendedVoice, notice: undefined },
      ),
    );
    const root = fileURLToPath(new URL("../../..", import.meta.url));
    const files = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
      ...tested,
      fs: { ...fs, existsSync, statSync, readFileSync },
    });
    const project = localProject(engine, video, host(files, engine, root, []));
    const expected = [
      "video w, chapter 2: halfEditedSymbol is not defined",
      "video w, chapter 3: halfEditedSymbol is not defined",
    ];
    const script = project.script();
    if (script._tag === "Right") throw new Error("the script did not fail");
    expect(script.left.map((d) => d.message)).toEqual(expected);
    const texts = project.texts();
    if (texts._tag === "Right") throw new Error("the texts did not fail");
    expect(texts.left.map((d) => d.message)).toEqual(expected);
  });
});

describe("loadProject", () => {
  test("a chapter module with no AulaChapter as its default export is an error of that chapter, at the AulaVideo call", async () => {
    await using run = await videoRun(await nodeEngine());
    const video = resolveVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "w",
        music: false,
        title: say`W`,
        // @ts-expect-error The default export of a chapter module is a chapter.
        chapters: [() => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) })],
      }),
      { rootTheme: {}, language: "en", warningsAreErrors: false, voice: recommendedVoice, notice: undefined },
    );
    const loaded = await loadProject(
      engine,
      video,
      workspaceHost(() => []),
    );
    if (loaded._tag !== "Right") throw new Error("the video loads");
    const texts = loaded.right.texts();
    if (texts._tag !== "Left") throw new Error("its chapter does not read");
    expect(texts.left.map((d) => d.message)).toEqual([
      "video w, chapter 1: the chapter module has no AulaChapter as its default export",
    ]);
  });
});
