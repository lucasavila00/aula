// The drawings that the asset cache keeps (`aula-draw/`): a build with them writes the same files as a build with none, and an
// edit draws only the chapters that it changes.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { aulaJson, ONE } from "../aula-json.ts";
import { aula, cachesWith, type Ran, ROOT, temporary, writeFiles } from "./run.ts";
import { CHAPTER, NO_THEME, thumbnailWith } from "./written.ts";

const newCache = await cachesWith("en");

const PATH = process.env["PATH"] ?? "";

/** Random numbers that `seed` gives (mulberry32): each call gives a whole number less than `below`. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

/** What a chapter can use: the imports in the head of its module, and a move. */
const SOURCES = {
  // `side.ts` gets the number from another module.
  kit: ['import { side } from "../kit/side.ts";', "s.play(m.FadeIn(m.Square({ sideLength: side })));"],
  data: [
    'import data from "../data.json" with { type: "json" };',
    "s.play(m.FadeIn(m.Circle({ radius: data.radius })));",
  ],
  picture: ['import photo from "../photo.png";', "s.play(m.FadeIn(m.Image(photo, { height: 2 })));"],
  package: ['import { turn } from "a-kit";', "s.play(m.FadeIn(m.Square().rotate(turn)));"],
  clip: ['import tone from "../tone.wav";', ""],
} as const;
type Source = keyof typeof SOURCES;
const ALL: readonly Source[] = ["kit", "data", "picture", "package", "clip"];

interface Chapter {
  readonly name: string;
  readonly uses: readonly Source[];
  sentence: string;
}

interface Video {
  readonly id: string;
  title: string;
  /** The version of its own theme. 0: it has none. */
  theme: number;
  readonly chapters: Chapter[];
}

/** A project, as the versions of what its files have. */
interface Project {
  readonly versions: Record<Source | "theme" | "font", number>;
  videos: Video[];
}

