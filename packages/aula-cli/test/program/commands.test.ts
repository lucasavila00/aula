// The files that the aula program writes and reads: `preview`, `build-cloud` and the notice of a new
// version. The program runs with no other program on its PATH. short-output.test.ts has the text of `check` and
// `timeline`, and snapshot.test.ts has the snapshot of `aula build-cloud`.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { aulaJson, videoIn } from "../support/aula-json.ts";
import { copiedFixture, FIXTURES } from "../support/copied-fixture.ts";
import { decodePng, diff } from "../support/png.ts";
import { buildCloud, startCloud } from "./cloud.ts";
import {
  aula,
  fixtureJson,
  GOOD,
  NO_PROGRAMS,
  ownDaemon,
  ROUNDING,
  projectIn,
  temporary,
  writeFiles,
} from "../support/run.ts";

const { version }: { version: string } = JSON.parse(
  await fs.readFile(new URL("../../package.json", import.meta.url), "utf8"),
);

/** Runs commands in a project of `kind`. */
async function project(kind: Parameters<typeof projectIn>[1]) {
  const temp = await temporary();
  const cwd = await projectIn(temp.at("project"), kind);
  const out = temp.at("out");
  return {
    cwd,
    out,
    at: temp.at,
    run: (args: readonly string[], input: string) => aula(args, { cwd, out, input, env: NO_PROGRAMS }),
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

/** The red, green and blue of the PNG file `file` at `x` and `y`, from 0 to 1. */
function pixel(file: Buffer | null | undefined, x: number, y: number): number[] {
  const { width, height, rgba } = decodePng(file ?? Buffer.of());
  const at = (Math.round(y * height) * width + Math.round(x * width)) * 4;
  return [...rgba.subarray(at, at + 3)];
}

/** The names of the first `count` motion stills. */
const times = (count: number): `${string}.png`[] =>
  Array.from({ length: count }, (_, i): `${string}.png` => `t${(i / 2).toFixed(1).padStart(5, "0")}s.png`);

test("preview writes the pictures of each chapter", { tags: ["program"], timeout: 30_000 }, async () => {
  await using good = await project("good");
  const drawn = await good.run(["preview", good.out, "--video", GOOD], "");
  expect({ ...drawn, files: null }).toEqual({
    code: 0,
    stdout: `<out>/intro: stills/sheet-00.png, motion/sheet-00.png
<out>/a-bank-in-two-columns: stills/sheet-00.png, motion/sheet-00..01.png
<out>/thumbnail.png
two-columns: 0 errors, 0 warnings, 0 open moves
`,
    stderr: "",
    files: null,
  });
  const chapter = "a-bank-in-two-columns";
  expect([...drawn.files.keys()].toSorted()).toEqual(
    [
      ...["sheet-00.png", "sheet-01.png", ...times(24)].map((name) => `${chapter}/motion/${name}`),
      ...["L0024.png", "L0030.png", "L0037.png", "card.png", "sheet-00.png"].map((name) => `${chapter}/stills/${name}`),
      "thumbnail.png",
      ...["sheet-00.png", ...times(4)].map((name) => `intro/motion/${name}`),
      ...["sheet-00.png", "card.png"].map((name) => `intro/stills/${name}`),
    ].toSorted(),
  );
  // A sheet has only the columns and rows that its pictures fill. A picture of a motion sheet is smaller.
  const size = (file: string) => {
    const { width, height } = decodePng(drawn.files.get(file) ?? Buffer.of());
    return [width, height];
  };
  expect({
    oneStill: size("intro/stills/sheet-00.png"),
    fourTimes: size("intro/motion/sheet-00.png"),
    fourStills: size(`${chapter}/stills/sheet-00.png`),
    sixteenTimes: size(`${chapter}/motion/sheet-00.png`),
    eightTimes: size(`${chapter}/motion/sheet-01.png`),
    oneTime: size(`${chapter}/motion/t000.0s.png`),
  }).toEqual({
    oneStill: [854, 480],
    fourTimes: [4 * 480, 270],
    fourStills: [3 * 854, 2 * 480],
    sixteenTimes: [4 * 480, 4 * 270],
    eightTimes: [4 * 480, 2 * 270],
    oneTime: [854, 480],
  });

  const thumbnail = await good.run(["preview", good.out, "--video", GOOD, "thumbnail"], "");
  expect({ ...thumbnail, files: [...thumbnail.files.keys()] }).toEqual({
    code: 0,
    stdout: "<out>/thumbnail.png\n",
    stderr: "",
    files: ["thumbnail.png"],
  });

  await using undrawable = await project("undrawable");
  expect(await undrawable.run(["preview", undrawable.out, "--video", GOOD, "1"], "")).toEqual({
    code: 1,
    stdout: `a-bank-in-two-columns.ts
  26:24 error[asset-file]: m.Image: "photo.png" is cut short: it is not a complete PNG file
two-columns: 1 error, 0 warnings, 0 open moves
`,
    stderr: "",
    files: new Map(),
  });
});

/** A project of image-scene, with the theme module `theme`, for pictures of its files. */
async function pictures(theme: string) {
  const temp = await temporary();
  const cwd = temp.at("project");
  const out = temp.at("out");
  await copiedFixture("image-scene", cwd, path.join(cwd, "shared/example-kit"));
  await writeFiles(cwd, {
    "aula.json": fixtureJson("image-scene", {}),
    "theme.ts": theme,
  });
  await fs.mkdir(temp.at("tmp"));
  const daemon = await ownDaemon();
  const env = { ...NO_PROGRAMS, ...daemon.env, TMPDIR: temp.at("tmp") };
  return {
    cwd,
    out,
    at: temp.at,
    run: (args: readonly string[], input: string) => aula(args, { cwd, out, input, env }),
    [Symbol.asyncDispose]: async () => {
      await daemon[Symbol.asyncDispose]();
      await temp[Symbol.asyncDispose]();
    },
  };
}

test("preview draws the image of a thumbnail", { tags: ["program"], timeout: 10_000 }, async () => {
  await using files = await pictures("export default {};\n");
  const { cwd, out } = files;
  const preview = () => files.run(["preview", out, "--video", "image-scene", "thumbnail"], "");

  const drawn = await preview();
  expect({ ...drawn, files: null }).toEqual({ code: 0, stdout: "<out>/thumbnail.png\n", stderr: "", files: null });
  // The left circle of the SVG file.
  expect(pixel(drawn.files.get("thumbnail.png"), 0.37, 0.5)).toEqual([255, 179, 71]);

  await fs.writeFile(path.join(cwd, "pictures/diagram.svg"), "<svg");
  const failed = await preview();
  expect([failed.code, failed.stdout, failed.files.size]).toEqual([
    1,
    expect.stringMatching(/^thumbnail\.ts\n {2}5:\d+ error\[asset-file\]: m\.Image: "pictures\/diagram\.svg" /),
    0,
  ]);

  await writeFiles(cwd, {
    "thumbnail.ts": 'import { m } from "@beff/aula";\n\nexport default () => m.Circle();\n',
  });
  expect((await preview()).stdout).toBe(`thumbnail.ts
  3:1 error[drawing-invalid]: the default export of the module is not an AulaDrawing
      fix: write \`export default AulaDrawing((theme) => m.Circle())\`: its function gives one object of m, and m.VGroup(a, b) for more
image-scene: 1 error, 0 warnings, 0 open moves
`);
});

test(
  "draw writes the picture of the object that the code on stdin gives",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using files = await pictures('export default { picture: { background: "#204060", accent: "#ff0000" } };\n');
    const { cwd, out } = files;
    const before = await fs.readdir(cwd, { recursive: true });
    const draw = (lines: readonly string[]) => files.run(["draw", path.join(out, "one.png")], lines.join("\n"));
    const imports = [
      'import { AulaDrawing, m } from "@beff/aula";',
      'import diagram from "./pictures/diagram.svg";',
      'import { pipe } from "./shared/example-kit/flows.ts";',
    ];

    const drawn = await draw([
      ...imports,
      "export default AulaDrawing(() =>",
      '  m.VGroup(m.Image(diagram, { height: 5 }), pipe([-7, 3], [7, 3], "#ff0000", 40, 1)));',
    ]);
    expect({ ...drawn, files: [...drawn.files.keys()] }).toEqual({
      code: 0,
      stdout: "<out>/one.png\n",
      stderr: "",
      files: ["one.png"],
    });
    const picture = drawn.files.get("one.png");
    // The left circle of the SVG file, the pipe of the kit, and the background of the theme.
    expect([pixel(picture, 0.37, 0.5), pixel(picture, 0.5, 0.125), pixel(picture, 0.05, 0.5)]).toEqual([
      [255, 179, 71],
      [255, 0, 0],
      [32, 64, 96],
    ]);

    // A formula draws, with a colour of the theme: the plus sign is in the middle of the picture.
    const formula = await draw([
      'import { AulaDrawing, m } from "@beff/aula";',
      'export default AulaDrawing((theme) => m.MathTex("+", { fontSize: 400, color: theme.picture.accent }));',
    ]);
    expect([formula.code, formula.stderr]).toEqual([0, ""]);
    expect(pixel(formula.files.get("one.png"), 0.5, 0.5)).toEqual([255, 0, 0]);

    // A type error is a warning, and the picture is there.
    const warned = await draw([...imports, "export default AulaDrawing(() => m.Circle({ radios: 3 }));"]);
    expect([warned.code, warned.files.size]).toEqual([0, 1]);
    expect(warned.stderr).toMatchInlineSnapshot(`
      "<stdin>.ts
        4:45 warning[TS2561]: Object literal may only specify known properties, but 'radios' does not exist in type 'StyleOptions & { radius?: number | null | undefined; }'. Did you mean to write 'radius'?
      "
    `);

    // Each error is at its line of the code.
    const errors: string[] = [];
    for (const code of [
      "export default AulaDrawing(() => m.Circle(;",
      "// @ts-expect-error a drawing gives one object\nexport default AulaDrawing(() => [m.Circle()]);",
      "export default () => m.Circle();",
      "export const circle = () => m.Circle();",
      "export default AulaDrawing(() => import(`./${name}.ts`));",
      "",
    ]) {
      const failed = await draw(code === "" ? [] : [...imports, code]);
      expect([failed.code, failed.stdout, failed.files.size]).toEqual([1, "", 0]);
      errors.push(failed.stderr);
    }
    expect(errors.join("\n")).toMatchInlineSnapshot(`
      "<stdin>.ts
        4:43 error[module-error]: Unexpected token

      <stdin>.ts
        5:16 error[drawing-invalid]: the function of the drawing does not give an object of m
             fix: write \`export default AulaDrawing((theme) => m.Circle())\`: its function gives one object of m, and m.VGroup(a, b) for more

      <stdin>.ts
        4:1 error[drawing-invalid]: the default export of the module is not an AulaDrawing
            fix: write \`export default AulaDrawing((theme) => m.Circle())\`: its function gives one object of m, and m.VGroup(a, b) for more

      <stdin>.ts
        1 error[drawing-invalid]: the module has no default export
          fix: write \`export default AulaDrawing((theme) => m.Circle())\`: its function gives one object of m, and m.VGroup(a, b) for more

      <stdin>.ts
        4:41 error[import-dynamic]: \`import()\` loads a file while the code runs: aula must know all the files before
             fix: write an \`import\` statement at the top of the file

      error[wrong-argument]: there is no code on stdin
      fix: give the code of a module: aula draw scale.png < sketch.ts, or <<'EOF' and the lines of the code
      "
    `);
    expect(await fs.readdir(cwd, { recursive: true })).toEqual(before);
    expect(await fs.readdir(files.at("tmp"))).toEqual([]);
  },
);

/** The modules of a video whose chapter and thumbnail draw `object`, the code of an object. */
const drawnTwice = (object: string): Record<string, string> => ({
  "object.ts": `import { m } from "@beff/aula";
export const object = () => ${object};
`,
  "chapter.ts": `import { AulaChapter, paragraph, say, show } from "@beff/aula";
import { object } from "./object.ts";
export default AulaChapter({
  id: "chapter",
  heading: say\`An object\`,
  metaphor: "an object",
  ambientMotion: "off",
  timeline: () => [
    paragraph(),
    say\`Here is an object on the screen.\`,
    show\`the object\`\`50%\`((s) => {
      s.add(object());
      s.wait(1);
    }),
  ],
});
`,
  "thumbnail.ts": `import { AulaDrawing } from "@beff/aula";
import { object } from "./object.ts";
export default AulaDrawing(object);
`,
});

/** Words in the order of `shuffle`. */
const SHUFFLED =
  'm.VGroup(...["one", "two", "three", "four", "five", "six"].map((word) => m.Text(word))).shuffle().arrange(m.RIGHT)';

// A thumbnail and a drawing have no notice, no ambient motion and no card: the chapter of this project has none of them too.
test(
  "an object gives the same PNG in a chapter, a thumbnail and `aula draw`",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using files = await pictures(`import type { m } from "@beff/aula";
import serif from "./serif.ttf";
export default {
  picture: {
    background: "#204060",
    ink: "#FFE0A0",
    bodyFont: "Noto Serif",
    fonts: [{ family: "Noto Serif", file: serif }],
    card: (s) => {
      s.wait(0.1);
    },
  },
} satisfies m.ThemePart;
`);
    const { cwd, out } = files;
    await fs.copyFile(
      new URL(import.meta.resolve("fixture-videos/video-fonts/fonts/NotoSerif-Regular.ttf")),
      path.join(cwd, "serif.ttf"),
    );
    await writeFiles(cwd, {
      "aula.json": aulaJson({ one: videoIn(".", "chapter.ts") }, {}),
      // The square on the right is behind the other objects, and over the background.
      ...drawnTwice(`m.VGroup(
  m.Square().setFill("#FFFFFF", { opacity: 0.5 }).shift([-3, 0]),
  m.Square().setFill("#FF0000", { opacity: 1 }).setZIndex(-1).shift([3, 0]),
  m.Text("The ink").shift([0, 2]),
  ${SHUFFLED}.shift([0, -2]),
)`),
    });

    const args = ["preview", out, "1", "thumbnail", "--video", "one", "--no-guides"];
    const preview = await files.run(args, "");
    expect(preview).toMatchObject({ code: 0, stderr: "" });
    const thumbnail = await fs.readFile(path.join(cwd, "thumbnail.ts"), "utf8");
    const drawing = await files.run(["draw", path.join(out, "one.png")], thumbnail);
    expect(drawing).toMatchObject({ code: 0, stderr: "" });

    const still = [...preview.files].find(([file]) => /^chapter\/stills\/L\d+\.png$/.test(file))?.[1];
    // The left square mixes with the background, and the right one shows.
    expect([pixel(still, 0.29, 0.5), pixel(still, 0.71, 0.5), pixel(still, 0.05, 0.5)]).toEqual([
      [144, 160, 176],
      [255, 0, 0],
      [32, 64, 96],
    ]);
    const same = (file: Buffer | null | undefined): boolean => file != null && still?.equals(file) === true;
    expect({
      thumbnail: same(preview.files.get("thumbnail.png")),
      drawing: same(drawing.files.get("one.png")),
    }).toEqual({ thumbnail: true, drawing: true });
  },
);

