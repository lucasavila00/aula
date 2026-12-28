// `aula check` and `aula timeline`: the findings of a project. short-output.test.ts has the text of a timeline
// with no error. snapshot.test.ts has the errors of a command, the snapshot of a build.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { buildCloud, startCloud } from "./cloud.ts";
import { aula, cachesWith, NO_PROGRAMS, ROOT, said, temporary } from "./run.ts";
import { aulaJson, CHAPTER, NO_THEME, ONE_CHAPTER, thumbnailWith, videoModule, writtenProject } from "./written.ts";

const newCache = await cachesWith("en");

const FINDINGS = path.join(ROOT, "packages/aula-cli/test/fixtures/findings");

test("check and timeline give each finding at its line", { tags: ["program"], timeout: 30_000 }, async () => {
  await using temp = await temporary();
  const run = async (...args: string[]): Promise<string> =>
    said(await aula(args, { cwd: FINDINGS, out: temp.at("out"), input: "", env: NO_PROGRAMS }));
  await expect(await run("check")).toMatchFileSnapshot("__snapshots__/check.txt");
  await expect(await run("check", "--json")).toMatchFileSnapshot("__snapshots__/check-json.txt");
  const timelines: string[] = [];
  for (const id of ["unloaded", "ambient-motion", "held-picture"]) timelines.push(await run("timeline", "--video", id));
  await expect(timelines.join("\n")).toMatchFileSnapshot("__snapshots__/timeline.txt");
});

test("check gives a new linkId for one that is missing or wrong", { tags: ["program"], timeout: 10_000 }, async () => {
  const linkIds = {
    missing: "",
    wrong: 'linkId: "my-first-video",',
    first: 'linkId: "3q2-7wAAECk0NTY3ODkxMg",',
    copy: 'linkId: "3q2-7wAAECk0NTY3ODkxMg",',
  };
  const ids = Object.keys(linkIds);
  await using written = await writtenProject({
    "aula.json": aulaJson({ cloud: "https://videos.example.com" }),
    "theme.ts": NO_THEME,
    "index.ts": `import { AulaPlaylist } from "@beff/aula";
${ids.map((id) => `import ${id} from "./${id}/index.ts";`).join("\n")}
export default AulaPlaylist({ id: "all", title: "All", videos: [${ids.join(", ")}] });
`,
    ...Object.fromEntries(
      Object.entries(linkIds).map(([id, fields]) => [
        `${id}/index.ts`,
        videoModule(id, { head: "", fields, chapters: "" }),
      ]),
    ),
  });
  const given: string[] = [];
  const check = async (): Promise<string> =>
    said(await written.run(["check"])).replace(/(?<=fix: .*linkId: ")[\w-]{22}(?=",)/g, (linkId) => {
      given.push(linkId);
      return "<new>";
    });
  expect(await check()).toMatchInlineSnapshot(`
    "missing/index.ts
      3:16 error[link-id-missing]: the video missing has no linkId: with cloud in aula.json, each video needs one for its link
           fix: add this line to the AulaVideo: linkId: "<new>",
    missing: 1 error, 0 warnings, 0 open moves, 0 notes
    wrong/index.ts
      3:16 error[link-id-invalid]: the linkId "my-first-video" of the video wrong has a wrong form: aula makes each linkId, 22 random characters
           fix: write this line in the AulaVideo: linkId: "<new>",
    wrong: 1 error, 0 warnings, 0 open moves, 0 notes
    copy/index.ts
      3:16 error[link-id-duplicate]: the videos first and copy have the same linkId: a link opens one video
           fix: in the video that is the copy, write this line: linkId: "<new>",
    copy: 1 error, 0 warnings, 0 open moves, 0 notes
    project: 4 videos, 3 errors, 0 warnings, 0 open moves, 0 notes
    next: fix the first error of each file, then run aula check --video missing
    exit 1
    "
  `);
  expect(new Set(given).size).toBe(3);

  // The new ones pass. With no `cloud`, a video needs none.
  const [missing = "", wrong = "", copy = ""] = given;
  const linkId = async (id: string, text: string): Promise<void> =>
    written.write({ [`${id}/index.ts`]: videoModule(id, { head: "", fields: text, chapters: "" }) });
  await linkId("missing", `linkId: "${missing}",`);
  await linkId("wrong", `linkId: "${wrong}",`);
  await linkId("copy", `linkId: "${copy}",`);
  expect(await written.run(["check"])).toMatchObject({ code: 0 });
  await linkId("missing", "");
  await written.write({ "aula.json": aulaJson({}) });
  expect(await written.run(["check"])).toMatchObject({ code: 0 });
});

