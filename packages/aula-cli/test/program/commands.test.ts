// The files that the aula program writes and reads: `preview`, `build`, `tokens` and the notice of a new
// version. The program runs with no other program on its PATH. short-output.test.ts has the text of `check` and
// `timeline`, and snapshot.test.ts has `diff`.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { decodePng, diff } from "../png.ts";
import { aula, NO_PROGRAMS, ROOT, ROUNDING, repositoryIn, temporary, writeFiles } from "./run.ts";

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

/** The names of the first `count` motion stills. */
const times = (count: number): `${string}.png`[] =>
  Array.from({ length: count }, (_, i): `${string}.png` => `t${(i / 2).toFixed(1).padStart(5, "0")}s.png`);

/** `aula build` with each file that it can write in the folder `out`. */
const buildArgs = (out: string): string[] => [
  "build",
  path.join(out, "site"),
  "--json-metadata",
  path.join(out, "aula-build.json"),
  "--thumbnails",
  path.join(out, "thumbnails"),
];

test("preview writes the pictures of each chapter", { tags: ["program"], timeout: 120_000 }, async () => {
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
      ...["sheet-00.png", "sheet-01.png", ...times(24)].map((name) => `${chapter}/motion/${name}`),
      ...["L0024.png", "L0029.png", "L0036.png", "sheet-00.png"].map((name) => `${chapter}/stills/${name}`),
      "thumbnail.png",
      ...["sheet-00.png", ...times(6)].map((name) => `title/motion/${name}`),
      ...["sheet-00.png", "title.png"].map((name) => `title/stills/${name}`),
    ].toSorted(),
  );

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
  26:24 error[asset-file]: video two-columns, chapter 1: m.Image: "photo.png" is cut short: it is not a complete PNG file
