// The checks, the drawings and the final sounds that the asset cache keeps: a build with them writes the same
// files as a build with none, and an edit runs the code of only the chapters that it changes.
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { aulaJson, ONE } from "../support/aula-json.ts";
import { aula, cachesWith, type Ran, startAula, temporary, writeFiles } from "../support/run.ts";
import { AULA } from "../support/program.ts";
import { CHAPTER, NO_THEME, thumbnailWith } from "../support/written.ts";

const newCache = await cachesWith("en");

const PATH = process.env["PATH"] ?? "";

/** The folders of what aula makes of a chapter, after its speech. */
const KEPT = ["aula-check", "aula-draw", "aula-mix"];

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

/** What a chapter can use: the imports in the head of its module, and an animation. */
const SOURCES = {
  // `side.ts` gets the number from another module.
  kit: ['import { side } from "../kit/side.ts";', "m.FadeIn(m.Square({ sideLength: side }))"],
  data: ['import data from "../data.json" with { type: "json" };', "m.FadeIn(m.Circle({ radius: data.radius }))"],
  picture: ['import photo from "../photo.png";', "m.FadeIn(m.Image(photo, { height: 2 }))"],
  package: ['import { turn } from "a-kit";', "m.FadeIn(m.Square().rotate(turn))"],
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
  readonly localId: string;
  title: string;
  /** The version of its own theme. 0: it has none. */
  theme: number;
  /** Whether it has music. All videos have the same music: a new seed is a new download. */
  music: boolean;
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
      s.play(${['m.FadeIn(m.Text("A text"))', ...uses.map((use) => SOURCES[use][1])].filter(Boolean).join(", ")});
    }),
    ${uses.includes("clip") ? "embed`a tone plays`(tone)," : ""}
  ],
});
`;

const themeText = (version: number, font: string): string =>
  `${font}export default { picture: { ${font === "" ? "accent" : 'bodyFont: "Own", fonts: [{ family: "Own", file: own }], ink'}: "#ffff${(16 + version).toString(16)}" } };\n`;

const bytesOf = (file: string): Promise<Buffer> => fs.readFile(new URL(file));
const REGULAR = await bytesOf(import.meta.resolve("fixture-videos/video-fonts/fonts/NotoSerif-Regular.ttf"));
const BOLD = await bytesOf(import.meta.resolve("fixture-videos/video-fonts/fonts/NotoSerif-Bold.ttf"));
const PHOTO = await bytesOf(import.meta.resolve("fixture-videos/image-scene/pictures/photo.png"));
const GREEN = await bytesOf(import.meta.resolve("fixture-videos/embed-clip/samples/tone.png"));

/** The text of the `aula.json` of `videos`, with one value on each line. */
const jsonOf = (videos: readonly Video[]): string => {
  const listed = videos.map(({ localId, title, theme, music, chapters }) => [
    localId,
    {
      title,
      music: music ? { seed: "warm-field" } : null,
      ...(theme === 0 ? {} : { theme: `${localId}/theme.ts` }),
      thumbnail: "thumbnail.ts",
      chapters: chapters.map(({ name }) => `${localId}/${name}.ts`),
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
    videos.flatMap(({ localId, theme, chapters }) => [
      [`${localId}/theme.ts`, themeText(theme, "")],
      ...chapters.map((chapter) => [`${localId}/${chapter.name}.ts`, chapterText(chapter)]),
    ]),
  ),
});

/** A text for each file of `project` in each folder of `KEPT`: it has all that decides the file. */
function keptOf({ versions, videos }: Project): string[][] {
  const lines = jsonOf(videos).split("\n");
  const of = videos.map(({ localId, title, theme, music, chapters }) => {
    const themes = [versions.theme, versions.font, theme === 0 ? null : [localId, theme], chapters.length];
    const line = lines.findIndex((text) => text.includes(JSON.stringify(title)));
    const card = JSON.stringify([themes, title, line]);
    const slides = JSON.stringify([themes, chapters.map(({ sentence }) => sentence)]);
    const own = chapters.map(({ name, uses, sentence }, at) => {
      const used = uses.map((use) => versions[use]);
      return JSON.stringify([themes, localId, name, at, sentence, used]);
    });
    const checks = [card, ...own].flatMap((text) => [`read ${text}`, `order ${text}`, text]);
    // The script of the title and of each chapter, with the places of its texts. Then the time of each sentence.
    const scripts = chapters.map(({ name, uses, sentence }) => JSON.stringify([localId, name, uses.length, sentence]));
    const sentences = [title, "A part", ...chapters.map(({ sentence }) => sentence)];
    checks.push(JSON.stringify([title, line]), ...scripts, ...sentences.map((text) => `time ${text}`));
    // A picture, a colour or a font changes no sound: all the animations of a chapter play at the same time.
    const mixes = chapters.map(({ uses, sentence }, at) =>
      JSON.stringify([music, at, chapters.length, sentence, uses.includes("clip") && versions.clip]),
    );
    return [checks, [card, slides, ...own], [JSON.stringify([music, title, chapters.length]), ...mixes]];
  });
  return KEPT.map((_, folder) => of.flatMap((one) => one[folder] ?? []));
}

test(
  "after edits, a build with the kept chapters gives the files of a build with none, and runs only what changed",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    const seed = Number(process.env["AULA_SEED"] ?? Math.floor(Math.random() * 2 ** 31));
    const random = randomFrom(seed);
    const newChapter = (name: string): Chapter => ({
      name,
      uses: ALL.filter(() => random(2) === 0),
      sentence: "Some shapes fade in.",
    });
    const newVideo = (localId: string): Video => ({
      localId,
      title: `The video ${localId}`,
      theme: random(2),
      // Only one video has music: to mix the music takes more than half of the time of a build.
      music: localId === "a",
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
    const noMusic: (typeof edits)[number] = [
      "the music",
      () => {
        for (const video of project.videos) video.music = false;
      },
    ];

    await using temp = await temporary();
    const cwd = temp.at("project");
    const cache = await newCache(temp.at("cache"));
    const empty = await newCache(temp.at("empty"));
    await fs.mkdir(path.join(cache, "aula-speech"));
    await fs.symlink(path.join(cache, "aula-speech"), path.join(empty, "aula-speech"));
    const build = async (AULA_CACHE: string): Promise<Ran> => {
      const out = `${AULA_CACHE}-out`;
      return await aula(["build", path.join(out, "site"), "--prebuilt"], {
        cwd,
        out,
        input: "",
        env: { AULA_CACHE, PATH },
      });
    };
    const made = KEPT.map(() => new Set<string>());
    // The first round has no edit. Each other one has some of the edits, in a random order. The music goes away in the
    // last round: until then, each edit is in a project with music.
    const rounds: (typeof edits)[] = [[]];
    while (edits.length > 0) rounds.push(Array.from({ length: 7 }, () => edits.splice(random(edits.length), 1)).flat());
    const last = rounds.at(-1) ?? [];
    last.splice(random(last.length + 1), 0, noMusic);
    const done: string[] = [];
    for (const round of rounds) {
      for (const [, edit] of round) edit();
      done.push(round.map(([name]) => name).join(" and "));
      const says = `AULA_SEED=${String(seed)}, after the edits: ${done.join("; ")}`;
      for (const [file, bytes] of Object.entries(filesOf(project))) {
        await fs.mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
        await fs.writeFile(path.join(cwd, file), bytes);
      }
      for (const folder of KEPT) await fs.rm(path.join(empty, folder), { recursive: true, force: true });
      // With no edit, the first build of the project is the one with none. After edits, the two builds run at the same
      // time: each one with music decodes all the music, on one core.
      const [fresh, kept] =
        round.length === 0 ? [await build(cache), await build(cache)] : await Promise.all([build(empty), build(cache)]);
      for (const [folder, files] of keptOf(project).entries()) for (const one of files) made[folder]?.add(one);
      const counts = KEPT.map(async (folder) => (await fs.readdir(path.join(cache, folder))).length);
      const counted = await Promise.all(counts);
      const differ = [...fresh.files].filter(([file, bytes]) => kept.files.get(file)?.equals(bytes) !== true);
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
        counted,
      }).toEqual({
        says,
        code: 0,
        stderr: "",
        stdout: fresh.stdout,
        files: [...fresh.files.keys()],
        differ: [],
        counted: made.map(({ size }) => size),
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
  "aula export after a build with prebuilt voices speaks, draws and mixes nothing",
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
      const folders = ["aula-speech", ...KEPT].map((folder) => fs.readdir(path.join(cache, folder)));
      return await Promise.all(folders);
    };
    const built = await run("build", path.join(out, "site"), "--prebuilt");
    // The speech. The checks of the intro and of one chapter, their two scripts, and the times of three sentences. Their drawings, and that of the texts of the slides. Their sounds.
    expect(built.map((files) => files.length)).toEqual([3, 11, 3, 2]);
    const size = ["--resolution", "720", "--fps", "30"];
    expect(await run("export", path.join(out, "a.mp4"), "--video", "one", ...size)).toEqual(built);
  },
);

// Only a terminal gets the number of the spoken sentences. `script` gives the program one, and the one of macOS has other
// arguments.
test.runIf(process.platform === "linux")(
  "each build speaks only the sentences that no other one spoke, and none for a new pause",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("project");
    await fs.mkdir(cwd);
    // The title and the heading are one sentence each, and the paragraph has four.
    const four = ["It has four sides.", "Each side is straight.", "All of them are equal.", "So it is a square."].join(
      "`, say`",
    );
    const says = (text: string, pause: number) =>
      writeFiles(cwd, {
        ...SQUARE,
        "theme.ts": `export default { narration: { sentencePauseSeconds: ${String(pause)} } };\n`,
        "chapter.ts": CHAPTER.replace("Vello draws a square.", text),
      });
    const cache = await newCache(temp.at("cache"));
    const out = temp.at("out");
    const env = { AULA_CACHE: cache, PATH };
    const script = (options: string) => ["-qec", `${AULA} build ${path.join(out, "site")}${options}`, "/dev/null"];
    /** Builds the site: the sentences that it spoke, and those that it had to speak. */
    const build = async (options: string) => {
      const { code, stdout } = await aula(script(options), { cwd, out, input: "", env, program: "script" });
      const [, spoken, all] = [...stdout.matchAll(/spoke (\d+)\/(\d+) sentences/g)].at(-1) ?? [];
      return { code, spoken: Number(spoken), all: Number(all) };
    };
    await says(four, 1);
    // Three sentences are spoken, so one or more of them is of the paragraph, and the paragraph is not complete.
    const stopped = await startAula(script(""), { cwd, env, text: "spoke 3/6 sentences", program: "script" });
    stopped.child.kill("SIGKILL");
    await stopped.ended();
    const rest = await build("");
    expect(rest).toEqual({ code: 0, spoken: rest.all, all: rest.all });
    expect(rest.all).toBeLessThanOrEqual(3);

    const changed = four.replace("straight", "short");
    await says(changed, 1);
    expect(await build("")).toEqual({ code: 0, spoken: 1, all: 1 });
    await says(changed, 2.5);
    expect(await build("")).toEqual({ code: 0, spoken: 0, all: 0 });

    // The measures have no sound, so the first build with prebuilt voices speaks. A plain build measures its sound.
    expect(await build(" --prebuilt")).toEqual({ code: 0, spoken: 6, all: 6 });
    expect((await fs.readdir(path.join(cache, "aula-speech"))).length).toBe(6);
    const measured = path.join(cache, "aula-measured");
    const names = async () => (await fs.readdir(measured)).toSorted();
    const before = new Map(
      await Promise.all(
        (await names()).map(async (name) => [name, await fs.readFile(path.join(measured, name))] as const),
      ),
    );
    await fs.rm(measured, { recursive: true });
    expect(await build("")).toEqual({ code: 0, spoken: 0, all: 0 });
    // The measures of a stored sound are those of a new speech, and their files have the names of the sounds.
    expect(await names()).toEqual((await fs.readdir(path.join(cache, "aula-speech"))).toSorted());
    for (const name of await names()) expect(await fs.readFile(path.join(measured, name))).toEqual(before.get(name));
  },
);

test(
  "only a command on the whole project keeps what the code of its chapters gave, and an error is not kept",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using temp = await temporary();
    const cwd = temp.at("project");
    const cache = await newCache(temp.at("cache"));
    const out = temp.at("out");
    /** Runs the command: its code, its text, and the number of the files in each folder of `KEPT`. */
    const run = async (...args: string[]) => {
      const { code, stdout } = await aula(args, { cwd, out, input: "", env: { AULA_CACHE: cache, PATH } });
      const folders = await fs.readdir(cache);
      const counts = KEPT.map(async (one) =>
        folders.includes(one) ? (await fs.readdir(path.join(cache, one))).length : 0,
      );
      return { code, stdout, counted: await Promise.all(counts) };
    };
    await fs.mkdir(cwd);
    const wrong = CHAPTER.replace("s.warn(", 'throw new Error("no square");\n      s.warn(');
    await writeFiles(cwd, { ...SQUARE, "chapter.ts": wrong });
    const site = path.join(out, "site");
    // The build can draw the intro and predict times before the error.
    const some: unknown = expect.any(Number);
    expect(await run("build", site)).toMatchObject({ code: 1, counted: [some, some, 0] });
    await writeFiles(cwd, { "chapter.ts": CHAPTER });
    // The read of the two chapters and the intro in order, from the build. Then two scripts and the times of three sentences.
    expect(await run("check", "--video", "one")).toMatchObject({ code: 0, counted: [8, some, 0] });
    // The script of the intro with no text: this command does not read it.
    expect(await run("check", "1", "--video", "one")).toMatchObject({ code: 0, counted: [9, some, 0] });
    // The three steps of the chapter, and the drawing of the intro.
    const checked = await run("check");
    expect(checked).toMatchObject({ code: 0, counted: [13, some, 0] });
    expect(await run("check")).toEqual(checked);
    expect(await run("build", site)).toMatchObject({ code: 0, counted: [13, 3, 0] });
  },
);
