// `aula check`, `aula timeline` and `aula diff`: the findings of a repository, the errors of a command, and the
// snapshot. short-output.test.ts has the text of a timeline with no error.
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { assetCache } from "aula-voice/program";
import { expect, test } from "vitest";

import { copiedFixture } from "../copied-fixture.ts";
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

test("check and timeline give each finding at its line", { tags: ["program"], timeout: 120_000 }, async () => {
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
  { tags: ["program"], timeout: 120_000 },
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
      static: 1 errors, 1 warnings, 0 open moves, 0 notes
      node_modules/a-kit/card.js
        2:9 error[thrown]: video kit, chapter 0: the card failed
      kit: 1 errors, 0 warnings, 0 open moves, 0 notes
      good/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      good: 0 errors, 1 warnings, 0 open moves, 0 notes
      repository: 6 videos, 5 errors, 2 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video no-file
      exit 1
      "
    `);
    // One video, and one chapter: aula loads no other.
    expect(said(await loaded.run(["check", "--video", "good", "1"]))).toMatchInlineSnapshot(`
      "good/chapter.ts
        11:9 warning[test-warning]: a warning of a move
      good: 0 errors, 1 warnings, 0 open moves, 0 notes
      next: aula timeline --video good
      exit 0
      "
    `);
  },
);

test(
  "a type error of an imported file stops check and build at its line",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using typed = await writtenRepository({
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
      // The bundler has the error of the import: it shows one time.
      "no-file.ts": `import { gone } from "./gone.ts";\nexport const text: string = 1;\nexport const used = gone;\n${CHAPTER}`,
      // No video imports it.
      "not-imported.ts": "export const text: string = 1;\n",
      "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "exports": "./size.ts" }',
      "node_modules/a-kit/size.ts": 'export const size: number = "a package";\n',
      "local-kit/side.ts": 'export const side: number = "a kit";\n',
    });
    const checked = said(await typed.run(["check"]));
    expect(checked).toMatchInlineSnapshot(`
      "local-kit/side.ts
        1:14 error[TS2322]: Type 'string' is not assignable to type 'number'.
      name.ts
        12:25 error[TS2551]: Property 'Sqare' does not exist on type 'typeof import("@beff/aula")'. Did you mean 'Square'?
      no-file.ts
        1:22 error[import-missing]: no file "./gone.ts" (looked for gone.ts)
             fix: add the file, or correct the path: it starts at the folder of this file, like "./pictures/shot.png"
        2:14 error[TS2322]: Type 'number' is not assignable to type 'string'.
      no-metaphor.ts
        2:28 error[TS2345]: Argument of type '{ id: string; heading: SayTimelineItem; camera: "off"; timeline: () => TimelineItem[]; }' is not assignable to parameter of type 'AulaChapterFields'.
               Property 'metaphor' is missing in type '{ id: string; heading: SayTimelineItem; camera: "off"; timeline: () => TimelineItem[]; }' but required in type 'AulaChapterFields'.
      option.ts
        12:34 error[TS2561]: Object literal may only specify known properties, but 'sideLenght' does not exist in type 'Omit<RectangleOptions, "width" | "height"> & { sideLength?: number | null | undefined; }'. Did you mean to write 'sideLength'?
      exit 1
      "
    `);
    expect(said(await typed.run(["build", typed.out]))).toBe(checked);
    const metadata = path.join(typed.out, "aula-build.json");
    const { files } = await typed.run(["build", path.join(typed.out, "site"), "--json-metadata", metadata]);
    const { result, errors } = JSON.parse(String(files.get("aula-build.json")));
    expect({ result, error: errors[0] }).toMatchInlineSnapshot(`
      {
        "error": {
          "chapter": null,
          "fix": null,
          "message": "local-kit/side.ts:1:14: Type 'string' is not assignable to type 'number'.",
          "rule": null,
          "video": null,
        },
        "result": "failed",
      }
    `);
  },
);

test("the types of a JavaScript file are not checked", { tags: ["program"], timeout: 120_000 }, async () => {
  await using script = await writtenRepository({
    "aula.json": aulaJson({}),
    "theme.ts": NO_THEME,
    "index.ts": videoModule("one", { ...ONE_CHAPTER, chapters: '() => import("./chapter.js")' }),
    "chapter.js": CHAPTER.replace("m.Square()", "m.Sqare()"),
  });
  expect(said(await script.run(["check"]))).toMatchInlineSnapshot(`
    "chapter.js
      12:25 error[type-error]: video one, chapter 1: m.Sqare is not a function
    one: 1 errors, 0 warnings, 0 open moves, 0 notes
    next: fix the first error of each file, then run aula check --video one
    exit 1
    "
  `);
});

/** A narration in each language with no ambiguous list: its title, a sentence with a word that the G2P does not
 * know and a word that it is not sure of, the two notes, and a reading for each word. */
const GUESSED = [
  {
    language: "pt-BR",
    title: "O vídeo",
    sentence: "O Vrelkin de GB roda o nginx às 3:00.",
    notes: `  8 note[unknown]: "Vrelkin": the G2P does not know it, and guesses /vɾˈɛwki/
    fix: give the word its reading with pronounce or in the video lexicon
  8 note[unsure]: "nginx": the G2P is not sure of it, and says /nʤĩˈɛks/`,
    lexicon: 'Vrelkin: { say: "vrélquin" }, nginx: { say: "engine xis" }',
  },
  {
    language: "es",
    title: "El video",
    sentence: "¿Vrelkin usa GB a las 3:00? El laser corta el metal.",
    notes: `  8 note[unknown]: "Vrelkin": the G2P does not know it, and guesses /bɾˈelkin/
    fix: give the word its reading with pronounce or in the video lexicon
  8 note[unsure]: "laser": the G2P is not sure of it, and says /laseɾ/`,
    lexicon: 'Vrelkin: { say: "brelquin" }, laser: { say: "láser" }',
  },
];

test.for(GUESSED)(
  "check of $language has a note for each word that the G2P guesses, and none when the lexicon has its reading",
  { tags: ["program"], timeout: 120_000 },
  async ({ language, title, sentence, notes, lexicon }) => {
    const video = (id: string, fields: string): string =>
      videoModule(id, { ...ONE_CHAPTER, fields }).replace(`The video ${id}`, title);
    const chapter = CHAPTER.replace("Vello draws a square.", sentence).replace(
      '      s.warn("test-warning", "a warning of a move");\n',
      "",
    );
    await using repository = await writtenRepository({
      "aula.json": aulaJson({ language }),
      "theme.ts": NO_THEME,
      "index.ts": `import { AulaSeries } from "@beff/aula";
import guessed from "./guessed/index.ts";
import read from "./read/index.ts";
export default AulaSeries({ id: "all", title: "All", videos: [guessed, read] });
`,
      "guessed/index.ts": video("guessed", ""),
      "guessed/chapter.ts": chapter,
      "read/index.ts": video("read", `theme: { narration: { lexicon: { ${lexicon} } } },`),
      "read/chapter.ts": chapter,
    });
    expect(said(await repository.run(["check"]))).toBe(
      `guessed/chapter.ts\n${notes}\nguessed: 0 errors, 0 warnings, 0 open moves, 2 notes\nrepository: 2 videos, 0 errors, 0 warnings, 0 open moves, 2 notes\nnext: aula timeline --video guessed\nexit 0\n`,
    );
  },
);

test(
  "a sentence of few words with too many phonemes is an error at the line of its text, before any narration",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    // 16 words: the limit of words does not find it.
    const long =
      "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure responsibilities, notwithstanding comprehensive interdisciplinary documentation requirements concerning administrative authorization.";
    await using written = await writtenRepository({
      "aula.json": aulaJson({}),
      "theme.ts": NO_THEME,
      "index.ts": videoModule("one", ONE_CHAPTER).replace("The video one", long),
      "chapter.ts": CHAPTER.replace("Vello draws a square.", `Vello draws a square. ${long}`),
    });
    expect(said(await written.run(["check"]))).toMatchInlineSnapshot(`
      "index.ts
        7:10 error[sentence-too-long]: this sentence is too long to narrate: "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure…" has 276 phonemes; a sentence has at most 250 phonemes
             fix: write it as two sentences: a voice speaks each sentence in one piece
      chapter.ts
        9:5 error[sentence-too-long]: this sentence is too long to narrate: "Internationalization specialists systematically misunderstood extraordinarily sophisticated telecommunications infrastructure…" has 276 phonemes; a sentence has at most 250 phonemes
      note[unsure]: "telecommunications": the G2P is not sure of it, and says /tˌɛlɪkəmjuːnɪkˈeɪʃənz/
      fix: give the word its reading with pronounce or in the video lexicon
      one: 2 errors, 0 warnings, 0 open moves, 1 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
  },
);