test(
  "a file that does not load is an error at its import, and the other videos are checked",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const ids = ["no-file", "not-a-module", "not-parsed", "static", "drawn", "linked", "kit", "pair", "good"];
    await using loaded = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": `import { AulaPlaylist } from "@beff/aula";
${ids.map((id, i) => `import v${String(i)} from "./${id}/index.ts";`).join("\n")}
export default AulaPlaylist({ id: "all", title: "All", videos: [${ids.map((_, i) => `v${String(i)}`).join(", ")}] });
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
      // A thumbnail cannot import a chapter, and it can import the module of its video.
      "drawn/index.ts": videoModule("drawn", ONE_CHAPTER),
      "drawn/chapter.ts": `export const RADIUS = 2;\n${CHAPTER}`,
      "drawn/thumbnail.ts": thumbnailWith('import { RADIUS } from "./chapter.ts";\nexport const size = RADIUS;'),
      "linked/index.ts": videoModule("linked", ONE_CHAPTER),
      "linked/chapter.ts": CHAPTER,
      "linked/thumbnail.ts": thumbnailWith(
        'import video from "./index.ts";\nexport const id = (): string => video.id;',
      ),
      "kit/index.ts": videoModule("kit", {
        head: 'import { card } from "a-kit";',
        fields: "theme: { picture: { card } },",
        chapters: "",
      }),
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "exports": "./card.js" }',
      "node_modules/a-kit/card.js": 'export const card = () => {\n  throw new Error("the card failed");\n};\n',
      // A chapter can import another one. The module of a video can import only a type of a chapter: that loads nothing.
      "pair/index.ts": videoModule("pair", {
        head: 'import { Size } from "./chapter.ts";\nexport const size: Size = 1;',
        fields: "",
        chapters: '() => import("./chapter.ts"), () => import("./next.ts")',
      }),
      "pair/chapter.ts": `export type Size = number;\n${CHAPTER}`,
      "pair/next.ts": `import first from "./chapter.ts";\nexport const id = first.id;\n${CHAPTER.replace('"one"', '"two"')}`,
      "good/index.ts": videoModule("good", ONE_CHAPTER),
      "good/chapter.ts": CHAPTER,
    });
    expect(said(await loaded.run(["check"]))).toMatchInlineSnapshot(`
      "no-file/chapter.ts
        1:19 error[import-missing]: no file "./gone.png" (looked for no-file/gone.png)
             fix: add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"
      no-file: 1 error, 0 warnings, 0 open moves, 0 notes
      not-a-module/chapter.ts
        1:18 error[import-kind]: "./notes.txt" is a .txt file: aula does not load this type
             fix: aula loads modules (.ts, .mts, .js, .mjs), data (.json) and files with one of these extensions: mp4, webm, wav, mp3, png, jpg, jpeg, webp, gif, svg, ttf, otf
      not-a-module: 1 error, 0 warnings, 0 open moves, 0 notes
      not-parsed/chapter.ts
        15:3 error[module-error]: Expected \`,\` or \`)\` but found \`;\`
      not-parsed: 1 error, 0 warnings, 0 open moves, 0 notes
      static/chapter.ts
        2:16 error[chapter-static-import]: video static: the chapter module static/chapter.ts loads with the entry of the site: an import statement in static/index.ts imports it
             fix: write chapters: [() => import("./chapter.ts")], and import the chapter nowhere else
        11:9 warning[test-warning]: a warning of a move
      static: 1 error, 1 warning, 0 open moves, 0 notes
      drawn/chapter.ts
        3:16 error[chapter-static-import]: video drawn: the chapter module drawn/chapter.ts loads with the entry of the site: an import statement in drawn/thumbnail.ts imports it
        12:9 warning[test-warning]: a warning of a move
      drawn: 1 error, 1 warning, 0 open moves, 0 notes
      linked/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      linked: 0 errors, 1 warning, 0 open moves, 0 notes
      node_modules/a-kit/card.js
        2:9 error[thrown]: the card failed
      kit: 1 error, 0 warnings, 0 open moves, 0 notes
      pair/chapter.ts
        12:9 warning[test-warning]: a warning of a move
      pair/next.ts
        13:9 warning[test-warning]: a warning of a move
      pair: 0 errors, 2 warnings, 0 open moves, 0 notes
      good/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      good: 0 errors, 1 warning, 0 open moves, 0 notes
      project: 9 videos, 6 errors, 6 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video no-file
      exit 1
      "
    `);
    // One video, and one chapter: aula loads no other.
    expect(said(await loaded.run(["check", "--video", "good", "1"]))).toMatchInlineSnapshot(`
      "good/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      good: 0 errors, 1 warning, 0 open moves, 0 notes
      project: 1 video, 0 errors, 1 warning, 0 open moves, 0 notes
      next: aula timeline --video good
      exit 0
      "
    `);
  },
);

