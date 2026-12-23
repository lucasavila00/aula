// `aula check`, `aula timeline` and `aula diff`: the findings of a repository, the errors of a command, and the
// snapshot. short-output.test.ts has the text of a timeline with no error.
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { assetCache } from "aula-voice/program";
import { expect, test } from "vitest";

import { aula, NO_PROGRAMS, type Ran, ROOT, temporary, writeFiles } from "./run.ts";
import { aulaJson, NO_THEME, videoModule, writtenRepository } from "./written.ts";

const FINDINGS = path.join(ROOT, "packages/aula-cli/test/fixtures/findings");

/** The exit code of a command and all its text. */
const said = ({ code, stdout, stderr }: Ran): string => `${stdout}${stderr}exit ${String(code)}\n`;

const ONE_CHAPTER = { head: "", fields: "", chapters: '() => import("./chapter.ts")' };

const CHAPTER = `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({
  id: "one",
  heading: say\`One\`,
  metaphor: "a square",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`Vello draws a square.\`,
    show\`a square fades in\`\`25%\`((s) => {
      s.warn("test-warning", "a warning of a move");
      s.play(m.FadeIn(m.Square()));
    }),
  ],
});
`;

test("check and timeline give each finding at its line", { tags: ["program"], timeout: 60_000 }, async () => {
  await using temp = await temporary();
  const run = async (...args: string[]): Promise<string> =>
    said(await aula(args, { cwd: FINDINGS, out: temp.at("out"), input: "", env: NO_PROGRAMS }));
  await expect(await run("check")).toMatchFileSnapshot("__snapshots__/check.txt");
  await expect(await run("check", "--json")).toMatchFileSnapshot("__snapshots__/check-json.txt");
  const timelines: string[] = [];
  for (const id of ["unloaded", "camera", "held-picture"]) timelines.push(await run("timeline", "--video", id));
  await expect(timelines.join("\n")).toMatchFileSnapshot("__snapshots__/timeline.txt");
});