test("two videos with the same thumbnail give one file", { tags: ["program"], timeout: 10_000 }, async () => {
  await using files = await pictures("export default {};\n");
  const video = videoIn(".", "chapter.ts");
  await writeFiles(files.cwd, { "aula.json": aulaJson({ one: video, two: video }, {}), ...drawnTwice(SHUFFLED) });
  const site = await files.run(["build", files.out], "");
  expect(site).toMatchObject({ code: 0, stderr: "" });
  expect([...site.files.keys()].filter((file) => file.endsWith(".png"))).toHaveLength(1);
});

test(
  "an object over the limit of a scene is an error in a chapter, a thumbnail and `aula draw`",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using files = await pictures("export default {};\n");
    const { cwd, out } = files;
    await writeFiles(cwd, {
      "aula.json": aulaJson({ one: videoIn(".", "chapter.ts") }, {}),
      ...drawnTwice(
        "m.VGroup(...[1, 2, 3].map((k) => m.FunctionGraph((x) => Math.sin(x * k * 7.123), { xRange: [-6, 6, 0.0005] })))",
      ),
    });
    const errors = async (command: readonly string[], input: string) => {
      const { code, stdout, stderr } = await files.run(command, input);
      return { code, errors: `${stdout}${stderr}`.match(/^.*error\[.*?(?=\d)/gm) };
    };
    const thumbnail = await fs.readFile(path.join(cwd, "thumbnail.ts"), "utf8");
    const over = "error[limit-scene]: this scene takes ";
    expect({
      chapter: await errors(["preview", out, "--video", "one", "1"], ""),
      thumbnail: await errors(["preview", out, "--video", "one", "thumbnail"], ""),
      drawing: await errors(["draw", path.join(out, "one.png")], thumbnail),
    }).toEqual({
      chapter: { code: 1, errors: [`  13:9 ${over}`] },
      thumbnail: { code: 1, errors: [`  3:16 ${over}`] },
      drawing: { code: 1, errors: [`  3:16 ${over}`] },
    });
  },
);