test(
  "the clock and random numbers are an error at the line of the call",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using written = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", {
        head: "",
        fields: "",
        chapters: '() => import("./clock.ts"), () => import("./random.ts")',
      }),
      "clock.ts": `${CHAPTER}export const year = new Date().getFullYear();\n`,
      "random.ts": CHAPTER.replace("m.Square()", "m.Square({ sideLength: Math.random() })"),
    });
    expect(said(await written.run(["check"]))).toMatchInlineSnapshot(`
      "clock.ts
        16:21 error[thrown]: a video has no clock: each build must give the same video. Write the date: new Date("2026-01-31")
      random.ts
        12:51 error[thrown]: a video has no random numbers: each build must give the same video. Write the numbers, or use m.randomColor(), m.RandomColorGenerator(7) or group.shuffle()
      one: 2 errors, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 2 errors, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
  },
);

test(
  "a type error of an imported file stops check and build at its line",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using typed = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      // aula does not read it.
      "tsconfig.json": '{ "compilerOptions": { "strict": false, "noCheck": true } }',
      "index.ts": videoModule("one", {
        head: 'import { size } from "a-kit";\nimport { side } from "./local-kit/side.ts";\nexport const used = [size, side];',
        fields: "",
        chapters: ["no-metaphor", "option", "name", "no-file"].map((file) => `() => import("./${file}.ts")`).join(", "),
      }),
      "no-metaphor.ts": CHAPTER.replace('  metaphor: "a square",\n', ""),
      "option.ts": CHAPTER.replace("m.Square()", "m.Square({ sideLenght: 2 })"),
      "name.ts": CHAPTER.replace("m.Square()", "m.Sqare()"),
      // Its import has no file, so aula does not check its types.
      "no-file.ts": `import { gone } from "./gone.ts";\nexport const text: string = 1;\nexport const used = gone;\n${CHAPTER}`,
      // No video imports it.
      "not-imported.ts": "export const text: string = 1;\n",
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "exports": "./size.ts" }',
      "node_modules/a-kit/size.ts": 'export const size: number = "a package";\n',
      "local-kit/side.ts": 'export const side: number = "a kit";\n',
    });
    expect(said(await typed.run(["check"]))).toMatchInlineSnapshot(`
      "local-kit/side.ts
        1:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      name.ts
        12:25 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      no-metaphor.ts
        2:28 error[TS2741]: Property 'metaphor' is missing in type '{ id: string; heading: SayTimelineItem; ambientMotion: "off"; timeline: () => TimelineItem[]; }' but required in type 'AulaChapterFields'.
      option.ts
        12:34 error[TS2561]: Object literal may only specify known properties, but 'sideLenght' does not exist in type 'Omit<RectangleOptions, "height" | "width"> & { sideLength?: number | null | undefined; }'. Did you mean to write 'sideLength'?
      exit 1
      "
    `);
    await typed.write({ "local-kit/side.ts": "export const side: number = 1;\n" });
    const checked = said(await typed.run(["check"]));
    expect(checked).toMatchInlineSnapshot(`
      "name.ts
        12:25 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      no-metaphor.ts
        2:28 error[TS2741]: Property 'metaphor' is missing in type '{ id: string; heading: SayTimelineItem; ambientMotion: "off"; timeline: () => TimelineItem[]; }' but required in type 'AulaChapterFields'.
      option.ts
        12:34 error[TS2561]: Object literal may only specify known properties, but 'sideLenght' does not exist in type 'Omit<RectangleOptions, "height" | "width"> & { sideLength?: number | null | undefined; }'. Did you mean to write 'sideLength'?
      exit 1
      "
    `);
    expect(said(await typed.run(["build", typed.out]))).toBe(checked);
    expect(said(await typed.run(["check", "4"]))).toMatchInlineSnapshot(`
      "no-file.ts
        1:22 error[import-missing]: no file "./gone.ts" (looked for gone.ts)
             fix: add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"
      one: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    await using cloud = await startCloud();
    const { json, stderr } = await buildCloud(cloud, typed);
    // The output has the errors also when `build.json` has them.
    expect(checked).toContain(stderr);
    expect(stderr).toContain("error[TS2551]: Property 'Sqare' does not exist");
    expect({ result: json?.result, error: json?.result === "failed" ? json.errors[0] : null }).toMatchInlineSnapshot(`
      {
        "error": {
          "file": "name.ts",
          "line": 12,
          "message": "Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?",
          "rule": "TS2551",
        },
        "result": "failed",
      }
    `);

    // An import that aula refuses has the same error in each command.
    await typed.write({
      "name.ts": CHAPTER,
      "no-metaphor.ts": CHAPTER,
      "option.ts": CHAPTER,
      "local-kit/side.ts": "export const load = (name: string) => import(`./${name}.ts`);\nexport const side = 1;\n",
    });
    const refused = said(await typed.run(["check"]));
    expect(refused).toMatchInlineSnapshot(`
      "local-kit/side.ts
        1:46 error[import-not-literal]: the code computes the path of this import: aula must know all the files before the code runs
             fix: write one \`import()\` for each file, each with its path as a text, like \`import("./one.ts")\`
      exit 1
      "
    `);
    expect(said(await typed.run(["build", typed.out]))).toBe(refused);
  },
);

