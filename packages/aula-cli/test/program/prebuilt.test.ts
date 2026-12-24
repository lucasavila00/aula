// `aula build --prebuilt` of the aula program: the final sounds of a site, which are those that a host makes with
// `aula narrate` and `aula mix` (ADR 63).
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

import type { BuildBuilt, SiteMix, VideoTimes } from "aula-engine/contract";
import { siteSpeech } from "aula-engine/test";
import { expect, test } from "vitest";

import { wrongHashes } from "../fixtures/hashed-names.ts";
import { aula, newCache, NO_PROGRAMS, repositoryIn, ROOT, temporary } from "./run.ts";

const MIX = "site/aula-mix/";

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
    /** Builds the site with its final sounds: the bytes of each sound by its name, the times of the video, and its
     * page. */
    build: async () => {
      const done = await run("build", path.join(out, "site"), "--prebuilt");
      expect([done.code, done.stderr]).toEqual([0, ""]);
      const files = new Map(
        [...done.files].flatMap(([file, bytes]) => (file.startsWith(MIX) ? [[file.slice(MIX.length), bytes]] : [])),
      );
      const page = String(done.files.get("site/index.html"));
      const name = /"times":\{"aula\/george":"([0-9a-f]{64})"\}/.exec(page)?.[1] ?? "";
      const times: VideoTimes = JSON.parse(String(files.get(name)));
      expect([...done.files.keys()].filter((file) => file.startsWith("site/aula-speech/"))).toEqual([]);
      return { files, name, times, page };
    },
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

test(
  "the final sounds of a site are those of a host, and a build speaks only the new sentences",
  { tags: ["program"], timeout: 240_000 },
  async () => {
    await using made = await narrating();
    const { at, cache, cwd } = made;
    const first = await made.build();
    expect(first.page).toContain(
      `"prebuilt":{"videos":{"one-frame-streak":{"narrator":"aula/george","prebuiltVoices":["aula/george"],"times":{"aula/george":"${first.name}"}}},"mixFolder":"aula-mix/"}`,
    );
    // The times name each other file. The name of a file is the SHA-256 of its bytes.
    const { chapters } = first.times;
    expect(chapters).toHaveLength(2);
    expect([...first.files.keys()].toSorted()).toEqual([first.name, ...chapters.map(({ sound }) => sound)].toSorted());
    for (const [name, bytes] of first.files) expect(createHash("sha256").update(bytes).digest("hex")).toBe(name);
    // A sound has the samples of the timeline: this video has no music that goes on in the next chapter.
    for (const { sound, timeline } of chapters) expect(first.files.get(sound)?.length).toBe(2 * timeline.samples);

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
    const mixed = await host("mix", at("speech"), at("out/mix"));
    expect([mixed.code, mixed.stderr]).toEqual([0, ""]);
    const files = new Map([...mixed.files].map(([file, bytes]) => [file.slice("mix/".length), bytes]));
    const mix: SiteMix = JSON.parse(String(files.get("mix.json")));
    expect(mix).toEqual({ videos: { "one-frame-streak": { "aula/george": first.name } } });
    files.delete("mix.json");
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
    expect(next.files.size).toBe(3);
    for (const name of next.files.keys()) expect(first.files.has(name)).toBe(false);

    // Without the option, the site has no final sound.
    const plain = await made.run("build", path.join(made.out, "site"));
    expect([...plain.files.keys()].filter((file) => file.startsWith(MIX))).toEqual([]);
    expect(String(plain.files.get("site/index.html"))).not.toContain('"prebuilt":{');
  },
);

test(
  "a prebuilt site has no file that makes speech and no music, and a host takes no such site",
  { tags: ["program"], timeout: 240_000 },
  async () => {
    await using made = await narrating();
    await fs.writeFile(
      path.join(made.cwd, "theme.ts"),
      'export default { narration: { narrator: "phonon/maeve" } };\n',
    );
    const site = path.join(made.out, "site");
    const copied = await made.run("build", site, "--copy-cdn", "--prebuilt");
    // The Phonon library writes lines of its own to stderr.
    expect([copied.code, copied.stderr]).toEqual([0, expect.stringMatching(/^(\[phonon\] .*\n)*$/)]);
    expect([...copied.files.keys()].filter((file) => file.startsWith(MIX))).toHaveLength(3);
    // With `--copy-cdn` too, the site has no model and no stem.
    const files = [...copied.files.keys()].map((file) => file.slice("site/".length));
    expect(files.filter((file) => file.startsWith("aula-cdn/"))).toEqual([]);
    const { voices }: { voices: string[] } = JSON.parse(
      await fs.readFile(path.join(ROOT, "packages/aula-cli/web/site/.player.json"), "utf8"),
    );
    expect(voices.length).toBeGreaterThan(0);
    expect(files.filter((file) => voices.includes(file))).toEqual([]);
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