// Each chapter of fixtures/m-gallery draws one area of `m` and has one still, and `stills/` has its picture.
// After an intended change, run `pnpm aula preview <out> --video m-gallery --no-guides` in fixtures/ and
// copy `<out>/<chapter>/stills/L*.png` to `m-gallery/stills/<chapter>.png`.
test("preview draws the stills of m-gallery", { tags: ["program"], timeout: 30_000 }, async () => {
  await using temp = await temporary();
  const out = temp.at("out");
  const args = ["preview", out, "--video", "m-gallery", "--no-guides"];
  const drawn = await aula(args, { cwd: FIXTURES, out, input: "", env: NO_PROGRAMS });
  expect(drawn).toMatchObject({ code: 0, stderr: "" });
  const stills = new Map<string, Buffer>(
    [...drawn.files].flatMap(([file, bytes]) => {
      const chapter = /^(.*)\/stills\/L\d+\.png$/.exec(file)?.[1];
      return chapter == null ? [] : [[`${chapter}.png`, bytes] as const];
    }),
  );
  const folder = path.join(FIXTURES, "m-gallery/stills");
  const expected = (await fs.readdir(folder)).toSorted();
  expect([...stills.keys()].toSorted()).toEqual(expected);
  const changed: string[] = [];
  for (const file of expected) {
    const [actual, still] = [
      decodePng(stills.get(file) ?? Buffer.of()),
      decodePng(await fs.readFile(path.join(folder, file))),
    ];
    const same = actual.width === still.width && actual.height === still.height;
    if (!same || diff(actual, still, ROUNDING).count > 0) changed.push(file);
  }
  expect(changed).toEqual([]);
});

