// `aula build --prebuilt` of the aula program: the saved videos of a site, which are those that a host makes with
// `aula narrate` and `aula mix` (ADR 63).
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

import type { BuildBuilt, PrebuiltSite, PrebuiltMix, SavedScene, SiteMix, VideoTimes } from "aula-engine/contract";
import { siteSpeech } from "aula-engine/test";
import { expect, test } from "vitest";

import { wrongHashes } from "../fixtures/hashed-names.ts";
import { aula, dynamicFiles, newCache, NO_PROGRAMS, repositoryIn, ROOT, temporary } from "./run.ts";

const MIX = "site/aula-mix/";

/** The second of the sample `sample` of a video. */
const seconds = (sample: number): number => sample / 24_000;

/** The names of the files of `saved`. */
const sceneNames = (saved: SavedScene | null | undefined): string[] =>
  saved == null ? [] : [saved.scene.name, ...saved.pictures.map(({ name }) => name)];

/** The names of the files of a video with the files `mix` and the times `times`. */
const namesOf = (mix: PrebuiltMix, { chapters }: VideoTimes): string[] => {
  const parts = chapters.flatMap((one) => [one.sound, ...sceneNames(one.scene), ...sceneNames(one.slideTexts)]);
  return [...new Set([...Object.values(mix.times), ...sceneNames(mix.thumbnail), ...parts])];
};