test(
  "a type error of a chapter stops only a command that loads the chapter",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using typed = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", {
        ...ONE_CHAPTER,
        chapters: ["chapter", "wrong", "half"].map((file) => `() => import("./${file}.ts")`).join(", "),
      }),
      "chapter.ts": CHAPTER,
      "wrong.ts": `${CHAPTER.replace('id: "one"', 'id: "two"')}export const text: string = 1;\n`,
      // It has no chapter yet: TypeScript has the error at its import.
      "half.ts": "export const words = 3;\n",
    });
    const first = await typed.run(["check", "1"]);
    expect({ code: first.code, stderr: first.stderr }).toEqual({ code: 0, stderr: "" });
    expect(said(await typed.run(["check", "2"]))).toMatchInlineSnapshot(`
      "wrong.ts
        16:14 error[TS2322]: Type 'number' is not assignable to type 'string'.
      exit 1
      "
    `);
    expect(said(await typed.run(["check"]))).toMatchInlineSnapshot(`
      "index.ts
        9:78 error[TS2322]: Type 'Promise<typeof import("half")>' is not assignable to type 'Promise<{ readonly default: AulaChapter; }>'.
               Property 'default' is missing in type 'typeof import("half")' but required in type '{ readonly default: AulaChapter; }'.
      wrong.ts
        16:14 error[TS2322]: Type 'number' is not assignable to type 'string'.
      exit 1
      "
    `);

    // A list that the author makes first: its error is at the field `chapters`, and only when the wrong chapter loads.
    await typed.write({
      "index.ts": videoModule("one", {
        head: 'const list = [() => import("./chapter.ts"), () => import("./half.ts")];',
        fields: "",
        chapters: "...list",
      }),
    });
    expect((await typed.run(["check", "1"])).code).toBe(0);
    expect(said(await typed.run(["check"]))).toMatchInlineSnapshot(`
      "index.ts
        9:3 error[TS2322]: Type '((() => Promise<typeof import("chapter")>) | (() => Promise<typeof import("half")>))[]' is not assignable to type 'readonly Lazy<AulaChapter>[]'.
              Type '(() => Promise<typeof import("chapter")>) | (() => Promise<typeof import("half")>)' is not assignable to type 'Lazy<AulaChapter>'.
                Type '() => Promise<typeof import("./half.ts")>' is not assignable to type 'Lazy<AulaChapter>'.
                  Type 'Promise<typeof import("half")>' is not assignable to type 'Promise<{ readonly default: AulaChapter; }>'.
                    Property 'default' is missing in type 'typeof import("half")' but required in type '{ readonly default: AulaChapter; }'.
      exit 1
      "
    `);
  },
);