test("build-cloud writes its result, and says the progress", { tags: ["program"], timeout: 30_000 }, async () => {
  await using cloud = await startCloud();
  await using good = await project("good");
  const built = await buildCloud(cloud, good);
  expect([built.code, built.stderr]).toEqual([0, ""]);
  // A server reads the progress on stdout. A slow computer adds lines to it.
  expect(built.stdout).toMatch(
    /^loading the project\n[^]*\nchecking 1\/1 two-columns\n[^]*\nproject: 1 video, 0 errors, .*\n(?:[^]*\n)?built 1 video\n$/,
  );
  expect(built.stdout).toMatch(/\nchecked 1\/1 videos, spoke (\d+)\/\1 sentences, saved 2\/2 chapters\n/);
  expect(built.json).toMatchObject({
    aula: version,
    result: "built",
    videos: [
      {
        id: "two-columns",
        title: "Two Columns",
        chapters: [{ id: "intro" }, { id: "a-bank-in-two-columns" }],
        narrator: "aula/george",
      },
    ],
  });

  await using broken = await project("broken");
  const failed = await buildCloud(cloud, broken);
  expect([failed.code, failed.stderr, failed.files.size]).toEqual([0, "", 0]);
  expect(failed.json).toMatchObject({
    result: "failed",
    errors: [
      {
        video: "two-columns",
        chapterNumber: 1,
        message: "say: empty text",
        fix: "give the next words of the narration, or delete the say",
        rule: "empty-say",
        line: expect.any(Number),
      },
    ],
  });

  // With `warningsAreErrors`, a warning is an error of the file too.
  await writeFiles(good.cwd, {
    "aula.json": fixtureJson(GOOD, { warningsAreErrors: true }),
    "theme.ts": `const pace = {
  summary: "A test rule.",
  options: {},
  create: () => ({ chapter: ({ number }: { number: number }, report: (finding: { message: string; hint: string }) => void) => number > 0 && report({ message: "the chapter is slow", hint: "say less" }) }),
};
export default { rules: { "test-pace": pace } };
`,
  });
  expect((await buildCloud(cloud, good)).json).toMatchObject({
    result: "failed",
    errors: [{ video: "two-columns", chapterNumber: 1, message: "the chapter is slow", fix: "say less" }],
    warnings: [],
  });
});