two-columns: 1 errors, 0 warnings, 0 open moves, 0 notes
`,
    stderr: "",
    files: new Map(),
  });
});

// #861: a transform of a group of many objects into a path of many points stored the outline of each object
// on each frame of the move, and the preview stopped. The fixture changes 301 lines into one polyline of 600
// points over 6 s, then the same lines into 257 lines.
test(
  "preview draws 301 lines that become a polyline of 600 points",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using temp = await temporary();
    const out = temp.at("out");
    const cwd = path.join(ROOT, "packages/aula-cli/test/fixtures/large-morph");
    const drawn = await aula(["preview", out, "1"], { cwd, out, input: "", env: NO_PROGRAMS });
    expect(drawn).toMatchObject({ code: 0, stderr: "" });
    const sheets = ["stills/sheet-00.png", "motion/sheet-00.png", "motion/sheet-01.png", "motion/sheet-02.png"];
    expect([...drawn.files.keys()]).toEqual(expect.arrayContaining(sheets.map((file) => `lines-into-a-wave/${file}`)));
  },
);

// Each chapter of fixtures/m-gallery draws one area of `m` and has one still, and `stills/` has its picture.
// After an intended change, run `pnpm aula preview <out> --video m-gallery --no-guides` in fixtures/ and
// copy `<out>/<chapter>/stills/L*.png` to `m-gallery/stills/<chapter>.png`.
test("preview draws the stills of m-gallery", { tags: ["program"], timeout: 300_000 }, async () => {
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

test("build writes the site, its metadata and the thumbnails", { tags: ["program"], timeout: 120_000 }, async () => {
  await using good = await repository("good");
  const built = await good.run(buildArgs(good.out), "");
  expect([built.code, built.stderr]).toEqual([0, ""]);
  expect(built.stdout).toMatch(/^two-columns: 0 errors, .*\n<out>\/site: 1 videos, 0 files, \d+ kB\n$/);
  // The names without their hashes. The files of the player are those of its own build.
  const names = new Set([...built.files.keys()].map((file) => file.replaceAll(/-[0-9a-f]{8}(?=\.)/g, "-<hash>")));
  expect([...names].filter((file) => !file.startsWith("site/aula-npm/")).toSorted()).toMatchInlineSnapshot(`
    [
      "aula-build.json",
      "site/llms.txt",
      "site/site-<hash>.json",
      "site/two-columns/article/index.html",
      "site/two-columns/aula-bundle-<hash>.json",
      "site/two-columns/code/aula-entry-<hash>.js",
      "site/two-columns/code/aula-entry.js-<hash>.map",
      "site/two-columns/code/aula-provide-beff-aula-<hash>.js",
      "site/two-columns/code/aula-provide-beff-aula-method-<hash>.js",
      "site/two-columns/code/chunk-<hash>.js",
      "site/two-columns/code/chunk.js-<hash>.map",
      "site/two-columns/index.html",
      "site/two-columns/script-<hash>.json",
      "site/two-columns/site-<hash>.json",
      "site/two-columns/slides/index.html",
      "thumbnails/two-columns.png",
    ]
  `);
  expect([...names]).toEqual(
    expect.arrayContaining([
      "site/aula-npm/assets/aula.core-<hash>.wasm",
      "site/aula-npm/third-party-licenses-<hash>.md",
    ]),
  );
  expect(JSON.parse(String(built.files.get("aula-build.json")))).toMatchObject({
    aula: version,
    result: "built",
    times: { check: expect.any(Number), site: expect.any(Number) },
    videos: [
      {
        id: "two-columns",
        title: "Two Columns",
        chapters: 1,
        page: "two-columns/",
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
  { tags: ["program"], timeout: 120_000 },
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
  "tokens of a chapter gives the phonemes of each say, with its pronounce words and the lexicon of the video",
  { tags: ["program"], timeout: 120_000 },
  async () => {
    await using good = await repository("good");
    const tokens = async (...args: string[]) => {
      const fixtures = ["--repository", path.relative(good.cwd, path.join(ROOT, "fixtures"))];
      const { code, stdout, stderr } = await good.run(["tokens", ...args, ...fixtures], "");
      expect([code, stderr]).toEqual([0, ""]);
      return stdout
        .trimEnd()
        .split("\n")
        .map((line) => {
          const { file, line: number, text, phonemes } = JSON.parse(line);
          return `${path.basename(file)}:${number} ${text} /${phonemes}/`;
        });
    };
    const chapter = await tokens("--video", "video-lexicon", "1");
    expect(chapter).toMatchInlineSnapshot(`
      [
        "one-reading.ts:5 How a Mobject is read. /hˈaʊ ə ˈɛm ˈɒbʤɛkt ɪz ɹˈɛd./",
        "one-reading.ts:13 Aula calls a thing on the screen a Mobject. /ˈaʊlə kˈɔːlz ə θˈɪŋ ɒn ðə skɹˈiːn ə ˈɛm ˈɒbʤɛkt./",
        "one-reading.ts:17 Aula's narrator reads every Mobject alike. /ˈaʊləz nəɹˈeɪtə ɹˈiːdz ˈɛvəɹi ˈɛm ˈɒbʤɛkt əlˈaɪk./",
        "one-reading.ts:22 GB is Great Britain. Pronounce comes first, and here the file is 4 GB. /ɡɹˈeɪt bɹˈɪtən ɪz ɡɹˈeɪt bɹˈɪtən. pɹənˈaʊns kˈʌmz fˈɜːst, ənd hˈɪə ðə fˈaɪl ɪz fˈɔː ɡˈɪɡəbˌaɪts./",
      ]
    `);
    expect(await tokens("--video", "video-lexicon", "0", "1:27")).toMatchInlineSnapshot(`
      [
        "index.ts:7 The lexicon of aula, read aloud. /ðə lˈɛksɪkɒn əv ˈaʊlə, ɹˈɛd əlˈaʊd./",
        "one-reading.ts:22 GB is Great Britain. Pronounce comes first, and here the file is 4 GB. /ɡɹˈeɪt bɹˈɪtən ɪz ɡɹˈeɪt bɹˈɪtən. pɹənˈaʊns kˈʌmz fˈɜːst, ənd hˈɪə ðə fˈaɪl ɪz fˈɔː ɡˈɪɡəbˌaɪts./",
      ]
    `);
  },
);

test("tokens reads its texts from stdin", { tags: ["program"], timeout: 120_000 }, async () => {
  await using good = await repository("good");
  const { code, stdout } = await good.run(["tokens", "--language", "en"], '{"id":"a","text":"It costs $3.50."}\n');
  expect(code).toBe(0);
  expect(JSON.parse(stdout)).toMatchObject({
    id: "a",
    batches: [{ phonemes: "ɪt kˈɒsts θɹˈiː dˈɒləz ənd fˈɪfti sˈɛnts.", ids: expect.arrayContaining([102, 62]) }],
  });
});