test(
  "a type error of the entry is before the error of its code, and before a command of the title card",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using typed = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", { ...ONE_CHAPTER, head: 'import { m } from "@beff/aula";\nm.Sqare();' }),
      "chapter.ts": CHAPTER,
    });
    expect(said(await typed.run(["check"]))).toMatchInlineSnapshot(`
      "index.ts
        2:3 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      exit 1
      "
    `);
    // It throws nothing, and the title card loads no chapter.
    await typed.write({
      "index.ts": videoModule("one", { ...ONE_CHAPTER, head: 'export const side: number = "wrong";' }),
    });
    const wrong = await typed.run(["check", "0"]);
    expect(said(wrong)).toMatchInlineSnapshot(`
      "index.ts
        1:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      exit 1
      "
    `);
    for (const args of [
      ["timeline", "0"],
      ["preview", typed.out, "0"],
    ])
      expect(await typed.run(args)).toEqual({ ...wrong, files: new Map() });
    expect(said(await typed.run(["check", "0", "--json"]))).toMatchInlineSnapshot(`
      "{
        "name": "project",
        "errors": 1,
        "warnings": 0,
        "openMoves": 0,
        "findings": [
          {
            "severity": "error",
            "code": "TS2322",
            "message": "Type 'string' is not assignable to type 'number'.",
            "location": {
              "file": "index.ts",
              "line": 1,
              "col": 14
            },
            "stack": [],
            "related": []
          }
        ],
        "notes": []
      }
      exit 1
      "
    `);
  },
);

test(
  "check of one chapter shows the text of the entry, and no type error of another video",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const wrong = 'export const side: number = "wrong";\n';
    const entry = `import { AulaPlaylist } from "@beff/aula";
import one from "./one/index.ts";
import two from "./two/index.ts";
console.log("the entry");
console.error("a warning");
export default AulaPlaylist({ id: "all", title: "All", videos: [one, two] });
`;
    await using typed = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": entry,
      "one/index.ts": videoModule("one", { ...ONE_CHAPTER, head: "" }),
      "one/chapter.ts": CHAPTER,
      "two/index.ts": videoModule("two", { ...ONE_CHAPTER, head: wrong }),
      "two/chapter.ts": CHAPTER,
    });
    const { code, stdout, stderr } = await typed.run(["check", "--video", "one", "1"]);
    expect({ code, stderr }).toEqual({ code: 0, stderr: "a warning\n" });
    expect(stdout).toMatch(/^the entry\n[^]*one: 0 errors/);
    // A type error of the command: only that shows. So it is with an entry that throws after its text.
    await typed.write({ "one/index.ts": videoModule("one", { ...ONE_CHAPTER, head: wrong }) });
    const first = said(await typed.run(["check", "--video", "one", "1"]));
    expect(first).toMatchInlineSnapshot(`
      "one/index.ts
        1:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      exit 1
      "
    `);
    await typed.write({ "index.ts": `${entry}throw new Error("the end");\n` });
    expect(said(await typed.run(["check", "--video", "one", "1"]))).toMatchInlineSnapshot(`
      "one/index.ts
        1:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      two/index.ts
        1:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      exit 1
      "
    `);
  },
);

test(
  "a chapter with a type error prints nothing, also when it never ends, and the command saves nothing",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using typed = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", ONE_CHAPTER),
      "chapter.ts": `console.log("the chapter runs");\nwhile (true) {}\n${CHAPTER}export const text: string = 1;\n`,
    });
    const AULA_CACHE = await newCache(typed.at("cache"));
    const TMPDIR = typed.at("temporary");
    await fs.mkdir(TMPDIR);
    const kept = await fs.readdir(AULA_CACHE);
    const commands = [["check"], ["timeline"], ["preview", typed.out], ["export", path.join(typed.out, "a.mp4")]];
    for (const args of commands) {
      const { files, ...ran } = await aula(args, {
        cwd: typed.cwd,
        out: typed.out,
        input: "",
        env: { ...NO_PROGRAMS, AULA_CACHE, TMPDIR },
      });
      expect({ code: ran.code, stdout: ran.stdout, files: files.size }).toEqual({ code: 1, stdout: "", files: 0 });
      expect(ran.stderr).toMatch(
        /^chapter\.ts\n {2}\d+:14 error\[TS2322\]: Type 'number' is not assignable to type 'string'\.\n$/,
      );
      expect(await fs.readdir(TMPDIR)).toEqual([]);
      expect(await fs.readdir(AULA_CACHE)).toEqual(kept);
    }
  },
);

