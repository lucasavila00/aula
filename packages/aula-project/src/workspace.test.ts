import { describe, expect, test } from "vitest";

import { defineChapter, defineProject, m, paragraph, readChapter, say, show } from "@beff/aula-core";
import { chapterNarration, narrationScript } from "@beff/aula-core/text";
import { PROVIDED_IMPORTS, type WorkspaceBundle } from "@beff/aula-bundle";

import {
  draftSkipMessage,
  listedProjects,
  loadBuiltProjects,
  loadProjects,
  localProject,
  type LocalProject,
  workspaceHost,
  type WorkspaceFiles,
} from "./workspace.ts";

/** A workspace in memory: an `index.ts` in each folder of `projects`. */
const workspace = (projects: string[]): WorkspaceFiles => {
  const files = new Set(projects.map((folder) => `${folder}/index.ts`));
  return {
    name: () => Promise.resolve("course"),
    read: (path) => Promise.resolve(files.has(path) ? "" : null),
    list: (folder) => {
      const prefix = folder === "" ? "" : `${folder}/`;
      const names = projects.filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length).split("/")[0] ?? "");
      return Promise.resolve([...new Set(names)]);
    },
  };
};

/** A step that the test must not reach. */
const unreached = (): never => {
  throw new Error("the load went past the list of the projects");
};

/** A bundler's build that never answers. */
const unanswered = (): Promise<never> => new Promise(() => undefined);

describe("loadProjects", () => {
  test("two projects with one name, after the order prefix, are a diagnostic that names both folders", async () => {
    const files = workspace(["01-rows", "02-basics/03-rows"]);
    const loaded = await loadProjects(
      files,
      workspaceHost(() => []),
      { load: unreached },
      { build: unreached },
      {},
    );
    expect(loaded).toMatchObject({
      _tag: "Left",
      left: [{ severity: "error", message: "two projects have the name rows: 01-rows and 02-basics/03-rows" }],
    });
  });

  test("it tells when the engine is loaded, while the bundle is still in progress", async () => {
    const loaded = Promise.withResolvers<void>();
    // A bundler that never answers: the load stays at the bundle, after the engine's load.
    void loadProjects(
      workspace(["01-rows"]),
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
      projects: [{ name: "intro", module: "01-intro/index.ts", section: "Basics" }],
      code: `import { defineProject } from ${JSON.stringify(PROVIDED_IMPORTS["@beff/aula"])};\nexport default [defineProject({ music: false, title: "Intro", chapters: [] })];\n`,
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
            exports: { default: [defineProject({ music: false, title: "Intro", chapters: [] })] },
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
    expect(loaded.right.map((p) => ({ name: p.name, section: p.section, title: p.title }))).toEqual([
      { name: "intro", section: "Basics", title: "Intro" },
    ]);
    expect(loaded.right[0]?.draft).toBe(false);
  });

  test("draft: true on defineProject is kept on the loaded project", async () => {
    const bundle: WorkspaceBundle = {
      name: "course",
      projects: [{ name: "wip", module: "03-wip/index.ts" }],
      code: `import { defineProject } from ${JSON.stringify(PROVIDED_IMPORTS["@beff/aula"])};\nexport default [defineProject({ music: false, title: "WIP", draft: true, chapters: [] })];\n`,
      map: '{"version":3,"sources":[],"mappings":""}',
    };
    const loaded = await loadBuiltProjects(
      bundle,
      workspaceHost(() => []),
      {
        load: () =>
          Promise.resolve({
            url: "blob:test",
            exports: { default: [defineProject({ music: false, title: "WIP", draft: true, chapters: [] })] },
          }),
      },
      PROVIDED_IMPORTS,
    );
    expect(loaded._tag).toBe("Right");
    if (loaded._tag !== "Right") return;
    expect(loaded.right[0]?.draft).toBe(true);
  });
});

/** A local project stub for `listedProjects` tests. */
const listed = (name: string, folder: string, draft: boolean): LocalProject => ({
  name,
  folder,
  music: false,
  recommendedNarrator: "aula-voice",
  title: name,
  draft,
  chapters: 1,
  titles: [name],
  script: () => ({ _tag: "Right", right: { script: [] } }),
  render: () => ({ _tag: "Left", left: [] }),
  measure: () => ({ _tag: "Left", left: [] }),
});

describe("listedProjects", () => {
  test("omits draft projects, including a singleton draft at the root", () => {
    expect(
      listedProjects([listed("done", "01-done", false), listed("wip", "03-wip", true)]).map((p) => p.name),
    ).toEqual(["done"]);
    expect(listedProjects([listed("wip", "", true)]).map((p) => p.name)).toEqual([]);
  });

  test("includeDrafts keeps every project", () => {
    const projects = [listed("done", "01-done", false), listed("wip", "03-wip", true)];
    expect(listedProjects(projects, { includeDrafts: true }).map((p) => p.name)).toEqual(["done", "wip"]);
    expect(listedProjects([listed("wip", "", true)], { includeDrafts: true }).map((p) => p.name)).toEqual(["wip"]);
  });
});

test("draftSkipMessage names the folder and the flag", () => {
  expect(draftSkipMessage("03-wip")).toBe("skipping 03-wip because it is a draft (pass --include-drafts to check it)");
});

test("measure gives the waits of render, with no scene", () => {
  // A move of 6 s on a say of 0.9 s: the narration waits for it.
  const definition = defineProject({
    music: false,
    title: "Waits",
    chapters: [
      defineChapter({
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
    "waits",
    "",
    undefined,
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