test(
  "a file that does not load is an error at its import, and the other videos are checked",
  { tags: ["program"], timeout: 60_000 },
  async () => {
    const series = ["no-file", "not-a-module", "not-parsed", "static", "kit", "good"];
    await using loaded = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": `import { AulaSeries } from "@beff/aula";
${series.map((id, i) => `import v${String(i)} from "./${id}/index.ts";`).join("\n")}
export default AulaSeries({ id: "all", title: "All", videos: [${series.map((_, i) => `v${String(i)}`).join(", ")}] });
`,
      "no-file/index.ts": videoModule("no-file", ONE_CHAPTER),
      "no-file/chapter.ts": `import photo from "./gone.png";\n${CHAPTER.replace("m.Square()", "m.Image(photo)")}`,
      "not-a-module/index.ts": videoModule("not-a-module", ONE_CHAPTER),
      "not-a-module/chapter.ts": `import text from "./notes.txt";\nexport const used = text;\n${CHAPTER}`,
      "not-a-module/notes.txt": "notes",
      "not-parsed/index.ts": videoModule("not-parsed", ONE_CHAPTER),
      "not-parsed/chapter.ts": CHAPTER.replace("AulaChapter({", "AulaChapter(({"),
      "static/index.ts": videoModule("static", {
        head: 'import chapter from "./chapter.ts";',
        fields: "",
        chapters: "() => Promise.resolve({ default: chapter })",
      }),
      "static/chapter.ts": CHAPTER,
      "kit/index.ts": videoModule("kit", {
        head: 'import { card } from "a-kit";',
        fields: "theme: { picture: { card } },",
        chapters: "",
      }),
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "exports": "./card.js" }',
      "node_modules/a-kit/card.js": 'export const card = () => {\n  throw new Error("the card failed");\n};\n',
      "good/index.ts": videoModule("good", ONE_CHAPTER),
      "good/chapter.ts": CHAPTER,
    });
    expect(said(await loaded.run(["check"]))).toMatchInlineSnapshot(`
      "no-file/chapter.ts
        1:19 error[import-missing]: video no-file, chapter 1: no file "./gone.png" (looked for no-file/gone.png)
             fix: add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"
      no-file: 1 errors, 0 warnings, 0 open moves, 0 notes
      not-a-module/chapter.ts
        1:18 error[import-kind]: video not-a-module, chapter 1: "./notes.txt" is not a module or a file that aula loads
             fix: import a module (.ts, .mts, .cts, .js, .mjs, .cjs, .json) or a file with one of these extensions: mp4, webm, wav, mp3, png, jpg, jpeg, webp, gif, svg, ttf, otf
      not-a-module: 1 errors, 0 warnings, 0 open moves, 0 notes
      not-parsed/chapter.ts
        15:3 error[bundle-error]: video not-parsed, chapter 1: Expected ")" but found ";"
      not-parsed: 1 errors, 0 warnings, 0 open moves, 0 notes
      static/chapter.ts
        2:16 error[chapter-static-import]: video static: the chapter module static/chapter.ts loads with the entry of the site: an import statement in static/index.ts imports it
             fix: write chapters: [() => import("./chapter.ts")], and import the chapter nowhere else
        11:9 warning[test-warning]: a warning of a move
        8 note[unknown]: "Vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/
          fix: give the word its reading with pronounce or in the video lexicon
      static: 1 errors, 1 warnings, 0 open moves, 1 notes
      node_modules/a-kit/card.js
        2:9 error[thrown]: video kit, chapter 0: the card failed
      kit: 1 errors, 0 warnings, 0 open moves, 0 notes
      good/chapter.ts
        11:9 warning[test-warning]: a warning of a move
        8 note[unknown]: "Vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/
      good: 0 errors, 1 warnings, 0 open moves, 1 notes
      repository: 6 videos, 5 errors, 2 warnings, 0 open moves, 2 notes
      next: fix the first error of each file, then run aula check --video no-file
      exit 1
      "
    `);
    // One video, and one chapter: aula loads no other.
    expect(said(await loaded.run(["check", "--video", "good", "1"]))).toMatchInlineSnapshot(`
      "good/chapter.ts
        11:9 warning[test-warning]: a warning of a move
        8 note[unknown]: "Vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/
          fix: give the word its reading with pronounce or in the video lexicon
      good: 0 errors, 1 warnings, 0 open moves, 1 notes
      next: aula timeline --video good
      exit 0
      "
    `);
  },
);

test(
  "warningsAreErrors of aula.json makes each warning of a check an error, and no note",
  { tags: ["program"], timeout: 60_000 },
  async () => {
    await using strict = await writtenRepository({
      "aula.json": aulaJson({ warningsAreErrors: true }),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", ONE_CHAPTER),
      "chapter.ts": CHAPTER,
    });
    expect(said(await strict.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        11:9 error[test-warning]: a warning of a move
        8 note[unknown]: "Vello": no dictionary has it, and eSpeak NG says /vˈɛlQ/
          fix: give the word its reading with pronounce or in the video lexicon
      one: 1 errors, 0 warnings, 0 open moves, 1 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect((await strict.run(["timeline"])).code).toBe(0);
  },
);

test(
  "a wrong repository or a wrong argument stops the command with its fix",
  { tags: ["program"], timeout: 60_000 },
  async () => {
    await using wrong = await writtenRepository({
      "none/readme.txt": "",
      "no-entry/aula.json": aulaJson({}),
      "no-theme/aula.json": aulaJson({ theme: "missing-kit/theme" }),
      "no-theme/index.ts": videoModule("one", { head: "", fields: "", chapters: "" }),
      "language/aula.json": aulaJson({ language: "fr" }),
      "extra/aula.json": aulaJson({ extra: 1 }),
      "cloud/aula.json": aulaJson({ cloud: "videos.example.com" }),
      "not-entry/aula.json": aulaJson({}),
      "not-entry/theme.ts": NO_THEME,
      "not-entry/index.ts": 'export default { title: "Not a video" };\n',
    });
    const lines = async (...args: string[]): Promise<string> =>
      `$ aula ${args.join(" ")}\n${said(await wrong.run(args))}`;
    const inFindings = ["--repository", path.relative(wrong.cwd, FINDINGS)];
    const texts: string[] = [];
    for (const folder of ["none", "no-entry", "no-theme", "language", "extra", "cloud", "not-entry"])
      texts.push(await lines("check", "--repository", folder));
    for (const args of [
      ["check", "1"],
      ["check", "--video", "nobody"],
      ["check", "--video", "wip"],
      ["export", "out/a.mov", "--video", "notes"],
      ["export", "out/a.mp4", "--video", "notes", "--voice", "nobody"],
      ["export", "out/a.mp4", "--video", "notes", "--voice", "cloud-aura2/pandora"],
      ["tokens"],
      ["tokens", "--language", "fr"],
      ["tokens", "--language", "en", "--video", "notes"],
    ])
      texts.push((await lines(...args, ...inFindings)).replaceAll(path.relative(wrong.cwd, FINDINGS), "<findings>"));
    // An open move stops an export before the narration.
    const fixtures = path.relative(wrong.cwd, path.join(ROOT, "fixtures"));
    texts.push(
      (await lines("export", "out/a.mp4", "--video", "first-video-draft", "--repository", fixtures)).replaceAll(
        fixtures,
        "<fixtures>",
      ),
    );
    await expect(texts.join("\n").replaceAll(wrong.cwd, "<repository>")).toMatchFileSnapshot(
      "__snapshots__/wrong-commands.txt",
    );
  },
);

test(
  "check --snapshot and diff show the chapters that a change touches",
  { tags: ["program"], timeout: 60_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("repository");
    await fs.cp(path.join(ROOT, "fixtures/image-scene"), cwd, { recursive: true });
    await fs.cp(path.join(ROOT, "examples/example-kit"), path.join(cwd, "node_modules/example-kit"), {
      recursive: true,
      filter: (file) => !file.endsWith("/node_modules"),
    });
    await writeFiles(cwd, { "aula.json": aulaJson({}), "theme.ts": NO_THEME });
    const run = (args: readonly string[]): Promise<Ran> =>
      aula(args, { cwd, out: temp.at("out"), input: "", env: NO_PROGRAMS });
    const snapshot = async (name: string): Promise<string> => {
      const file = temp.at(`${name}.json`);
      expect(await run(["check", "--snapshot", file])).toMatchObject({ code: 0, stderr: "" });
      return file;
    };
    const edit = async (file: string, from: string, to: string): Promise<void> => {
      const text = await fs.readFile(path.join(cwd, file), "utf8");
      expect(text).toContain(from);
      await fs.writeFile(path.join(cwd, file), text.replace(from, to));
    };
    const zooms = "a-picture-that-zooms.ts";

    const first = await snapshot("first");
    // A new line changes no byte of the snapshot.
    await edit(zooms, "", "\n");
    expect(await fs.readFile(await snapshot("line"), "utf8")).toBe(await fs.readFile(first, "utf8"));

    /** What `diff` gives for the video between `first` and now: its head, and what changed in each chapter. */
    const changes = async (name: string): Promise<unknown> => {
      const { code, stdout } = await run(["diff", first, await snapshot(name)]);
      expect(code).toBe(0);
      const { videos }: { videos: { head: unknown; chapters: Record<string, unknown>[] }[] } = JSON.parse(stdout);
      return videos.map(({ head, chapters }) => ({
        head,
        chapters: chapters.map((c) => [c["state"], c["narration"], c["picture"]]),
      }));
    };
    await edit(zooms, "Two copies of one logo appear.", "Two copies of one logo fade in.");
    await fs.copyFile(path.join(ROOT, "fixtures/embed-clip/samples/tone.png"), path.join(cwd, "pictures/photo.png"));
    expect(await changes("say-and-picture")).toMatchInlineSnapshot(`
      [
        {
          "chapters": [
            [
              "changed",
              false,
              true,
            ],
            [
              "changed",
              true,
              false,
            ],
          ],
          "head": "same",
        },
      ]
    `);
    await edit("node_modules/example-kit/palette.ts", 'export const BG = "#11151B";', 'export const BG = "#20242A";');
    expect(await changes("colour")).toMatchInlineSnapshot(`
      [
        {
          "chapters": [
            [
              "changed",
              false,
              true,
            ],
            [
              "changed",
              true,
              true,
            ],
          ],
          "head": "changed",
        },
      ]
    `);
    expect(JSON.parse((await run(["diff", first])).stdout)).toMatchObject({
      videos: [{ id: "image-scene", state: "new" }],
    });

    await edit("pictures-in-a-scene.ts", '"./pictures/photo.png"', '"./pictures/gone.png"');
    const failed = await run(["check", "--snapshot", temp.at("failed.json")]);
    expect(failed.code).toBe(1);
    await expect(fs.stat(temp.at("failed.json"))).rejects.toThrow("ENOENT");
    expect((await run(["diff", path.join(cwd, zooms)])).stderr).toContain("error[wrong-argument]");
  },
);

test("the times of the cues stay in the asset cache", { tags: ["program"], timeout: 60_000 }, async () => {
  await using one = await writtenRepository({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("one", ONE_CHAPTER),
    "chapter.ts": CHAPTER,
  });
  // The voice comes from the cache of this machine, and the cues are new.
  const cache = one.at("cache");
  await fs.mkdir(cache);
  const kept = assetCache(process.env, os.homedir());
  for (const name of await fs.readdir(kept))
    if (name !== "cues") await fs.symlink(path.join(kept, name), path.join(cache, name));
  const timeline = (): Promise<Ran> =>
    aula(["timeline"], { cwd: one.cwd, out: one.out, input: "", env: { AULA_CACHE: cache, ...NO_PROGRAMS } });
  const entries = async (): Promise<string[]> => (await fs.readdir(path.join(cache, "cues"))).toSorted();

  const first = await timeline();
  expect(first.code).toBe(0);
  const before = await entries();
  expect(await timeline()).toEqual(first);
  expect(await entries()).toEqual(before);

  await one.write({ "chapter.ts": CHAPTER.replace("draws a square", "draws a blue square") });
  expect((await timeline()).stdout).not.toBe(first.stdout);
  const after = await entries();
  expect(after).toHaveLength(before.length + 1);

  // An entry that is not whole is an error with its path: its times are not used.
  const [changed = ""] = after.filter((name) => !before.includes(name));
  await fs.writeFile(path.join(cache, "cues", changed), '{"_tag": "Ri');
  expect(await timeline()).toMatchObject({ code: 1, stderr: expect.stringContaining(changed) });
});

/** The theme of the method with the settings `rules`. */
const methodTheme = (rules: string): string => `import { m } from "@beff/aula";
import { method } from "@beff/aula-method";
export default m.mergeTheme(method, { rules: ${rules} });
`;

/** The module of a video with no chapters. */
const noChapters = (id: string, head: string): string => videoModule(id, { head, fields: "", chapters: "" });

test(
  "the rules of the theme read the files, the modules and the imports of the repository",
  { tags: ["program"], timeout: 60_000 },
  async () => {
    await using files = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": methodTheme("{}"),
      "index.ts": `import { AulaSeries } from "@beff/aula";
import one from "./one/index.ts";
import two from "./second/index.ts";
export default AulaSeries({ id: "all", title: "All", videos: [one, two] });
`,
      "one/index.ts": noChapters("one", 'import { a } from "../helpers.ts";\nexport const b = a;'),
      "second/index.ts": noChapters("two", 'import { c } from "../shared/words.ts";\nexport const d = c;'),
      "shared/words.ts": 'import { b } from "../one/index.ts";\nexport const c = b;\n',
      "helpers.ts": "export const a = 1;\n",
      // No module imports these.
      "README.md": "",
      ".hidden/Not Read.txt": "",
      "one/Chart Final (2).svg": "",
      "one/OldDrafts/maçã-verde.test.ts": "",
      // Another repository.
      "Other/aula.json": aulaJson({}),
      "Other/Bad Name.ts": "",
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "one/Chart Final (2).svg
        1:1 warning[file-names]: the file name Chart Final (2).svg is not kebab-case (the pattern **)
            fix: rename it to chart-final-2.svg
      one/OldDrafts
        1:1 warning[file-names]: the folder name OldDrafts is not kebab-case (the pattern **/)
            fix: rename it to old-drafts
      second/index.ts
        4:16 warning[repository-layout]: video two: the video module second/index.ts is not two/index.ts
             fix: move the video module to two/index.ts
      one/index.ts
        1:19 warning[repository-layout]: the module helpers.ts is not in a video folder or shared/
             fix: move it into shared/ or the folder of a video, or make it the entry or the theme
        1:19 warning[repository-import]: video one: the module one/index.ts imports helpers.ts, outside one/ and shared/
             fix: import only files of one/, shared/ and packages
      shared/words.ts
        1:19 warning[repository-import]: the shared module shared/words.ts imports one/index.ts, which is not in shared/ or a package
             fix: import only files of shared/ and packages from shared/
      repository: 2 videos, 0 errors, 6 warnings, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
    // One chapter is not the repository.
    expect((await files.run(["check", "--video", "one", "0"])).stdout).not.toContain("file-names");

    await files.write({
      "theme.ts": methodTheme(`{
        "file-names": ["error", { names: { "one/**": "snake_case", "one/**/*.ts": "any", "**/": "PascalCase", "one/": "any" } }],
        "repository-layout": "off",
        "repository-import": "off",
      }`),
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "one/Chart Final (2).svg
        1:1 error[file-names]: the file name Chart Final (2).svg is not snake_case (the pattern one/**)
            fix: rename it to chart_final_2.svg
      second
        1:1 error[file-names]: the folder name second is not PascalCase (the pattern **/)
            fix: rename it to Second
      shared
        1:1 error[file-names]: the folder name shared is not PascalCase (the pattern **/)
            fix: rename it to Shared
      repository: 2 videos, 3 errors, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);

    await files.write({
      "theme.ts": methodTheme(`{
        "file-names": ["warn", { names: { "**": "kebab" } }],
        "repository-layout": "off",
        "repository-import": "off",
      }`),
    });
    expect(said(await files.run(["check"]))).toMatchInlineSnapshot(`
      "warning[file-names]: the pattern ** has the style "kebab", which is not a style
      fix: give the pattern one of these: kebab-case, camelCase, PascalCase, snake_case, any
      repository: 2 videos, 0 errors, 1 warnings, 0 open moves, 0 notes
      next: aula timeline --video one
      exit 0
      "
    `);
  },
);