/** The names in backticks in the column `column` of the table below the heading `heading` of the page of the runtime. */
function runtimeNames(page: string, heading: string, column: number): string[] {
  const section = page.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
  const cells = section
    .split("\n")
    .filter((line) => line.startsWith("| "))
    .map((line) => line.split("|")[column] ?? "");
  return cells.flatMap((cell) => [...cell.matchAll(/`([A-Za-z_]\w*)`/g)].map((match) => match[1] ?? ""));
}

/** A chapter whose module uses `names`. */
const chapterWith = (names: readonly string[]): string => `${CHAPTER}\nexport const names = [${names.join(", ")}];\n`;

// A name that is there passes the types, and is there when the chapter runs.
test(
  "the code of a video has the names that the reference gives, and no name that it says is not there",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const page = await fs.readFile(path.join(ROOT, "packages/aula-method/reference/runtime.md"), "utf8");
    const words = new Set(["await", "timeline"]);
    const there = runtimeNames(page, "What is there", 2).filter((name) => !words.has(name));
    const gone = runtimeNames(page, "What is not there", 1);
    expect(there).toContain("Intl");
    expect(gone).toContain("fetch");
    await using project = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", ONE_CHAPTER),
      "chapter.ts": chapterWith(there),
    });
    expect(said(await project.run(["check"]))).toContain("one: 0 errors");
    await project.write({ "chapter.ts": chapterWith(gone) });
    const { stderr } = await project.run(["check"]);
    const refused = [...stderr.matchAll(/error\[TS\d+\]: Cannot find name '(\w+)'/g)].map((match) => match[1]);
    expect(refused).toEqual(gone);
  },
);

test("the types of a JavaScript file are not checked", { tags: ["program"], timeout: 10_000 }, async () => {
  await using script = await writtenProject({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("one", { ...ONE_CHAPTER, chapters: '() => import("./chapter.js")' }),
    "chapter.js": CHAPTER.replace("m.Square()", "m.Sqare()"),
  });
  expect(said(await script.run(["check"]))).toMatchInlineSnapshot(`
    "chapter.js
      12:25 error[type-error]: m.Sqare is not a function
    one: 1 error, 0 warnings, 0 open moves, 0 notes
    project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
    next: fix the first error of each file, then run aula check --video one
    exit 1
    "
  `);
});

/** The module of a video whose title is in Portuguese. */
const portugueseVideo = (id: string, fields: string): string =>
  videoModule(id, { ...ONE_CHAPTER, fields }).replace(`The video ${id}`, "O vídeo");

// The sentence has a word that the G2P does not know, and a word that it is not sure of.
test(
  "check has a note for each word that the G2P guesses, and none when the lexicon has its reading",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const chapter = CHAPTER.replace("Vello draws a square.", "O Vrelkin de GB roda o nginx às 3:00.").replace(
      '      s.warn("test-warning", "a warning of a move");\n',
      "",
    );
    const lexicon = 'Vrelkin: { say: "vrélquin" }, nginx: { say: "engine xis" }';
    await using project = await writtenProject({
      "aula.json": aulaJson({ language: "pt-BR" }),
      "theme.ts": NO_THEME,
      "index.ts": `import { AulaPlaylist } from "@beff/aula";
import guessed from "./guessed/index.ts";
import read from "./read/index.ts";
export default AulaPlaylist({ id: "all", title: "All", videos: [guessed, read] });
`,
      "guessed/index.ts": portugueseVideo("guessed", ""),
      "guessed/chapter.ts": chapter,
      "read/index.ts": portugueseVideo("read", `theme: { narration: { lexicon: { ${lexicon} } } },`),
      "read/chapter.ts": chapter,
    });
    expect(said(await project.run(["check"]))).toMatchInlineSnapshot(`
      "guessed/chapter.ts
        8 note[unknown]: "Vrelkin": aula does not know it, and guesses how it sounds
          fix: write it as it sounds, in words: { say: "…" }, with pronounce or in the video lexicon
        8 note[unsure]: "nginx": aula is not sure how it sounds here
      guessed: 0 errors, 0 warnings, 0 open moves, 2 notes
      project: 2 videos, 0 errors, 0 warnings, 0 open moves, 2 notes
      next: aula timeline --video guessed
      exit 0
      "
    `);
  },
);