test(
  "warningsAreErrors of aula.json makes each warning of a check an error, and no note",
  { tags: ["program"], timeout: 120_000 },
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
      one: 1 errors, 0 warnings, 0 open moves, 0 notes
      next: fix the first error of each file, then run aula check --video one
      exit 1
      "
    `);
    expect((await strict.run(["timeline"])).code).toBe(0);
  },
);

test(
  "a wrong repository or a wrong argument stops the command with its fix",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using wrong = await writtenRepository({
      "none/readme.txt": "",
      "no-entry/aula.json": aulaJson({}),
      "no-theme/aula.json": aulaJson({ theme: "my-kit" }),
      "no-theme/index.ts": videoModule("one", { head: "", fields: "", chapters: "" }),
      "language/aula.json": aulaJson({ language: "fr" }),
      "extra/aula.json": aulaJson({ extra: 1 }),
      "cloud/aula.json": aulaJson({ cloud: "videos.example.com" }),
      "not-entry/aula.json": aulaJson({}),
      "not-entry/theme.ts": NO_THEME,
      "not-entry/index.ts": 'export default { title: "Not a video" };\n',
      "no-default-entry/aula.json": aulaJson({}),
      "no-default-entry/theme.ts": NO_THEME,
      "no-default-entry/index.ts": "export const video = {};\n",
      "no-default-theme/aula.json": aulaJson({}),
      "no-default-theme/theme.ts": "export const theme = {};\n",
      "no-default-theme/index.ts": videoModule("one", { head: "", fields: "", chapters: "" }),
      "not-theme/aula.json": aulaJson({}),
      "not-theme/theme.ts": "export default 3;\n",
      "not-theme/index.ts": videoModule("one", { head: "", fields: "", chapters: "" }),
    });
    const lines = async (...args: string[]): Promise<string> =>
      `$ aula ${args.join(" ")}\n${said(await wrong.run(args))}`;
    const inFindings = ["--repository", path.relative(wrong.cwd, FINDINGS)];
    const texts: string[] = [];
    const folders = ["none", "no-entry", "no-theme", "language", "extra", "cloud", "not-entry"];
    for (const folder of [...folders, "no-default-entry", "no-default-theme", "not-theme"])
      texts.push(await lines("check", "--repository", folder));
    for (const args of [
      ["check", "1"],
      ["check", "--video", "nobody"],
      ["export", "out/a.mov", "--video", "notes"],
      ["export", "out/a.mp4", "--video", "notes", "--voice", "nobody"],
      ["tokens"],
      ["tokens", "--language", "fr"],
      ["tokens", "--language", "en", "--video", "notes"],
      ["tokens", "--language", "en", "1"],
      ["tokens", "1"],
      ["tokens", "9", "--video", "notes"],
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
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("repository");
    await copiedFixture("image-scene", cwd, path.join(cwd, "shared/example-kit"));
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
    await edit("shared/example-kit/palette.ts", 'export const BG = "#11151B";', 'export const BG = "#20242A";');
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

test("the times of the cues stay in the asset cache", { tags: ["program"], timeout: 120_000 }, async () => {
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
