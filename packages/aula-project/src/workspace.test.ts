import { describe, expect, test } from "vitest";

import { defineChapter, defineProject, defineSeries, m, paragraph, readChapter, say, show } from "@beff/aula-core";
import { chapterNarration, narrationScript } from "@beff/aula-core/text";
import { PROVIDED_IMPORTS, type WorkspaceBundle } from "@beff/aula-bundle";

import {
  draftSkipMessage,
  listedProjects,
  loadBuiltProjects,
  loadProjects,
  localProject,
  type LocalProject,
  oneVideo,
  workspaceHost,
  type WorkspaceFiles,
} from "./workspace.ts";

/** A workspace in memory: the files `files`, by their paths. */
const workspace = (files: Record<string, string>): WorkspaceFiles => ({
  name: () => Promise.resolve("course"),
  read: (path) => Promise.resolve(files[path] ?? null),
  list: () => Promise.resolve([]),
});

/** A step that the test must not reach. */
const unreached = (): never => {
  throw new Error("the load went past the list of the projects");
};

/** A bundler's build that never answers. */
const unanswered = (): Promise<never> => new Promise(() => undefined);

describe("loadProjects", () => {
  test("a folder with no index.ts is an error that names it", async () => {
    await expect(
      loadProjects(
        workspace({ "intro/index.ts": "" }),
        workspaceHost(() => []),
        { load: unreached },
        { build: unreached },
        {},
      ),
    ).rejects.toThrow("no index.ts in course: export default defineProject(...) or defineSeries(...)");
  });

  test("it tells when the engine is loaded, while the bundle is still in progress", async () => {
    const loaded = Promise.withResolvers<void>();
    // A bundler that never answers: the load stays at the bundle, after the engine's load.
    void loadProjects(
      workspace({ "index.ts": "" }),
      workspaceHost(() => []),
      { load: unreached },
      { build: unanswered },
      {},
      () => {
        loaded.resolve();
      },
    );
    await expect(loaded.promise).resolves.toBeUndefined();
  });
});

describe("loadBuiltProjects", () => {
  test("loads a prebuilt WorkspaceBundle without invoking any bundler and links player imports", async () => {
    const bundle: WorkspaceBundle = {
      name: "course",
      code: `import { defineProject } from ${JSON.stringify(PROVIDED_IMPORTS["@beff/aula"])};\nexport default defineProject({ id: "intro", music: false, title: "Intro", chapters: [] });\n`,
      map: '{"version":3,"sources":[],"mappings":""}',
    };
    const seen: string[] = [];
    let engineCalled = false;
    const loaded = await loadBuiltProjects(
      bundle,
      workspaceHost(() => []),
      {
        load: ({ code }) => {
          seen.push(code);
          return Promise.resolve({
            url: "blob:test",
            exports: {
              default: defineSeries({
                id: "course",
                title: "Course",
                sections: [
                  defineSeries({
                    id: "basics",
                    title: "Basics",
                    sections: [defineProject({ id: "intro", music: false, title: "Intro", chapters: [] })],
                  }),
                ],
              }),
            },
          });
        },
      },
      { "@beff/aula": "https://site.test/assets/abc/aula.js" },
      () => {
        engineCalled = true;
      },
    );
    expect(engineCalled).toBe(true);
    expect(seen[0]).toContain(`from "https://site.test/assets/abc/aula.js"`);
    expect(seen[0]).not.toContain("aula-provide:");
    expect(loaded._tag).toBe("Right");
    if (loaded._tag !== "Right") return;
    expect(loaded.right.title).toBe("Course");
    expect(loaded.right.projects.map((p) => ({ name: p.name, sections: p.sections, title: p.title }))).toEqual([
      { name: "intro", sections: [{ id: "basics", title: "Basics" }], title: "Intro" },
    ]);
    expect(loaded.right.projects[0]?.draft).toBe(false);
  });

  test("draft: true on defineProject is kept on the loaded project", async () => {
    const bundle: WorkspaceBundle = {
      name: "course",
      code: `import { defineProject } from ${JSON.stringify(PROVIDED_IMPORTS["@beff/aula"])};\nexport default defineProject({ id: "wip", music: false, title: "WIP", draft: true, chapters: [] });\n`,
      map: '{"version":3,"sources":[],"mappings":""}',
    };
    const loaded = await loadBuiltProjects(
      bundle,
      workspaceHost(() => []),
      {
        load: () =>
          Promise.resolve({
            url: "blob:test",
            exports: { default: defineProject({ id: "wip", music: false, title: "WIP", draft: true, chapters: [] }) },
          }),
      },
      PROVIDED_IMPORTS,
    );
    expect(loaded._tag).toBe("Right");
    if (loaded._tag !== "Right") return;
    expect(loaded.right.projects[0]?.draft).toBe(true);
  });

  test("an index.ts that exports something else is a diagnostic that names the file", async () => {
    const bundle: WorkspaceBundle = { name: "course", code: "", map: '{"version":3,"sources":[],"mappings":""}' };
    const loaded = await loadBuiltProjects(
      bundle,
      workspaceHost(() => []),
      { load: () => Promise.resolve({ url: "blob:test", exports: { default: [] } }) },
      PROVIDED_IMPORTS,
    );
    expect(loaded).toMatchObject({
      _tag: "Left",
      left: [
        {
          message: expect.stringContaining(
            "the default export of index.ts is not made by defineProject or defineSeries",
          ),
        },
      ],
    });
  });
});

