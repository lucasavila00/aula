// `aula build --prebuilt` of the aula program: the saved videos of a site, which are those of `aula build-cloud` (ADR 63).
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

import type { SiteList } from "aula-engine";
import { type ChapterSound, type PlayerVideo, type SavedScene, type VideoTimes } from "aula-engine/contract";
import type { PageData } from "aula-engine/site";
import { expect, test } from "vitest";

import { wrongHashes } from "checkout-program/hashed-names";
import { decodePng } from "checkout-program/png";
import { buildCloud, onlyVideo, startCloud } from "./cloud.ts";
import { AS_ROOT, SHORT, aula, cachesWith, NO_PROGRAMS, projectIn, temporary } from "checkout-program/run";

/** The files of the player that only a page whose browser speaks loads: the voice and its worker. */
async function liveFiles(): Promise<string[]> {
  const list = new URL(import.meta.resolve("@beff/aula-player/site/.player.json"));
  const { live }: { live: string[] } = JSON.parse(await fs.readFile(list, "utf8"));
  return live;
}

const newCache = await cachesWith("en");

const MIX = "site/aula-mix/";

/** The data of the page `page` of a site. */
const dataOf = (page: string): PageData =>
  JSON.parse(/<script id="aula-page" type="application\/json">(.*?)<\/script>/s.exec(page)?.[1] ?? "");

/** The second of the sample `sample` of a video. */
const seconds = (sample: number): number => sample / 48_000;

/** The names of the files of `saved`. */
const sceneNames = (saved: SavedScene | null | undefined): string[] =>
  saved == null ? [] : [saved.scene.name, ...saved.pictures.map(({ name }) => name)];

/** The file of `sound`: null when the browser speaks it. */
const soundFile = (sound: ChapterSound): string | null | undefined => (sound.kind === "saved" ? sound.file : null);

/** The pictures and the length of each chapter. */
const picturesOf = ({ chapters }: VideoTimes) =>
  chapters.map(({ scene, slideTexts, samples }) => ({ scene, slideTexts, samples }));

/** The names of the files of a video with the files `mix`, the times `times` and the picture `thumbnail`. */
const namesOf = ({
  mix,
  times: { chapters },
  thumbnail,
}: {
  mix: PlayerVideo;
  times: VideoTimes;
  thumbnail: string;
}): string[] => {
  const parts = chapters.flatMap((one) => [
    soundFile(one.sound),
    ...sceneNames(one.scene),
    ...sceneNames(one.slideTexts),
  ]);
  return [...new Set([thumbnail, ...Object.values(mix.times), ...sceneNames(mix.thumbnail), ...parts])].filter(
    (name) => name != null,
  );
};