test(
  "a project with an older aula gets the notice of the latest version",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using good = await project("good");
    const write = async (file: string, value: unknown): Promise<void> => {
      const at = path.join(good.cwd, "node_modules", file);
      await fs.mkdir(path.dirname(at), { recursive: true });
      await fs.writeFile(at, JSON.stringify(value));
    };
    await write("@beff/aula/package.json", { version });
    await write(".cache/aula/update.json", { checked: Date.now(), latest: "999.0.0" });
    const { code, stderr } = await good.run(["check"], "");
    expect(code).toBe(0);
    expect(stderr).toMatch(/^aula \S+ is out of date: 999\.0\.0 is the latest\..*\n$/s);
  },
);

test(
  "the command line: no command, the version, a help and a wrong argument",
  { timeout: 10_000, tags: "program" },
  async () => {
    await using temp = await temporary();
    const run = (args: readonly string[]) =>
      aula(args, { cwd: temp.at(), out: temp.at(args.join() || "none"), input: "", env: NO_PROGRAMS });
    const [none, list, said, help, wrong] = await Promise.all([
      run([]),
      run(["help"]),
      run(["--version"]),
      run(["check", "--help"]),
      run(["check", "--fps", "30"]),
    ]);
    expect(list).toMatchObject({
      code: 0,
      stderr: "",
      stdout: expect.stringContaining("\naula check [<chapter> ...]"),
    });
    expect(none).toMatchObject({ code: 1, stderr: list.stdout, stdout: "" });
    expect(said).toMatchObject({ code: 0, stderr: "", stdout: `${version}\n` });
    expect(help).toMatchObject({ code: 0, stderr: "", stdout: expect.stringMatching(/^aula check .*\n\nThe gate: /) });
    expect(wrong).toMatchObject({
      code: 1,
      stdout: "",
      stderr: "error[wrong-argument]: aula check takes no --fps\nfix: run `aula check --help`\n",
    });
  },
);

