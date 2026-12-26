// The files that the aula program writes and reads: `preview`, `build` and the notice of a new
// version. The program runs with no other program on its PATH. short-output.test.ts has the text of `check` and
// `timeline`, and snapshot.test.ts has the snapshot of a build for a server.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { copiedFixture } from "../copied-fixture.ts";
import { decodePng, diff } from "../png.ts";
import { aula, liveFiles, NO_PROGRAMS, ROOT, ROUNDING, repositoryIn, temporary, writeFiles } from "./run.ts";

const { version }: { version: string } = JSON.parse(
  await fs.readFile(new URL("../../package.json", import.meta.url), "utf8"),
);

/** Runs commands in a repository of `kind`. */
async function repository(kind: Parameters<typeof repositoryIn>[1]) {
  const temp = await temporary();
  const cwd = await repositoryIn(temp.at("repository"), kind);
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

/** `aula build` with each file that it can write in the folder `out`. */
const buildArgs = (out: string): string[] => [
  "build",
  path.join(out, "site"),
  "--for-server",
  path.join(out, "aula-build.json"),
  "--thumbnails",
  path.join(out, "thumbnails"),
];

test("preview writes the pictures of each chapter", { tags: ["program"], timeout: 30_000 }, async () => {
  await using good = await repository("good");
  const drawn = await good.run(["preview", good.out], "");
  expect({ ...drawn, files: null }).toEqual({
    code: 0,
    stdout: `<out>/title: stills/sheet-00.png, motion/sheet-00.png
<out>/a-bank-in-two-columns: stills/sheet-00.png, motion/sheet-00..01.png
<out>/thumbnail.png
`,
    stderr: "",
    files: null,
  });
  const chapter = "a-bank-in-two-columns";
  expect([...drawn.files.keys()].toSorted()).toEqual(
    [
      ...["sheet-00.png", "sheet-01.png", ...times(25)].map((name) => `${chapter}/motion/${name}`),
      ...["L0024.png", "L0029.png", "L0036.png", "sheet-00.png"].map((name) => `${chapter}/stills/${name}`),
      "thumbnail.png",
      ...["sheet-00.png", ...times(6)].map((name) => `title/motion/${name}`),
      ...["sheet-00.png", "title.png"].map((name) => `title/stills/${name}`),
    ].toSorted(),
  );
  // A sheet has only the columns and rows that its pictures fill. A picture of a motion sheet is smaller.
  const size = (file: string) => {
    const { width, height } = decodePng(drawn.files.get(file) ?? Buffer.of());
    return [width, height];
  };
  expect({
    oneStill: size("title/stills/sheet-00.png"),
    sixTimes: size("title/motion/sheet-00.png"),
    threeStills: size(`${chapter}/stills/sheet-00.png`),
    sixteenTimes: size(`${chapter}/motion/sheet-00.png`),
    nineTimes: size(`${chapter}/motion/sheet-01.png`),
    oneTime: size(`${chapter}/motion/t000.0s.png`),
  }).toEqual({
    oneStill: [854, 480],
    sixTimes: [4 * 480, 2 * 270],
    threeStills: [3 * 854, 480],
    sixteenTimes: [4 * 480, 4 * 270],
    nineTimes: [4 * 480, 3 * 270],
    oneTime: [854, 480],
  });

  const thumbnail = await good.run(["preview", good.out, "thumbnail"], "");
  expect({ ...thumbnail, files: [...thumbnail.files.keys()] }).toEqual({
    code: 0,
    stdout: "<out>/thumbnail.png\n",
    stderr: "",
    files: ["thumbnail.png"],
  });

  await using undrawable = await repository("undrawable");
  expect(await undrawable.run(["preview", undrawable.out, "1"], "")).toEqual({
    code: 1,
    stdout: `a-bank-in-two-columns.ts
  26:24 error[asset-file]: m.Image: "photo.png" is cut short: it is not a complete PNG file
two-columns: 1 error, 0 warnings, 0 open moves, 0 notes
`,
    stderr: "",
    files: new Map(),
  });
});

/** A repository of image-scene, with the theme module `theme`, for pictures of its files. */
async function pictures(theme: string) {
  const temp = await temporary();
  const cwd = temp.at("repository");
  const out = temp.at("out");
  await copiedFixture("image-scene", cwd, path.join(cwd, "shared/example-kit"));
  await writeFiles(cwd, {
    "aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
    "theme.ts": theme,
  });
  await fs.mkdir(temp.at("tmp"));
  const env = { ...NO_PROGRAMS, TMPDIR: temp.at("tmp") };
  return {
    cwd,
    out,
    at: temp.at,
    run: (args: readonly string[], input: string) => aula(args, { cwd, out, input, env }),
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

test("preview draws the image of a thumbnail", { tags: ["program"], timeout: 10_000 }, async () => {
  await using files = await pictures("export default {};\n");
  const { cwd, out } = files;
  const preview = () => files.run(["preview", out, "thumbnail"], "");

  const drawn = await preview();
  expect({ ...drawn, files: null }).toEqual({ code: 0, stdout: "<out>/thumbnail.png\n", stderr: "", files: null });
  // The left circle of the SVG file.
  expect(pixel(drawn.files.get("thumbnail.png"), 0.37, 0.5)).toEqual([255, 179, 71]);

  await fs.writeFile(path.join(cwd, "pictures/diagram.svg"), "<svg");
  const failed = await preview();
  expect([failed.code, failed.stdout, failed.files.size]).toEqual([
    1,
    expect.stringMatching(/^thumbnail\.ts\n {2}4:\d+ error\[asset-file\]: m\.Image: "pictures\/diagram\.svg" /),
    0,
  ]);
});

test(
  "draw writes the picture of the object that the code on stdin gives",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using files = await pictures('export default { picture: { background: "#204060" } };\n');
    const { cwd, out } = files;
    const before = await fs.readdir(cwd, { recursive: true });
    const draw = (lines: readonly string[]) => files.run(["draw", path.join(out, "one.png")], lines.join("\n"));
    const imports = [
      'import { m } from "@beff/aula";',
      'import diagram from "./pictures/diagram.svg";',
      'import { pipe } from "./shared/example-kit/flows.ts";',
    ];

    const drawn = await draw([
      ...imports,
      "export default () =>",
      '  m.VGroup(m.Image(diagram, { height: 5 }), pipe([-7, 3], [7, 3], "#ff0000", 40, 1));',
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

    // A formula draws: the plus sign is in the middle of the picture.
    const formula = await draw([
      'import { m } from "@beff/aula";',
      'export default () => m.MathTex("+", { fontSize: 400, color: "#ff0000" });',
    ]);
    expect([formula.code, formula.stderr]).toEqual([0, ""]);
    expect(pixel(formula.files.get("one.png"), 0.5, 0.5)).toEqual([255, 0, 0]);

    // Each error is at its line of the code.
    const errors: string[] = [];
    for (const code of [
      "export default () => m.Circle({ radios: 3 });",
      "export default () => m.Circle(;",
      "export default () => [m.Circle()];",
      "export const circle = () => m.Circle();",
      "",
    ]) {
      const failed = await draw(code === "" ? [] : [...imports, code]);
      expect([failed.code, failed.stdout, failed.files.size]).toEqual([1, "", 0]);
      errors.push(failed.stderr);
    }
    expect(errors.join("\n")).toMatchInlineSnapshot(`
      "<stdin>.ts
        4:33 error[TS2561]: Object literal may only specify known properties, but 'radios' does not exist in type 'ShapeStyle & { radius?: number | null | undefined; }'. Did you mean to write 'radius'?

      <stdin>.ts
        4:31 error[module-error]: Unexpected token

      <stdin>.ts
        4:1 error[drawing-invalid]: the function does not give an object of m
            fix: write \`export default () => m.Circle()\`: a function that gives one object, and m.VGroup(a, b) for more

      <stdin>.ts
        1:1 error[drawing-invalid]: the code has no default export
            fix: write \`export default () => m.Circle()\`: a function that gives one object, and m.VGroup(a, b) for more

      error[wrong-argument]: there is no code on stdin
      fix: give the code of a module: aula draw scale.png < sketch.ts, or <<'EOF' and the lines of the code
      "
    `);
    expect(await fs.readdir(cwd, { recursive: true })).toEqual(before);
    expect(await fs.readdir(files.at("tmp"))).toEqual([]);
  },
);

// Each chapter of fixtures/m-gallery draws one area of `m` and has one still, and `stills/` has its picture.
// After an intended change, run `pnpm aula preview <out> --video m-gallery --no-guides` in fixtures/ and
// copy `<out>/<chapter>/stills/L*.png` to `m-gallery/stills/<chapter>.png`.
test("preview draws the stills of m-gallery", { tags: ["program"], timeout: 30_000 }, async () => {
  await using temp = await temporary();
  const fixtures = path.join(ROOT, "fixtures");
  const out = temp.at("out");
  const args = ["preview", out, "--video", "m-gallery", "--no-guides"];
  const drawn = await aula(args, { cwd: fixtures, out, input: "", env: NO_PROGRAMS });
  expect(drawn).toMatchObject({ code: 0, stderr: "" });
  const stills = new Map<string, Buffer>(
    [...drawn.files].flatMap(([file, bytes]) => {
      const chapter = /^(.*)\/stills\/L\d+\.png$/.exec(file)?.[1];
      return chapter == null ? [] : [[`${chapter}.png`, bytes] as const];
    }),
  );
  const folder = path.join(fixtures, "m-gallery/stills");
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

test("build writes the site, its metadata and the thumbnails", { tags: ["program"], timeout: 30_000 }, async () => {
  await using good = await repository("good");
  const built = await good.run(buildArgs(good.out), "");
  expect([built.code, built.stderr]).toEqual([0, ""]);
  // A server reads the progress on stdout. A slow computer adds lines to it.
  expect(built.stdout).toMatch(
    /^loading the repository\n[^]*\nchecking 1\/1 two-columns\n[^]*\ntwo-columns: 0 errors, .*\n[^]*\n<out>\/site: 1 video, \d+ files, \d+ kB\n$/,
  );
  const written = [...built.files.keys()].filter((file) => file.startsWith("site/"));
  expect(built.stdout).toContain(` ${String(written.length)} files, `);
  // The names without their hashes. The files of the player are those of its own build.
  const names = new Set([...built.files.keys()].map((file) => file.replaceAll(/-[0-9a-f]{8}(?=\.)/g, "-<hash>")));
  expect([...names].filter((file) => !file.startsWith("site/aula-npm/")).toSorted()).toMatchInlineSnapshot(`
    [
      "aula-build.json",
      "site/llms.txt",
      "site/site-<hash>.json",
      "site/two-columns/page-<hash>.json",
      "site/two-columns/site-<hash>.json",
      "thumbnails/two-columns.png",
    ]
  `);
  // The pages of a host play files: the site has the sampler, and no file of the voice.
  expect([...names]).toEqual(
    expect.arrayContaining([
      "site/aula-npm/assets/sampler-<hash>.wasm",
      "site/aula-npm/third-party-licenses-<hash>.md",
    ]),
  );
  const live = await liveFiles();
  expect(live.filter((file) => built.files.has(`site/${file}`))).toEqual([]);
  expect(JSON.parse(String(built.files.get("aula-build.json")))).toMatchObject({
    aula: version,
    result: "built",
    times: { check: expect.any(Number), site: expect.any(Number) },
    videos: [
      {
        id: "two-columns",
        title: "Two Columns",
        chapters: 1,
        page: expect.stringMatching(/^two-columns\/page-[0-9a-f]{8}\.json$/),
        narrator: "aula/george",
        thumbnail: path.join(good.out, "thumbnails/two-columns.png"),
      },
    ],
  });

  await using broken = await repository("broken");
  const failed = await broken.run(buildArgs(broken.out), "");
  expect([failed.code, failed.stderr, [...failed.files.keys()]]).toEqual([0, "", ["aula-build.json"]]);
  expect(JSON.parse(String(failed.files.get("aula-build.json")))).toMatchObject({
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
    "aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en", warningsAreErrors: true }),
    "theme.ts": `const pace = {
  summary: "A test rule.",
  options: {},
  create: () => ({ chapter: (_chapter: unknown, report: (finding: { message: string; hint: string }) => void) => report({ message: "the chapter is slow", hint: "say less" }) }),
};
export default { rules: { "test-pace": pace } };
`,
  });
  const strict = await good.run(buildArgs(good.out), "");
  expect(JSON.parse(String(strict.files.get("aula-build.json")))).toMatchObject({
    result: "failed",
    errors: [{ video: "two-columns", chapterNumber: 1, message: "the chapter is slow", fix: "say less" }],
    warnings: [],
  });
});

test(
  "a repository with an older aula gets the notice of the latest version",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using good = await repository("good");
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