/** The short video with a new asset cache, which has no speech. */
async function narrating() {
  const temp = await temporary();
  const cwd = await projectIn(temp.at("project"), "short");
  const out = temp.at("out");
  const cache = await newCache(temp.at("cache"));
  const run = (...args: string[]) => aula(args, { cwd, out, input: "", env: { AULA_CACHE: cache, ...NO_PROGRAMS } });
  return {
    at: temp.at,
    cwd,
    out,
    cache,
    run,
    /** Builds the site with its saved videos: the bytes of each saved file by its name, the names in
     * its page, the times of the video, the name of its thumbnail in the site list, and the page. */
    build: async (...options: string[]) => {
      const done = await run("build", path.join(out, "site"), ...options);
      expect([done.code, done.stderr]).toEqual([0, ""]);
      const files = new Map(
        [...done.files].flatMap(([file, bytes]) => (file.startsWith(MIX) ? [[file.slice(MIX.length), bytes]] : [])),
      );
      const page = String(done.files.get(`site/${SHORT}/index.html`));
      const saved = dataOf(page);
      const [mix] = Object.values(saved.videos);
      if (mix == null) throw new Error("the page names no saved video");
      const times: VideoTimes = JSON.parse(String(files.get(Object.values(mix.times)[0] ?? "")));
      expect([...done.files.keys()].filter((file) => file.startsWith("site/aula-speech/"))).toEqual([]);
      const listName = [...done.files.keys()].find((file) => /^site\/site-\w+\.json$/.test(file)) ?? "";
      const list: SiteList = JSON.parse(String(done.files.get(listName)));
      const thumbnail = list.playlists[0]?.videos[0]?.thumbnail.replace(/^aula-mix\//, "");
      if (thumbnail == null) throw new Error("the site list has no thumbnail");
      return { all: done.files, files, mix, saved, times, thumbnail, page };
    },
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

test(
  "the saved videos of a site are those of a host, and a build speaks only the new sentences",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await narrating();
    const { at, cache, cwd } = made;
    const first = await made.build("--prebuilt");
    expect(first.saved).toMatchObject({
      videos: {
        "one-frame-streak": {
          localId: "one-frame-streak",
          title: "One Frame Streak",
          language: "en",
          narrator: "aula/george",
          voices: [{ id: "aula/george", name: "George", locale: "en-GB", gender: "male", provider: "aula" }],
          thumbnail: first.mix.thumbnail,
          times: { "aula/george": expect.any(String) },
        },
      },
      files: "aula-mix/",
    });
    // The page names the times and the scene of the thumbnail, and the site list names its picture. The times name each
    // other file. The name of a file is the SHA-256 of its bytes.
    const { chapters } = first.times;
    expect(chapters).toHaveLength(2);
    expect([...first.files.keys()].toSorted()).toEqual(namesOf(first).toSorted());
    for (const [name, bytes] of first.files)
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(name.replace(/\.png$/, ""));
    // A sound has the samples of the timeline: this video has no music that goes on in the next chapter.
    // Its file has Opus packets of 960 samples and 240 bytes, after a pre-skip of 312 samples.
    for (const { sound, samples } of chapters)
      expect(first.files.get(soundFile(sound) ?? "")?.length).toBe(240 * Math.ceil((312 + samples) / 960));

    // `aula build-cloud` makes the same files, in a cache of its own.
    await using cloud = await startCloud();
    const hosted = await buildCloud(cloud, { cwd, out: at("out"), cache: at("hosted-cache") });
    expect([hosted.code, hosted.stderr]).toEqual([0, ""]);
    const { site, play } = onlyVideo(hosted);
    const kept = (folder: string) =>
      new Map(
        [...hosted.files].flatMap(([file, bytes]) =>
          file.startsWith(folder) ? [[file.slice(folder.length), bytes]] : [],
        ),
      );
    const files = kept("files/");
    // The player of the site and that of a host read the same.
    expect(play.player).toEqual(first.saved.videos["one-frame-streak"]);
    // The host reads the names of all the files and the starts, which are those of the times.
    expect(Object.keys(play.files).toSorted()).toEqual([...files.keys()].toSorted());
    const [title, said] = chapters;
    if (title == null || said == null) throw new Error("the times have no chapter");
    expect(play.starts).toEqual({
      "aula/george": {
        chapters: [seconds(title.samples)],
        paragraphs: [said.cues.slice(1).map(({ start }) => seconds(start))],
        end: seconds(title.samples + said.samples),
      },
    });
    expect(site).toMatchObject({
      id: "one-frame-streak",
      seconds: seconds(title.samples + said.samples),
      chapters: [{ start: seconds(title.samples) }],
    });
    // The list of the site and the host show the same PNG file of the thumbnail.
    expect(site.picture).toBe(first.thumbnail);
    expect(decodePng(files.get(first.thumbnail) ?? Buffer.of())).toMatchObject({ width: 960, height: 540 });
    expect(files).toEqual(first.files);
    // The folder has nothing else.
    expect([...kept("texts/").keys(), ...kept("plays/").keys()]).toEqual([site.text, site.play]);
    expect(hosted.files.size).toBe(files.size + 2);

    // The samples of each kept sentence become silence: a sentence that is not silent is spoken again.
    const speech = path.join(cache, "aula-speech");
    const quiet = new Map<string, Buffer>();
    for (const name of await fs.readdir(speech)) {
      const sound = await fs.readFile(path.join(speech, name));
      quiet.set(name, sound.fill(0, 12 + sound.readUInt32LE(8)));
      await fs.writeFile(path.join(speech, name), sound);
    }
    expect(quiet.size).toBe(4);
    const chapter = path.join(cwd, "a-cup-shrinks.ts");
    const text = await fs.readFile(chapter, "utf8");
    // The new sentence is longer: a scene has only frames, so with the same number of frames it stays the same file.
    await fs.writeFile(chapter, text.replace("A cup appears and waits.", "A big white cup appears and waits."));
    const next = await made.build("--prebuilt");
    // The build used the silent sentences, and spoke one more.
    for (const [name, bytes] of quiet) expect(await fs.readFile(path.join(speech, name))).toEqual(bytes);
    expect(await fs.readdir(speech)).toHaveLength(5);
    // The site has the files of this build only.
    expect([...next.files.keys()].toSorted()).toEqual(namesOf(next).toSorted());
    const changed = [Object.values(next.mix.times)[0] ?? "", next.times.chapters[1]?.scene.scene.name ?? ""];
    for (const name of changed) expect([next.files.has(name), first.files.has(name)]).toEqual([true, false]);

    // Without the option, the site has the same scenes and the same lengths, and no sound: the browser speaks. The build
    // makes no speech.
    const plain = await made.build();
    expect(await fs.readdir(speech)).toHaveLength(5);
    expect([...plain.files.keys()].toSorted()).toEqual(namesOf(plain).toSorted());
    expect(picturesOf(plain.times)).toEqual(picturesOf(next.times));
    expect(plain.times.chapters.map(({ sound }) => soundFile(sound))).toEqual([null, null]);
    // Its page loads the voice, and no code of the video.
    expect(plain.page).toContain('"live":');
    const live = await liveFiles();
    expect(live.filter((file) => !plain.all.has(`site/${file}`))).toEqual([]);
    expect(live).toContainEqual(expect.stringMatching(/\/browser-voice-[0-9a-f]{8}\.wasm$/));
    expect([...plain.all.keys()].filter((file) => /\/code\/|\/aula\.core-/.test(file))).toEqual([]);
  },
);

// The computers with an ARM processor and with macOS run this test too (program.yml and macos-test.yml).
test(
  "a build gives the same files in each folder, and the same sound on each computer",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using first = await narrating();
    await using second = await narrating();
    const { files, times } = await first.build("--prebuilt");
    expect((await second.build("--prebuilt")).files).toEqual(files);
    // The title card has only music. A change of the music, the mix or the encoder gives another name.
    const [title] = times.chapters.map(({ sound }) => soundFile(sound));
    expect(title).toBe("a0a97188936f27512437d562ef0221abac3b8c534573baf916d951a29eec06ee");
  },
);

test(
  "a prebuilt site has no engine, no code of a video, no file that makes speech and no music",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using made = await narrating();
    // Two chapters show one picture.
    const picture = await fs.readFile(new URL(import.meta.resolve("fixture-videos/image-scene/pictures/photo.png")));
    await fs.writeFile(path.join(made.cwd, "photo.png"), picture);
    const chapter = await fs.readFile(path.join(made.cwd, "a-cup-shrinks.ts"), "utf8");
    const shows = `import photo from "./photo.png";\n${chapter.replace("s.play(m.Grow", "s.add(m.Image(photo, { height: 1 }).moveTo([-4, -2]));\n      s.play(m.Grow")}`;
    await fs.writeFile(path.join(made.cwd, "a-cup-shrinks.ts"), shows);
    await fs.writeFile(
      path.join(made.cwd, "a-second-cup.ts"),
      shows
        .replace("a-cup-shrinks", "a-second-cup")
        .replace("A cup shrinks", "A second cup")
        .replace("m, AulaChapter", "m, AulaChapter, embed")
        .replace("import photo", 'import tone from "./tone.wav";\nimport green from "./tone.png";\nimport photo')
        .replace(/^ {4}\}\),$/m, "    }),\n    say`A tone plays.`,\n    embed`a tone plays`(tone, { image: green }),"),
    );
    for (const file of ["tone.wav", "tone.png"]) {
      await fs.copyFile(
        new URL(import.meta.resolve(`fixture-videos/embed-clip/samples/${file}`)),
        path.join(made.cwd, file),
      );
    }
    const json = path.join(made.cwd, "aula.json");
    const text = await fs.readFile(json, "utf8");
    await fs.writeFile(json, text.replace('"a-cup-shrinks.ts"', '"a-cup-shrinks.ts","a-second-cup.ts"'));
    const site = path.join(made.out, "site");
    const copied = await made.run("build", site, "--copy-cdn", "--prebuilt");
    expect([copied.code, copied.stderr]).toEqual([0, ""]);
    // The site has the picture of the two chapters one time.
    const saved = [...copied.files].filter(([file]) => file.startsWith(MIX)).map(([, bytes]) => bytes);
    const shared = saved.filter((bytes) => bytes.equals(picture));
    expect([shared.length, saved.length]).toEqual([1, 14]);
    // A clip and its picture are copies with the hash of their bytes as their name, and they keep their extension.
    const copyOf = async (name: string): Promise<string> => {
      const bytes = await fs.readFile(path.join(made.cwd, name));
      const copy = `${createHash("sha256").update(bytes).digest("hex")}${path.extname(name)}`;
      expect(copied.files.get(`${MIX}${copy}`)).toEqual(bytes);
      return copy;
    };
    const mix = dataOf(String(copied.files.get(`site/${SHORT}/index.html`))).videos["one-frame-streak"];
    const { chapters }: VideoTimes = JSON.parse(String(copied.files.get(`${MIX}${mix?.times["aula/george"] ?? ""}`)));
    expect(chapters.flatMap(({ clips }) => clips)).toMatchObject([
      { path: "tone.wav", file: await copyOf("tone.wav"), image: await copyOf("tone.png"), kind: "sound" },
    ]);
    // With `--copy-cdn` too, the site has no model and no stem.
    const files = [...copied.files.keys()].map((file) => file.slice("site/".length));
    expect(files.filter((file) => file.startsWith("aula-cdn/"))).toEqual([]);
    const live = await liveFiles();
    expect(files.filter((file) => live.includes(file))).toEqual([]);
    // The folder of the video has only its pages.
    const video = files.filter((file) => file.startsWith("one-frame-streak/"));
    expect(video.map((file) => file.replace(/-[0-9a-f]{8}\./, ".")).toSorted()).toEqual([
      "one-frame-streak/article/index.html",
      "one-frame-streak/index.html",
      "one-frame-streak/slides/index.html",
    ]);
    // Without those files too, the name of each file agrees with the files of the site (ADR 44).
    const named = files.flatMap((file) =>
      /-[0-9a-f]{8}\.\w+$/.test(file) ? [[file, copied.files.get(`site/${file}`) ?? Buffer.of()] as const] : [],
    );
    // The site list and each kind of file of the player have a hash.
    expect(named.map(([file]) => file.replace(/-[0-9a-f]{8}\./, "."))).toEqual(
      expect.arrayContaining([
        "site.json",
        "aula-npm/full.html",
        "aula-npm/lite.html",
        "aula-npm/third-party-licenses.md",
        "aula-npm/assets/index.js",
        "aula-npm/assets/paint-worker.js",
        "aula-npm/assets/app.css",
        "aula-npm/assets/sampler.wasm",
      ]),
    );
    expect(await wrongHashes(new Map(named))).toEqual([]);
    const page = String(copied.files.get(`site/${SHORT}/index.html`));
    expect(page).not.toContain("data-aula-voice");
    expect(page).not.toContain('"live":');
    // `aula player` writes the same player, with the list of its files. It needs no project.
    const player = await aula(["player", made.out], { cwd: made.at(), out: made.out, input: "", env: NO_PROGRAMS });
    expect([player.code, player.stderr]).toEqual([0, ""]);
    const list: { full: string; lite: string; files: string[] } = JSON.parse(String(player.files.get("player.json")));
    player.files.delete("player.json");
    const folder = "site/aula-npm/";
    const sitePlayer = [...copied.files].flatMap(([file, bytes]) =>
      file.startsWith(folder) ? [[file.slice(folder.length), bytes] as const] : [],
    );
    expect(player.files).toEqual(new Map(sitePlayer));
    expect(list.files.toSorted()).toEqual([...player.files.keys()].toSorted());
    expect(list.files).toEqual(expect.arrayContaining([list.full, list.lite]));
  },
);