/** The short video with a new asset cache, which has no speech. */
async function narrating() {
  const temp = await temporary();
  const cwd = await repositoryIn(temp.at("repository"), "short");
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
     * its page, the times of the video, and the page. */
    build: async () => {
      const done = await run("build", path.join(out, "site"), "--prebuilt");
      expect([done.code, done.stderr]).toEqual([0, ""]);
      const files = new Map(
        [...done.files].flatMap(([file, bytes]) => (file.startsWith(MIX) ? [[file.slice(MIX.length), bytes]] : [])),
      );
      const page = String(done.files.get("site/index.html"));
      const start: { host: { prebuilt: PrebuiltSite } } = JSON.parse(
        /<script id="aula-page" type="application\/json">(.*?)<\/script>/s.exec(page)?.[1] ?? "",
      );
      const { prebuilt } = start.host;
      const [mix] = Object.values(prebuilt.videos).map((video) => video.mix);
      if (mix == null) throw new Error("the page names no saved video");
      const times: VideoTimes = JSON.parse(String(files.get(Object.values(mix.times)[0] ?? "")));
      expect([...done.files.keys()].filter((file) => file.startsWith("site/aula-speech/"))).toEqual([]);
      return { files, mix, prebuilt, times, page };
    },
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

test(
  "the saved videos of a site are those of a host, and a build speaks only the new sentences",
  { tags: ["program"], timeout: 240_000 },
  async () => {
    await using made = await narrating();
    const { at, cache, cwd } = made;
    const first = await made.build();
    const voices = { narrator: "aula/george", prebuiltVoices: ["aula/george"] };
    expect(first.prebuilt).toEqual({
      videos: { "one-frame-streak": { ...voices, mix: first.mix } },
      mixFolder: "aula-mix/",
    });
    // The page names the times and the thumbnail. The times name each other file. The name of a file is the SHA-256 of its bytes.
    const { chapters } = first.times;
    expect(chapters).toHaveLength(2);
    expect([...first.files.keys()].toSorted()).toEqual(namesOf(first.mix, first.times).toSorted());
    for (const [name, bytes] of first.files) expect(createHash("sha256").update(bytes).digest("hex")).toBe(name);
    // A sound has the samples of the timeline: this video has no music that goes on in the next chapter.
    // Its file has Opus packets of 480 samples and 240 bytes, after a pre-skip of 156 samples.
    for (const { sound, samples } of chapters)
      expect(first.files.get(sound)?.length).toBe(240 * Math.ceil((156 + samples) / 480));

    // A host makes the same files, in a cache of its own.
    const hosted = await newCache(at("hosted-cache"));
    const host = (...args: string[]) =>
      aula(args, { cwd, out: at("out"), input: "", env: { AULA_CACHE: hosted, ...NO_PROGRAMS } });
    expect((await host("build", at("hosted"), "--json-metadata", at("aula-build.json"))).code).toBe(0);
    const built: BuildBuilt = JSON.parse(await fs.readFile(at("aula-build.json"), "utf8"));
    const missing = await siteSpeech(built);
    await fs.writeFile(at("missing.json"), JSON.stringify(missing));
    expect((await host("narrate", at("missing.json"), at("speech"), "--narrator-url", "http://127.0.0.1")).code).toBe(
      0,
    );
    // `aula build` accepted the code: the mix step does not check the types again.
    const index = path.join(cwd, "index.ts");
    const accepted = await fs.readFile(index, "utf8");
    await fs.writeFile(index, `${accepted}\nexport const text: string = 1;\n`);
    const mixed = await host("mix", at("speech"), at("out/mix"));
    await fs.writeFile(index, accepted);
    expect([mixed.code, mixed.stderr]).toEqual([0, ""]);
    const files = new Map([...mixed.files].map(([file, bytes]) => [file.slice("mix/".length), bytes]));
    const mix: SiteMix = JSON.parse(String(files.get("mix.json")));
    const video = mix.videos["one-frame-streak"];
    // The player of the site and that of a host read the same.
    expect(video?.player).toEqual(first.prebuilt.videos["one-frame-streak"]);
    // The host reads the names of all the files and the starts, which are those of the times.
    files.delete("mix.json");
    expect(video?.files.toSorted()).toEqual([...files.keys()].toSorted());
    const [title, said] = chapters;
    if (title == null || said == null) throw new Error("the times have no chapter");
    expect(video?.starts).toEqual({
      "aula/george": {
        chapters: [seconds(title.samples)],
        sentences: [said.cues.slice(1).map(({ start }) => seconds(start))],
        end: seconds(title.samples + said.samples),
      },
    });
    expect(files).toEqual(first.files);
    // A site for a host has no sound of its own.
    expect(await fs.readdir(at("hosted"))).not.toContain("aula-mix");
    // The step makes no speech.
    await fs.rm(path.join(at("speech"), missing[0]?.hash ?? ""));
    const silent = await host("mix", at("speech"), at("out/mix"));
    expect(silent.code).toBe(1);
    expect(silent.stderr).toMatch(/has no speech of ".*" by aula\/george/);

    // The samples of each kept sentence become silence: a sentence that is not silent is spoken again.
    const kept = path.join(cache, "aula-speech");
    const quiet = new Map<string, Buffer>();
    for (const name of await fs.readdir(kept)) {
      const speech = await fs.readFile(path.join(kept, name));
      quiet.set(name, speech.fill(0, 12 + speech.readUInt32LE(8)));
      await fs.writeFile(path.join(kept, name), speech);
    }
    expect(quiet.size).toBe(4);
    const chapter = path.join(cwd, "a-cup-shrinks.ts");
    const text = await fs.readFile(chapter, "utf8");
    await fs.writeFile(chapter, text.replace("A cup appears and waits.", "A mug appears and waits."));
    const next = await made.build();
    // The build used the silent sentences, and spoke one more.
    for (const [name, bytes] of quiet) expect(await fs.readFile(path.join(kept, name))).toEqual(bytes);
    expect(await fs.readdir(kept)).toHaveLength(5);
    // The site has the files of this build only.
    expect([...next.files.keys()].toSorted()).toEqual(namesOf(next.mix, next.times).toSorted());
    const changed = [Object.values(next.mix.times)[0] ?? "", next.times.chapters[1]?.scene.scene.name ?? ""];
    for (const name of changed) expect([next.files.has(name), first.files.has(name)]).toEqual([true, false]);

    // Without the option, the site has no final sound.
    const plain = await made.run("build", path.join(made.out, "site"));
    expect([...plain.files.keys()].filter((file) => file.startsWith(MIX))).toEqual([]);
    expect(String(plain.files.get("site/index.html"))).not.toContain('"prebuilt":{');
    // Its page is dynamic: the site has the engine and each other file that only such a page loads.
    const dynamic = await dynamicFiles();
    expect(dynamic.filter((file) => !plain.files.has(`site/${file}`))).toEqual([]);
    expect(dynamic).toContainEqual(expect.stringMatching(/\/aula\.core-[0-9a-f]{8}\.wasm$/));
  },
);

test(
  "a prebuilt site has no engine, no code of a video, no file that makes speech and no music, and a host takes no such site",
  { tags: ["program"], timeout: 240_000 },
  async () => {
    await using made = await narrating();
    await fs.writeFile(
      path.join(made.cwd, "theme.ts"),
      'export default { narration: { narrator: "phonon/maeve" } };\n',
    );
    // Two chapters show one picture.
    const picture = await fs.readFile(path.join(ROOT, "fixtures/image-scene/pictures/photo.png"));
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
      await fs.copyFile(path.join(ROOT, "fixtures/embed-clip/samples", file), path.join(made.cwd, file));
    }
    const index = await fs.readFile(path.join(made.cwd, "index.ts"), "utf8");
    await fs.writeFile(
      path.join(made.cwd, "index.ts"),
      index.replace('import("./a-cup-shrinks.ts")', 'import("./a-cup-shrinks.ts"), () => import("./a-second-cup.ts")'),
    );
    const site = path.join(made.out, "site");
    const copied = await made.run("build", site, "--copy-cdn", "--prebuilt");
    // The Phonon library writes lines of its own to stderr.
    expect([copied.code, copied.stderr]).toEqual([0, expect.stringMatching(/^(\[phonon\] .*\n)*$/)]);
    // The site has the picture of the two chapters one time.
    const saved = [...copied.files].filter(([file]) => file.startsWith(MIX)).map(([, bytes]) => bytes);
    const shared = saved.filter((bytes) => bytes.equals(picture));
    expect([shared.length, saved.length]).toEqual([1, 11]);
    // With `--copy-cdn` too, the site has no model and no stem.
    const files = [...copied.files.keys()].map((file) => file.slice("site/".length));
    expect(files.filter((file) => file.startsWith("aula-cdn/"))).toEqual([]);
    const dynamic = await dynamicFiles();
    expect(files.filter((file) => dynamic.includes(file))).toEqual([]);
    // The folder of the video has no code and no script, and of the imported files only those of the `embed`.
    const video = files.filter((file) => file.startsWith("one-frame-streak/"));
    expect(video.map((file) => file.replace(/-[0-9a-f]{8}\./, ".")).toSorted()).toEqual([
      "one-frame-streak/article/index.html",
      "one-frame-streak/aula-bundle.json",
      "one-frame-streak/index.html",
      "one-frame-streak/media/tone.png",
      "one-frame-streak/media/tone.wav",
      "one-frame-streak/slides/index.html",
    ]);
    // Without those files too, the name of each file agrees with the files of the site (ADR 44).
    const named = files.flatMap((file) =>
      /-[0-9a-f]{8}\.\w+$/.test(file) ? [[file, copied.files.get(`site/${file}`) ?? Buffer.of()] as const] : [],
    );
    expect(named.length).toBeGreaterThan(40);
    expect(await wrongHashes(new Map(named))).toEqual([]);
    const page = String(copied.files.get("site/index.html"));
    expect(page).not.toContain("data-aula-voice");
    expect(page).not.toContain('"live":');
    const both = await made.run("build", site, "--prebuilt", "--json-metadata", made.at("aula-build.json"));
    expect([both.code, both.files.size]).toEqual([1, 0]);
    expect(both.stderr).toContain("error[wrong-argument]: --prebuilt and --json-metadata cannot be together");
  },
);