/** A WAV file with a tone of one second, or of more in a later version. */
function wav(version: number): Buffer {
  const samples = 24_000 + 4_800 * version;
  const file = Buffer.alloc(44 + 2 * samples);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + 2 * samples, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(24_000, 24);
  file.writeUInt32LE(48_000, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(2 * samples, 40);
  for (let at = 0; at < samples; at += 1) file.writeInt16LE(Math.round(8_000 * Math.sin(at / 9)), 44 + 2 * at);
  return file;
}

const chapterText = ({ name, uses, sentence }: Chapter): string => `${uses.map((use) => SOURCES[use][0]).join("\n")}
import { AulaChapter, embed, m, paragraph, say, show } from "@beff/aula";
export const used = embed;
export default AulaChapter({
  id: "${name}",
  heading: say\`A part\`,
  metaphor: "shapes",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say\`${sentence}\`,
    show\`the shapes fade in\`\`25%\`((s) => {
      console.log("the moves of ${name}");
      s.warn("test-warning", "a warning of ${name}");
      s.play(m.FadeIn(m.Text("A text")));
      ${uses.map((use) => SOURCES[use][1]).join("\n      ")}
    }),
    ${uses.includes("clip") ? "embed`a tone plays`(tone)," : ""}
  ],
});
`;

const themeText = (version: number, font: string): string =>
  `${font}export default { picture: { ${font === "" ? "accent" : 'bodyFont: "Own", fonts: [{ family: "Own", file: own }], ink'}: "#ffff${(16 + version).toString(16)}" } };\n`;

const bytesOf = (file: string): Promise<Buffer> => fs.readFile(path.join(ROOT, "fixtures", file));
const REGULAR = await bytesOf("video-fonts/fonts/NotoSerif-Regular.ttf");
const BOLD = await bytesOf("video-fonts/fonts/NotoSerif-Bold.ttf");
const PHOTO = await bytesOf("image-scene/pictures/photo.png");
const GREEN = await bytesOf("embed-clip/samples/tone.png");

/** The text of the `aula.json` of `videos`, with one value on each line. */
const jsonOf = (videos: readonly Video[]): string => {
  const listed = videos.map(({ id, title, theme, chapters }) => [
    id,
    {
      title,
      ...(theme === 0 ? {} : { theme: `${id}/theme.ts` }),
      thumbnail: "thumbnail.ts",
      chapters: chapters.map(({ name }) => `${id}/${name}.ts`),
    },
  ]);
  return JSON.stringify(JSON.parse(aulaJson(Object.fromEntries(listed), {})), null, 2);
};

const filesOf = ({ versions, videos }: Project): Record<string, string | Buffer> => ({
  "aula.json": jsonOf(videos),
  "theme.ts": themeText(versions.theme, 'import own from "./own.ttf";\n'),
  "own.ttf": versions.font === 0 ? REGULAR : BOLD,
  "thumbnail.ts": thumbnailWith(""),
  "kit/side.ts": 'export { side } from "./number.ts";\n',
  "kit/number.ts": `export const side = ${String(1 + versions.kit / 8)};\n`,
  "data.json": JSON.stringify({ radius: 1 + versions.data / 8 }),
  "photo.png": versions.picture === 0 ? PHOTO : GREEN,
  "tone.wav": wav(versions.clip),
  "node_modules/a-kit/package.json": '{ "name": "a-kit", "type": "module", "exports": "./index.js" }',
  "node_modules/a-kit/index.js": `export const turn = ${String(versions.package / 8)};\n`,
  "node_modules/a-kit/index.d.ts": "export declare const turn: number;\n",
  ...Object.fromEntries(
    videos.flatMap(({ id, theme, chapters }) => [
      [`${id}/theme.ts`, themeText(theme, "")],
      ...chapters.map((chapter) => [`${id}/${chapter.name}.ts`, chapterText(chapter)]),
    ]),
  ),
});

/** A text for each drawing of `project`: it has all that decides the drawing. */
function drawingsOf({ versions, videos }: Project): string[] {
  const lines = jsonOf(videos).split("\n");
  return videos.flatMap(({ id, title, theme, chapters }) => {
    const themes = [versions.theme, versions.font, theme === 0 ? null : [id, theme]];
    const line = lines.findIndex((text) => text.includes(JSON.stringify(title)));
    return [
      JSON.stringify([themes, chapters.length, title, line]),
      ...chapters.map(({ name, uses, sentence }, at) => {
        const used = uses.map((use) => versions[use]);
        return JSON.stringify([themes, chapters.length, id, name, at, sentence, used]);
      }),
    ];
  });
}

test(
  "after edits, a build with the kept drawings gives the files of a build with none, and draws only what changed",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    const seed = Number(process.env["AULA_SEED"] ?? Math.floor(Math.random() * 2 ** 31));
    const random = randomFrom(seed);
    const newChapter = (name: string): Chapter => ({
      name,
      uses: ALL.filter(() => random(2) === 0),
      sentence: "Some shapes fade in.",
    });
    const newVideo = (id: string): Video => ({
      id,
      title: `The video ${id}`,
      theme: random(2),
      chapters: Array.from({ length: 1 + random(2) }, (_, at) => newChapter(`part-${String(at)}`)),
    });
    const project: Project = {
      versions: { kit: 0, data: 0, picture: 0, package: 0, clip: 0, theme: 0, font: 0 },
      videos: [newVideo("a"), newVideo("b")],
    };
    const anyVideo = (): Video => project.videos[random(project.videos.length)] ?? newVideo("z");
    const anyChapter = (): Chapter => {
      const { chapters } = anyVideo();
      return chapters[random(chapters.length)] ?? newChapter("none");
    };
    const change = (what: keyof Project["versions"]) => () => {
      project.versions[what] += 1;
    };
    const edits: [string, () => void][] = [
      ["the kit", change("kit")],
      ["the data", change("data")],
      ["the picture", change("picture")],
      ["the package", change("package")],
      ["the clip", change("clip")],
      ["the theme", change("theme")],
      ["the font", change("font")],
      ["the theme of a video", () => void (anyVideo().theme += 1)],
      ["a sentence", () => void (anyChapter().sentence = "All of the shapes fade in now.")],
      ["a title", () => void (anyVideo().title = "Another title")],
      ["a new video", () => void project.videos.splice(random(3), 0, newVideo("d"))],
      ["a new chapter", () => void anyVideo().chapters.push(newChapter("last"))],
      ["the order of the videos", () => void (project.videos = project.videos.toReversed())],
    ];

    await using temp = await temporary();
    const cwd = temp.at("project");
    const cache = await newCache(temp.at("cache"));
    const empty = await newCache(temp.at("empty"));
    for (const folder of ["aula-speech", "aula-measured"]) {
      await fs.mkdir(path.join(cache, folder));
      await fs.symlink(path.join(cache, folder), path.join(empty, folder));
    }
    const build = async (AULA_CACHE: string): Promise<Ran> => {
      const out = temp.at("out");
      return await aula(["build", path.join(out, "site")], { cwd, out, input: "", env: { AULA_CACHE, PATH } });
    };
    const drawn = new Set<string>();
    // The second build comes after no edit. Each other one comes after some of the edits, in a random order.
    const rounds: (typeof edits)[] = [[], []];
    while (edits.length > 0) rounds.push(Array.from({ length: 5 }, () => edits.splice(random(edits.length), 1)).flat());
    const done: string[] = [];
    for (const round of rounds) {
      for (const [, edit] of round) edit();
      done.push(round.map(([name]) => name).join(" and "));
      const says = `AULA_SEED=${String(seed)}, after the edits: ${done.join("; ")}`;
      for (const [file, bytes] of Object.entries(filesOf(project))) {
        await fs.mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
        await fs.writeFile(path.join(cwd, file), bytes);
      }
      const kept = await build(cache);
      for (const drawing of drawingsOf(project)) drawn.add(drawing);
      const drawings = await fs.readdir(path.join(cache, "aula-draw"));
      await fs.rm(path.join(empty, "aula-draw"), { recursive: true, force: true });
      const made = await build(empty);
      const differ = [...made.files].filter(([file, bytes]) => kept.files.get(file)?.equals(bytes) !== true);
      // `stdout` has the warnings and the lines of `console.log` of each chapter. `says` has the seed of a failed test.
      const { code, stdout, stderr } = kept;
      const files = [...kept.files.keys()];
      expect({
        says,
        code,
        stderr,
        stdout,
        files,
        differ: differ.map(([file]) => file),
        drawn: drawings.length,
      }).toEqual({
        says,
        code: 0,
        stderr: "",
        stdout: made.stdout,
        files: [...made.files.keys()],
        differ: [],
        drawn: drawn.size,
      });
    }
  },
);