test.skipIf(AS_ROOT)(
  "aula player writes only in a new or an empty folder",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using temp = await temporary();
    await fs.mkdir(temp.at("full"));
    await fs.writeFile(temp.at("full/file"), "text");
    await fs.mkdir(temp.at("locked"), { mode: 0o555 });
    const run = async (folder: string) => {
      const { code, stderr } = await aula(["player", folder], {
        cwd: temp.at(),
        out: temp.at("out"),
        input: "",
        env: NO_PROGRAMS,
      });
      expect(code).toBe(1);
      return stderr.replaceAll(temp.at(), "<temp>");
    };
    expect(await run("full")).toMatchInlineSnapshot(`
    "error[wrong-argument]: the folder <temp>/full is not empty
    fix: give a new or an empty folder that you can write to
    "
  `);
    expect(await run("full/file")).toMatchInlineSnapshot(`
    "error[wrong-argument]: cannot make the folder <temp>/full/file: File exists (os error 17)
    fix: give a new or an empty folder that you can write to
    "
  `);
    expect(await run("locked/player")).toMatchInlineSnapshot(`
    "error[wrong-argument]: cannot make the folder <temp>/locked/player: Permission denied (os error 13)
    fix: give a new or an empty folder that you can write to
    "
  `);
    expect(await fs.readdir(temp.at("full"))).toEqual(["file"]);
  },
);