/** A local project stub for `listedProjects` tests. */
const listed = (name: string, draft: boolean): LocalProject => ({
  name,
  sections: [],
  music: false,
  recommendedNarrator: "aula-voice",
  title: name,
  draft,
  chapters: 1,
  titles: [name],
  names: ["title"],
  script: () => ({ _tag: "Right", right: { script: [] } }),
  render: () => ({ _tag: "Left", left: [] }),
  measure: () => ({ _tag: "Left", left: [] }),
});

describe("listedProjects", () => {
  test("omits draft projects, including a singleton draft at the root", () => {
    expect(listedProjects([listed("done", false), listed("wip", true)]).map((p) => p.name)).toEqual(["done"]);
    expect(listedProjects([listed("wip", true)]).map((p) => p.name)).toEqual([]);
  });

  test("includeDrafts keeps every project", () => {
    const projects = [listed("done", false), listed("wip", true)];
    expect(listedProjects(projects, { includeDrafts: true }).map((p) => p.name)).toEqual(["done", "wip"]);
    expect(listedProjects([listed("wip", true)], { includeDrafts: true }).map((p) => p.name)).toEqual(["wip"]);
  });
});

test("draftSkipMessage names the video and the flag", () => {
  expect(draftSkipMessage("wip")).toBe("skipping wip because it is a draft (pass --include-drafts to check it)");
});

describe("oneVideo", () => {
  const videos = [
    { name: "intro", draft: false },
    { name: "wip", draft: true },
  ];
  const options = { command: "export", folder: "course", includeDrafts: false };
  test("a series needs --video, and the error names the videos", () => {
    expect(() => oneVideo(videos, { ...options, series: true, video: undefined })).toThrow(
      "aula export needs one video: course/index.ts is a series; give --video <name>",
    );
  });
  test("--video picks the video by its id", () => {
    expect(oneVideo(videos, { ...options, series: true, video: "intro" })).toBe(videos[0]);
  });
  test("a name that the series does not have is an error", () => {
    expect(() => oneVideo(videos, { ...options, series: true, video: "nope" })).toThrow(
      "aula export: course/index.ts has no video nope",
    );
  });
  test("a draft needs --include-drafts", () => {
    expect(() => oneVideo(videos, { ...options, series: true, video: "wip" })).toThrow("wip is a draft");
    expect(oneVideo(videos, { ...options, series: true, video: "wip", includeDrafts: true })).toBe(videos[1]);
  });
  test("a video alone needs no --video", () => {
    expect(oneVideo([videos[0] ?? { name: "", draft: false }], { ...options, series: false, video: undefined })).toBe(
      videos[0],
    );
  });
});

test("measure gives the waits of render, with no scene", () => {
  // A move of 6 s on a say of 0.9 s: the narration waits for it.
  const definition = defineProject({
    id: "waits",
    music: false,
    title: "Waits",
    chapters: [
      defineChapter({
        id: "waits",
        heading: "Waits",
        metaphor: "a clock",
        camera: "off",
        rows: () => [
          paragraph(),
          say`A slow build.`,
          show`the square builds slowly``6s`((s) => {
            s.play(m.Create(m.Square()));
          }),
          say`Then it stays.`,
        ],
      }),
    ],
  });
  const text = readChapter(definition, 1).value;
  if (text === undefined) throw new Error("the chapter did not read");
  const project = localProject(
    [],
    definition,
    workspaceHost(() => []),
  );
  const waits: number[] = [];
  for (const [index, cues] of narrationScript(definition, [text]).entries()) {
    // Each word takes 0.3 s, at 1000 samples a second.
    const spoken = cues.map((cue) => ({
      samples: cue.words.length * 300,
      starts: Float64Array.from(cue.words, (_, i) => i * 0.3),
    }));
    const narration = chapterNarration(cues, spoken, 1000);
    const drawn = project.render(index, narration);
    const measured = project.measure(index, narration);
    if (drawn._tag === "Left" || measured._tag === "Left") throw new Error(`chapter ${String(index)} did not draw`);
    expect(measured.right).toEqual(drawn.right.waits);
    waits.push(measured.right.length);
  }
  // The chapter has a wait: the test compares something.
  expect(waits[1]).toBeGreaterThan(0);
});