/** A project of one video with one short chapter. */
const SQUARE = {
  "aula.json": aulaJson(ONE, {}),
  "theme.ts": NO_THEME,
  "thumbnail.ts": thumbnailWith(""),
  "chapter.ts": CHAPTER,
};

test(
  "aula export after a build with prebuilt voices speaks nothing and draws nothing",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("project");
    await fs.mkdir(cwd);
    await writeFiles(cwd, SQUARE);
    const cache = await newCache(temp.at("cache"));
    const out = temp.at("out");
    const run = async (...args: string[]) => {
      const { code, stderr } = await aula(args, { cwd, out, input: "", env: { AULA_CACHE: cache, PATH } });
      expect([code, stderr]).toEqual([0, ""]);
      const folders = ["aula-speech", "aula-draw"].map((folder) => fs.readdir(path.join(cache, folder)));
      return await Promise.all(folders);
    };
    const [speech, drawings] = await run("build", path.join(out, "site"), "--prebuilt");
    // The title card and one chapter.
    expect([speech?.length, drawings?.length]).toEqual([3, 2]);
    expect(await run("export", path.join(out, "a.mp4"), "--video", "one", "--fps", "30")).toEqual([speech, drawings]);
  },
);

test(
  "aula check keeps no drawing, and a build does not keep the drawing of a chapter with an error",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("project");
    const cache = await newCache(temp.at("cache"));
    const out = temp.at("out");
    const run = async (...args: string[]) => {
      const { code } = await aula(args, { cwd, out, input: "", env: { AULA_CACHE: cache, PATH } });
      const folders = await fs.readdir(cache);
      return { code, drawings: folders.includes("aula-draw") ? await fs.readdir(path.join(cache, "aula-draw")) : [] };
    };
    await fs.mkdir(cwd);
    await writeFiles(cwd, SQUARE);
    expect(await run("check")).toEqual({ code: 0, drawings: [] });
    const site = path.join(out, "site");
    await writeFiles(cwd, { "chapter.ts": CHAPTER.replace("s.warn(", 'throw new Error("no square");\n      s.warn(') });
    const failed = await run("build", site);
    expect(failed.code).toBe(1);
    await writeFiles(cwd, { "chapter.ts": CHAPTER });
    const passed = await run("build", site);
    // The title card and the chapter. The title card can be there from the build that failed.
    expect([passed.code, passed.drawings.length]).toEqual([0, 2]);
    expect(failed.drawings.length).toBeLessThan(2);
  },
);