/** A settings file of a computer with this limit for the speech. */
const speechLimit = (limit: string) => `{ "cache": { "speech": ${limit} } }`;

test("a wrong settings file of the computer stops a command", { timeout: 10_000, tags: "program" }, async () => {
  await using good = await project("good");
  const file = good.at("config/aula/config.jsonc");
  await fs.mkdir(path.dirname(file), { recursive: true });
  const run = async (text: string, ...args: string[]) => {
    await fs.writeFile(file, text);
    const env = { ...NO_PROGRAMS, XDG_CONFIG_HOME: good.at("config") };
    return await aula(args, { cwd: good.cwd, out: good.out, input: "", env });
  };
  const errors = [
    "{",
    '{ "caches": {} }',
    '{ "cache": { "music": {} } }',
    // Only aula-cloud keeps packages.
    '{ "cache": { "packages": { "maxGigabytes": 5, "unusedDays": 30 } } }',
    speechLimit('{ "maxGigabytes": 20 }'),
    speechLimit('{ "maxGigabytes": 0, "unusedDays": 90 }'),
    speechLimit('{ "maxGigabytes": 20, "unusedDays": 2 }'),
    '{ "limits": { "speechRequestsAtOnce": 0 } }',
    '{ "limits": { "maxMemoryGigabytes": 0.5 } }',
    '{ "limits": { "maxMemoryGigabytes": null } }',
    '{ "cache": { "speech": null } }',
    "null // No settings.",
  ];
  const said: string[] = [];
  for (const text of errors) {
    const { code, stdout, stderr } = await run(text, "check", "--video", GOOD, "1");
    expect([code, stdout]).toEqual([1, ""]);
    said.push(stderr.replaceAll(file, "<file>"));
  }
  expect(said.join("")).toMatchInlineSnapshot(`
    "error: the settings file <file> is wrong: Unterminated object on line 1 column 2
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: caches: unknown field \`caches\`, expected \`cache\` or \`limits\` on line 1 column 1
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: cache.music: unknown field \`music\`, expected one of \`speech\`, \`measured\`, \`check\`, \`draw\`, \`mix\`, \`render\`, \`sound\` on line 1 column 12
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: cache.packages: unknown field \`packages\`, expected one of \`speech\`, \`measured\`, \`check\`, \`draw\`, \`mix\`, \`render\`, \`sound\` on line 1 column 12
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: cache.speech: missing field \`unusedDays\` on line 1 column 24
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: cache.speech.maxGigabytes is 0, but it must be larger than 0
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: cache.speech.unusedDays is 2, but it must be 3 or more: a file that was used in the last 2 days always stays
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: limits.speechRequestsAtOnce: invalid value: integer \`0\`, expected a nonzero u32 on line 1 column 39
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: limits.maxMemoryGigabytes: it is 0.5, but it must be 1 or more on line 1 column 13
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: limits.maxMemoryGigabytes: null is not a value
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: cache.speech: null is not a value
      fix: correct the file, or remove it
    error: the settings file <file> is wrong: null is not a value
      fix: correct the file, or remove it
    "
  `);
  const right = await run(
    `// The speech of my videos.\n${speechLimit('{ "maxGigabytes": 20, "unusedDays": 90 }')}`,
    "check",
    "--video",
    GOOD,
    "1",
  );
  expect([right.code, right.stderr]).toEqual([0, ""]);
  const comment = await run("// No settings.\n", "check", "--video", GOOD, "1");
  expect([comment.code, comment.stderr]).toEqual([0, ""]);
});

