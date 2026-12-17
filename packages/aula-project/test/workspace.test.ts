import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { initG2p, type EngineCapability, type TexCapability } from "aula-engine";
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
  draftSkipMessage,
  listedProjects,
  loadBuiltVideos,
  loadProject,
  localProject,
  loadVideos,
  type LocalVideo,
  oneVideo,
  workspaceHost,
  type WorkspaceFiles,
} from "../src/workspace.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await nodeEngine().getEngine();
/** The engine as a capability. */
const engineCapabilities = Capabilities.create<EngineCapability | TexCapability>({
  getEngine: () => Promise.resolve(engine),
  tex: nodeEngine().tex,
});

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
  test("a folder with no aula.json is no-aula-json, with the aula.json to create", async () => {
    await using run = await videoRun(nodeEngine());
    const loaded = await loadVideos(
      engineCapabilities,
      workspace({ "index.ts": "" }),
      workspaceHost(() => []),
      () => Promise.resolve({ load: unreached }),
      { build: unreached },
      recommendedVoice,
    );
    expect(loaded).toMatchObject({
      _tag: "Left",
      left: [
        {
          code: "no-aula-json",
          message: "no aula.json in course",
          hint: expect.stringContaining('create course/aula.json: {"entry": "./video.ts"'),
        },
      ],
    });
  });

  test("it tells when the engine is loaded, while the bundle is still in progress", async () => {
    await using run = await videoRun(nodeEngine());
    const loaded = Promise.withResolvers<void>();
    // A bundler that never answers: the load stays at the bundle, after the engine's load.
    void loadVideos(
      engineCapabilities,
      workspace({
        "aula.json": JSON.stringify({ entry: "./video.ts", theme: "./theme.ts", language: "en" }),
        "video.ts": "",
      }),
      workspaceHost(() => []),
      () => Promise.resolve({ load: unreached }),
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
    await using run = await videoRun(nodeEngine());
    const bundle = { entry: "course-abc.js" };
    const seen: string[] = [];
    let engineCalled = false;
    const loaded = await loadBuiltVideos(
      engineCapabilities,
      bundle,
      workspaceHost(() => []),
      {
        load: (file) => {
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
      },
      recommendedVoice,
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
    await using run = await videoRun(nodeEngine());
    const bundle = { entry: "course-abc.js" };
    const loaded = await loadBuiltVideos(
      engineCapabilities,
      bundle,
      workspaceHost(() => []),
      {
        load: () =>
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
      },
      recommendedVoice,
    );
    expect(loaded._tag).toBe("Right");
    if (loaded._tag !== "Right") return;
    expect(loaded.right.videos[0]?.draft).toBe(true);
  });

  test("an entry module that exports something else is not-entry, naming the file and aula.json", async () => {
    await using run = await videoRun(nodeEngine());
    const bundle = { entry: "course-abc.js" };
    const loaded = await loadBuiltVideos(
      engineCapabilities,
      bundle,
      workspaceHost(() => []),
      { load: () => Promise.resolve({ url: "blob:test", exports: rooted([]) }) },
      recommendedVoice,
    );
    expect(loaded).toMatchObject({
      _tag: "Left",
      left: [
        {
          code: "not-entry",
          message:
            "the default export of main.ts is not an AulaVideo, an AulaSeries or an AulaLibrary, as aula.json declares it as entry",
          hint: "write `export default AulaVideo({ id, title, music, chapters })`, `export default AulaSeries({ id, title, videos })` or `export default AulaLibrary({ id, title, series })`",
        },
      ],
    });
  });
});

describe("declaredModulesOf", () => {
  test("a bundle with no __aulaJson throws, and the record is read as written", async () => {
    await using run = await videoRun(nodeEngine());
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
    expect(declaredModulesOf({ __aulaJson: { ...record, language: "pt-BR" } })).toEqual({
      file: "aula.json",
      entryWritten: "./main.ts",
      themeWritten: "./theme.ts",
      entryPath: "main.ts",
      themePath: "theme.ts",
      language: "pt-BR",
      warningsAreErrors: false,
    });
  });

  test("a record that does not parse throws, naming __aulaJson and each failure", async () => {
    await using run = await videoRun(nodeEngine());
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
      '(language) expected one of "en", "es", "pt-BR"..., received: undefined',
    );
    expect(() => declaredModulesOf({ __aulaJson: { ...record, language: "en-GB" } })).toThrow(
      '(language) expected one of "en", "es", "pt-BR"..., received: "en-GB"',
    );
    expect(() => declaredModulesOf({ __aulaJson: "aula.json" })).toThrow(
      'the bundle\'s __aulaJson does not have its format: expected object, received: "aula.json"',
    );
  });

  test("loadBuiltVideos throws the bundle's __aulaJson fault", async () => {
    await using run = await videoRun(nodeEngine());
    const bundle = { entry: "course-abc.js" };
    await expect(
      loadBuiltVideos(
        engineCapabilities,
        bundle,
        workspaceHost(() => []),
        {
          load: () =>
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
        },
        recommendedVoice,
      ),
    ).rejects.toThrow("the bundle's __aulaJson does not have its format: (themePath) expected string, received: 3");
  });
});