test(
  "a word with signs has a note with the words that the voice says, and none with a reading",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const says = [
      "A file named __init__, and the rest.",
      'A file named ${pronounce("__init__", { say: "init" })}, and the rest.',
      'A file named "${pronounce("_", { say: "init" })}", and the rest.',
      "A file named __, and the rest.",
    ];
    await using signs = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", ONE_CHAPTER),
      "chapter.ts": CHAPTER.replace("paragraph, say", "paragraph, pronounce, say")
        .replace("    say`Vello draws a square.`,", says.map((text) => `    say\`${text}\`,`).join("\n"))
        .replace('      s.warn("test-warning", "a warning of a move");\n', ""),
    });
    expect(said(await signs.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        8 note[unread]: "__init__": no rule reads this number or sign, and the voice says "init"
          fix: write the words, or \${pronounce("__init__", { say: "<your words>" })}
        8 note[unread]: "__": no rule reads this number or sign, and the voice says nothing for it
          fix: write the words, or \${pronounce("__", { say: "<your words>" })}
      one: 0 errors, 0 warnings, 0 open moves, 2 notes
      project: 1 video, 0 errors, 0 warnings, 0 open moves, 2 notes
      next: aula timeline --video one
      exit 0
      "
    `);
  },
);

test(
  "a sentence of few long words is an error at the line of its text, before any narration",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    // 16 words: the limit of words does not find it.
    const long =
      "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure responsibilities, notwithstanding comprehensive interdisciplinary documentation requirements concerning administrative authorization.";
    await using written = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", ONE_CHAPTER).replace("The video one", long),
      "chapter.ts": CHAPTER.replace("Vello draws a square.", `Vello draws a square. ${long}`),
    });
    expect(said(await written.run(["check"]))).toMatchInlineSnapshot(`
      "index.ts
        7:10 error[sentence-too-long]: this sentence is too long to narrate: "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure…" has 276 sounds and marks; a sentence has at most 250 sounds and marks
             fix: write it as two sentences: a voice speaks each sentence in one piece
      chapter.ts
        9:5 error[sentence-too-long]: this sentence is too long to narrate: "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure…" has 276 sounds and marks; a sentence has at most 250 sounds and marks
      one: 2 errors, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 2 errors, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
  },
);