test(
  "a 4K export with little memory stops at once, or goes on when asked",
  { timeout: 10_000, tags: "program" },
  async () => {
    await using good = await project("good");
    // With no settings file, aula uses 4 GB at most.
    const env = { ...NO_PROGRAMS, XDG_CONFIG_HOME: good.at("config") };
    const run = (...args: string[]) =>
      aula(["export", path.join(good.out, "a.mp4"), "--video", GOOD, ...args], {
        cwd: good.cwd,
        out: good.out,
        input: "",
        env,
      });
    const refused = await run("--resolution", "2160");
    expect([refused.code, refused.stdout]).toEqual([1, ""]);
    expect(refused.stderr).toMatchInlineSnapshot(`
      "error[not-enough-memory]: a 4K export needs 7.0 GB of memory, and aula can use 4.0 GB here. It would be very slow, or fail
        The limit is limits.maxMemoryGigabytes (4.0 GB when no file sets it), or the memory of the computer or container when that is less.
      fix: on your computer, set "limits": { "maxMemoryGigabytes": 7 } in ~/.config/aula/config.jsonc
           in aula-cloud, set limits.maxMemoryGigabytes in aula-cloud-git-build.jsonc
           or use --resolution 1440
           or pass --ignore-memory to export anyway
      "
    `);
    // It gets to ffmpeg, which is not there.
    const goes = await run("--resolution", "2160", "--ignore-memory");
    expect(goes).toMatchObject({ code: 1, stderr: expect.stringContaining("ffmpeg is not on the PATH") });
  },
);