/** A local project stub for `listedProjects` tests. */
const listed = (name: string, draft: boolean): LocalVideo => ({
  id: name,
  file: `${name}/index.ts`,
  series: "course",
  music: false,
  narrator: "aula/aula",
  voice: "aula/aula",
  language: "en",
  captions: { on: true, size: "medium", colors: "white-on-dark" },
  pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
  mode: "viewer",
  page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
  background: "#0F1318",
  notice: null,
  title: name,
  draft,
  chapters: 1,
  titles: [name],
  names: ["title"],
  script: () => ({ _tag: "Right", right: { script: [] } }),
  texts: () => ({ _tag: "Right", right: [] }),
  render: () => ({ _tag: "Left", left: [] }),
  chapterPlaces: [],
  thumbnailModule: () => Promise.resolve({ _tag: "Left", left: [] }),
  thumbnail: () => ({ _tag: "Left", left: [] }),
});

describe("listedProjects", () => {
  test("omits draft projects, including a singleton draft at the root", async () => {
    await using run = await videoRun(nodeEngine());
    expect(listedProjects([listed("done", false), listed("wip", true)], {}).map((p) => p.id)).toEqual(["done"]);
    expect(listedProjects([listed("wip", true)], {}).map((p) => p.id)).toEqual([]);
  });

  test("includeDrafts keeps every project", async () => {
    await using run = await videoRun(nodeEngine());
    const projects = [listed("done", false), listed("wip", true)];
    expect(listedProjects(projects, { includeDrafts: true }).map((p) => p.id)).toEqual(["done", "wip"]);
    expect(listedProjects([listed("wip", true)], { includeDrafts: true }).map((p) => p.id)).toEqual(["wip"]);
  });
});

test("draftSkipMessage names the video and the flag", async () => {
  await using run = await videoRun(nodeEngine());
  expect(draftSkipMessage("wip")).toBe("skipping wip because it is a draft (pass --include-drafts to check it)");
});

describe("oneVideo", () => {
  const videos = [
    { id: "intro", draft: false },
    { id: "wip", draft: true },
  ];
  const options = { command: "export", entry: "course/main.ts", includeDrafts: false };
  test("a series needs --video, and the error names the videos", async () => {
    await using run = await videoRun(nodeEngine());
    expect(() => oneVideo(videos, { ...options, series: true, video: undefined })).toThrow(
      "aula export needs one video: course/main.ts is a series; give --video <id>",
    );
  });
  test("--video picks the video by its id", async () => {
    await using run = await videoRun(nodeEngine());
    expect(oneVideo(videos, { ...options, series: true, video: "intro" })).toBe(videos[0]);
  });
  test("a name that the series does not have is an error", async () => {
    await using run = await videoRun(nodeEngine());
    expect(() => oneVideo(videos, { ...options, series: true, video: "nope" })).toThrow(
      "aula export: course/main.ts has no video nope",
    );
  });
  test("a draft needs --include-drafts", async () => {
    await using run = await videoRun(nodeEngine());
    expect(() => oneVideo(videos, { ...options, series: true, video: "wip" })).toThrow("wip is a draft");
    expect(oneVideo(videos, { ...options, series: true, video: "wip", includeDrafts: true })).toBe(videos[1]);
  });
  test("a video alone needs no --video", async () => {
    await using run = await videoRun(nodeEngine());
    expect(oneVideo([videos[0] ?? { id: "", draft: false }], { ...options, series: false, video: undefined })).toBe(
      videos[0],
    );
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
    await using run = await videoRun(nodeEngine());
    await initG2p(engine);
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
    const files = Capabilities.create<EngineCapability | FsCapability | TexCapability>({
      getEngine: nodeEngine().getEngine,
      tex: nodeEngine().tex,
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
    await using run = await videoRun(nodeEngine());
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