test(
  "warningsAreErrors of aula.json makes each warning of a check an error, and no note",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using strict = await writtenProject({
      "aula.json": aulaJson({ warningsAreErrors: true }),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", ONE_CHAPTER),
      "chapter.ts": CHAPTER,
    });
    expect(said(await strict.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        11:9 error[test-warning]: a warning of a move
      one: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect((await strict.run(["timeline"])).code).toBe(0);
  },
);

/** A project of one video whose move runs `move`. */
const moving = (move: string) =>
  writtenProject({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("stops", ONE_CHAPTER),
    "chapter.ts": CHAPTER.replace('s.warn("test-warning", "a warning of a move");', move),
  });

/** `text` with no place in the source of Rust. */
const noRust = (text: string): string => text.replaceAll(/panicked at \S+/g, "panicked at <rust>");

// The engine has no more memory, or an engine bug: the engine traps, and no call can enter it again (#2971).
test(
  "an error that stops the engine in a callback is at its line, with the video and the chapter",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    // Rust cannot make a list of 2 GB.
    await using trap = await moving("s.add(m.Dot().addUpdater(() => m.VMobject().insertNCurves(2 ** 25)));");
    expect(noRust(said(await trap.run(["check"])))).toMatchInlineSnapshot(`
      "chapter.ts
        11:51 error[engine-stopped]: the engine stopped: panicked at <rust> capacity overflow
              fix: an engine bug, not a chapter error: report it with the chapter line
      stops: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
    expect(noRust(said(await trap.run(["build", trap.out])))).toMatchInlineSnapshot(`
      "chapter.ts
        11:51 error[engine-stopped]: the engine stopped: panicked at <rust> capacity overflow
              fix: an engine bug, not a chapter error: report it with the chapter line
      stops: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      exit 1
      "
    `);
    expect(JSON.parse((await trap.run(["check", "--json"])).stdout)).toMatchObject({
      errors: 1,
      findings: [{ code: "engine-stopped", location: { file: "chapter.ts", line: 11 } }],
    });
    // The updater calls itself through the engine.
    await using recursion = await moving("s.add(m.Dot().addUpdater((dot) => dot.update()));");
    expect(said(await recursion.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        11:45 error[range-error]: Maximum call stack size exceeded
              fix: too much recursion or a loop that never ends
      stops: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
    // The updater calls a function that calls itself, with no call of the engine: the line is that of the function.
    await using inFunction = await moving(
      "const f = (n: number): number => 1 + f(n + 1); s.add(m.Dot().addUpdater(() => { f(0); }));",
    );
    // The stack ends at the start of the function or at the call in it: the column can be of each one.
    expect(said(await inFunction.run(["check"])).replace(/11:\d+ /, "11:<column> ")).toMatchInlineSnapshot(`
      "chapter.ts
        11:<column> error[range-error]: Maximum call stack size exceeded
              fix: too much recursion or a loop that never ends
      stops: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
  },
);

test(
  "an error of a callback has the line of the call that the chapter made",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    // A native function has no frame of the chapter. The error is that of the first updater, at the call of the
    // chapter, and not at the call of the engine that the second updater makes.
    await using native = await moving(
      's.add(m.Dot().addUpdater(decodeURI.bind(null, "%"), { callUpdater: false }), m.Dot().addUpdater((dot) => { dot.shift([0, 0]); }));\n        s.wait(1);',
    );
    expect(said(await native.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        13:9 error[thrown]: URI malformed
      stops: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
    // The chapter catches the error of a callback: a later error is its own.
    await using caught = await moving(
      'try { m.Dot().addUpdater(() => { throw new Error("old"); }, { callUpdater: true }); } catch (error) { s.warn("caught", String(error)); }\n        throw new Error("new");',
    );
    expect(said(await caught.run(["check"]))).toMatchInlineSnapshot(`
      "chapter.ts
        12:15 error[thrown]: new
      stops: 1 error, 0 warnings, 0 open moves, 0 notes
      project: 1 video, 1 error, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video stops
      exit 1
      "
    `);
  },
);

/** `CHAPTER` with the id `name` and the move `move`. */
const chapter = (name: string, move: string): string =>
  CHAPTER.replace('id: "one"', `id: "${name}"`).replace('s.warn("test-warning", "a warning of a move");', move);

/** A chapter that writes `name` in each of its runs, with a warning, after `moves` moves. */
const writes = (name: string, moves: number): string =>
  chapter(
    name,
    `console.log("${name}"); for (let i = 0; i < ${String(moves)}; i++) s.play(m.FadeIn(m.Square())); s.warn("test-warning", "${name}");`,
  );

// The chapters run at the same time, each in an isolate of the command. The first ones here take the longest.
test(
  "the output is in the order of the chapters, and an engine that stops ends only the check of its video",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    const three = ["a", "b", "c"].map((name) => `() => import("./${name}.ts")`).join(", ");
    await using project = await writtenProject({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": `import { AulaPlaylist } from "@beff/aula";
import stops from "./stops/index.ts";
import goes from "./goes/index.ts";
export default AulaPlaylist({ id: "all", title: "All", videos: [stops, goes] });
`,
      "stops/index.ts": videoModule("stops", { head: "", fields: "", chapters: three }),
      "stops/a.ts": writes("a", 200),
      // Rust cannot make a list of 2 GB: the engine traps.
      "stops/b.ts": chapter("b", "s.add(m.Dot().addUpdater(() => m.VMobject().insertNCurves(2 ** 25)));"),
      "stops/c.ts": writes("c", 1),
      "goes/index.ts": videoModule("goes", { head: "", fields: "", chapters: three }),
      "goes/a.ts": writes("d", 100),
      "goes/b.ts": writes("e", 10),
      "goes/c.ts": writes("f", 1),
    });
    const { code, stdout, stderr } = await project.run(["check"]);
    expect(code).toBe(1);
    expect(stdout.replaceAll(/panicked at \S+/g, "panicked at <rust>")).toMatchInlineSnapshot(`
      "a
      c
      d
      e
      f
      d
      e
      f
      stops/b.ts
        11:51 error[engine-stopped]: the engine stopped: panicked at <rust> capacity overflow
              fix: an engine bug, not a chapter error: report it with the chapter line
      stops: 1 error, 0 warnings, 0 open moves, 0 notes
      goes/a.ts
        11:87 warning[test-warning]: d
      goes/b.ts
        11:86 warning[test-warning]: e
      goes/c.ts
        11:85 warning[test-warning]: f
      goes: 0 errors, 3 warnings, 0 open moves, 0 notes
      project: 2 videos, 1 error, 3 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video stops
      "
    `);
    expect(stderr).toMatchInlineSnapshot(`""`);
  },
);
