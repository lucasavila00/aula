// `aula build --pre-narrate` of the aula program: the speech of a site, which is the one that a host makes with
// `aula narrate` (ADR 63).
import * as fs from "node:fs/promises";
import path from "node:path";

import type { BuildBuilt, VideoTimes } from "aula-engine/contract";
import { siteSpeech } from "aula-engine/test";
import { expect, test } from "vitest";

import { aula, newCache, NO_PROGRAMS, repositoryIn, temporary } from "./run.ts";

const SPEECH = "site/aula-speech/";
/** The start of the file of a speech. */
const SPEECH_START = Buffer.from("aulaspk1");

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
    /** Builds the site with its speech: the bytes of each speech by its name, the times of the video, and its page. */
    build: async () => {
      const done = await run("build", path.join(out, "site"), "--pre-narrate");
      expect([done.code, done.stderr]).toEqual([0, ""]);
      const speech = new Map(
        [...done.files].flatMap(([file, bytes]) =>
          file.startsWith(SPEECH) ? [[file.slice(SPEECH.length), bytes] as const] : [],
        ),
      );
      // The one file of the folder that is not a speech has the times of the video.
      const [name = "", text] = [...speech].find(([, bytes]) => !bytes.subarray(0, 8).equals(SPEECH_START)) ?? [];
      speech.delete(name);
      const times: VideoTimes = JSON.parse(String(text));
      return { speech, times: { name, ...times }, page: String(done.files.get("site/index.html")) };
    },
    [Symbol.asyncDispose]: temp[Symbol.asyncDispose],
  };
}

test(
  "the speech of a site is that of aula narrate, and a build speaks only the new sentences",
  { tags: ["program"], timeout: 240_000 },
  async () => {
    await using made = await narrating();
    const { at, cache, cwd } = made;
    const first = await made.build();
    expect(first.speech.size).toBe(4);
    expect(first.page).toContain(
      `"narration":{"videos":{"one-frame-streak":{"narrator":"aula/george","preNarrators":["aula/george"],"times":{"aula/george":"${first.times.name}"}}},"speechFolder":"aula-speech/"}`,
    );
    // The times name the speech of the site, in the order of the script, with the clock of each file.
    expect(first.times.sentences).toHaveLength(4);
    for (const { speech, ...clock } of first.times.sentences) {
      const bytes = first.speech.get(speech) ?? Buffer.alloc(0);
      expect(clock).toEqual(JSON.parse(bytes.subarray(12, 12 + bytes.readUInt32LE(8)).toString()));
    }

    // A host makes the same files, in a cache of its own.
    const hosted = await newCache(at("hosted-cache"));
    const host = (...args: string[]) =>
      aula(args, { cwd, out: at("out"), input: "", env: { AULA_CACHE: hosted, ...NO_PROGRAMS } });
    expect((await host("build", at("hosted"), "--json-metadata", at("aula-build.json"))).code).toBe(0);
    const built: BuildBuilt = JSON.parse(await fs.readFile(at("aula-build.json"), "utf8"));
    await fs.writeFile(at("missing.json"), JSON.stringify(await siteSpeech("aula/george", built)));
    const narrated = await host("narrate", at("missing.json"), at("out/speech"), "--narrator-url", "http://127.0.0.1");
    expect(narrated.code).toBe(0);
    const files = [...narrated.files].map(([file, bytes]) => [file.slice("speech/".length), bytes] as const);
    expect(new Map(files)).toEqual(first.speech);
    // A site for a host has no speech of its own.
    expect(await fs.readdir(at("hosted"))).not.toContain("aula-speech");

    // The samples of each kept sentence become silence: a sentence that is not silent is spoken again.
    const kept = path.join(cache, "aula-speech");
    const silent = new Map<string, Buffer>();
    for (const name of await fs.readdir(kept)) {
      const speech = await fs.readFile(path.join(kept, name));
      silent.set(name, speech.fill(0, 12 + speech.readUInt32LE(8)));
      await fs.writeFile(path.join(kept, name), speech);
    }
    expect((await made.build()).speech).toEqual(silent);

    // An edit of one sentence: the site has the new one in place of the old one.
    const chapter = path.join(cwd, "a-cup-shrinks.ts");
    const text = await fs.readFile(chapter, "utf8");
    await fs.writeFile(chapter, text.replace("A cup appears and waits.", "A mug appears and waits."));
    const next = (await made.build()).speech;
    expect(next.size).toBe(4);
    const spoken = [...next].filter(([name, bytes]) => silent.get(name)?.equals(bytes) !== true);
    expect(spoken).toHaveLength(1);
    expect(first.speech.has(spoken[0]?.[0] ?? "")).toBe(false);

    // Without the option, the site has no speech.
    const plain = await made.run("build", path.join(made.out, "site"));
    expect([...plain.files.keys()].filter((file) => file.startsWith(SPEECH))).toEqual([]);
    expect(String(plain.files.get("site/index.html"))).not.toContain('"narration":{');
  },
);

test(
  "a pre-narrator of a site with its speech needs no copy of its model, and a host takes no such site",
  { tags: ["program"], timeout: 240_000 },
  async () => {
    await using made = await narrating();
    await fs.writeFile(
      path.join(made.cwd, "theme.ts"),
      'export default { narration: { narrator: "phonon/maeve" } };\n',
    );
    const site = path.join(made.out, "site");
    const copied = await made.run("build", site, "--copy-cdn", "--pre-narrate");
    // The Phonon library writes lines of its own to stderr.
    expect([copied.code, copied.stderr]).toEqual([0, expect.stringMatching(/^(\[phonon\] .*\n)*$/)]);
    expect([...copied.files.keys()].filter((file) => file.startsWith(SPEECH))).toHaveLength(5);
    const both = await made.run("build", site, "--pre-narrate", "--json-metadata", made.at("aula-build.json"));
    expect([both.code, both.files.size]).toEqual([1, 0]);
    expect(both.stderr).toContain("error[wrong-argument]: --pre-narrate and --json-metadata cannot be together");
  },
);
