// `--speech-server` of `aula build --prebuilt`, of `aula export` and of `aula speak`: a voice that is not of aula, on the computer of a person.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import path from "node:path";

import type { VideoTimes } from "aula-contract";
import type { PageData } from "aula-engine/site";
import { expect, test } from "vitest";

import { SERVER_VOICE, tonesWav } from "../support/speech-wav.ts";
import { buildCloud, EXPIRED, SECRET, startCloud } from "./cloud.ts";
import { SHORT, aula, cachesWith, projectIn, said, temporary } from "../support/run.ts";

const newCache = await cachesWith("en");

/** A small export: these tests look at its sound. */
const SIZE = ["--resolution", "720", "--fps", "30"];

/** The short video with the voice `voice`, a speech server, and an asset cache with no speech. */
async function speaking(voice: string) {
  const temp = await temporary();
  const cwd = await projectIn(temp.at("project"), "short");
  // Two short sentences: an export draws and encodes each frame of the video.
  const chapter = path.join(cwd, "a-cup-shrinks.ts");
  const text = await fs.readFile(chapter, "utf8");
  const short = text.replace("A cup appears and waits.", "Look.").replace("Then it shrinks to the upper right.", "Go.");
  await fs.writeFile(chapter, short);
  await fs.writeFile(path.join(cwd, "theme.ts"), `export default { narration: { narrator: "${voice}" } };\n`);
  const out = temp.at("out");
  const AULA_CACHE = await newCache(temp.at("cache"));
  const server = await startCloud();
  /** The end of a command, and the requests that the server got. */
  const run = async (
    args: readonly string[],
    url: string | null | undefined,
    env?: Readonly<Record<string, string>> | null | undefined,
  ) => {
    server.taken();
    const option = url == null ? [] : ["--speech-server", url];
    const ran = await aula([...args, ...option], { cwd, out, input: "", env: { AULA_CACHE, ...env } });
    return { ...ran, asked: server.taken() };
  };
  return {
    at: temp.at,
    cwd,
    server,
    url: server.url + SECRET,
    build: (url: string | null | undefined, env?: Readonly<Record<string, string>> | null | undefined) =>
      run(["build", path.join(out, "site"), "--prebuilt"], url, env),
    timeline: () => run(["timeline", "--video", SHORT, "--json"], null),
    check: () => run(["check", "--video", SHORT], null),
    export: (url: string | null | undefined, ...args: string[]) =>
      run(["export", path.join(out, "a.mp4"), "--video", SHORT, ...SIZE, ...args], url),
    speak: (url: string | null | undefined, ...args: string[]) => run(["speak", out, ...args], url),
    [Symbol.asyncDispose]: async () => {
      await server[Symbol.asyncDispose]();
      await temp[Symbol.asyncDispose]();
    },
  };
}

const LIST = `GET ${SECRET}/voices  `;

test(
  "build and export speak a voice of the server, and ask for a sentence one time",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    const built = await made.build(made.url);
    expect([built.code, built.stderr]).toEqual([0, ""]);
    expect(String(built.files.get(`site/${SHORT}/index.html`))).toContain('"name":"Maeve"');
    const [list, ...sentences] = built.asked;
    expect(list).toBe(LIST);
    expect(sentences).toHaveLength(4);
    expect(built.stdout).toMatch(/\n4 new sentences, \$0\.02\n$/);
    for (const one of sentences) expect(one).toContain(`POST ${SECRET}/speech application/json {"voice":"acme/maeve"`);
    // The name of a kept sentence has the version of the voice, which is in the list.
    const again = await made.build(made.url);
    expect(again.asked).toEqual([LIST]);
    expect(again.stdout).not.toContain("new sentence");
    const exported = await made.export(made.url);
    expect([exported.code, exported.stderr, [...exported.files.keys()]]).toEqual([0, "", ["a.mp4"]]);
    expect(exported.asked).toEqual([LIST]);
    // A voice of aula needs no server.
    const own = await made.export(made.url, "--narrator", "aula/george");
    expect([own.code, own.stderr, own.asked]).toEqual([0, "", []]);
  },
);

/** What a test reads of `aula timeline --json`. */
interface Timeline {
  readonly chapters: readonly {
    readonly items: readonly { readonly kind: string; readonly seconds: number }[];
  }[];
}

test(
  "a card that nobody speaks has the time of its text with each voice, and the server gets no text of it",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    const narration = `{ narrator: "${SERVER_VOICE}", speakHeadings: false }`;
    await fs.writeFile(path.join(made.cwd, "theme.ts"), `export default { narration: ${narration} };\n`);
    const chapter = path.join(made.cwd, "a-cup-shrinks.ts");
    const text = await fs.readFile(chapter, "utf8");
    /** The second of the first word of chapter 1 with the heading `heading`: of `aula timeline`, and of the site with the speech of the server. */
    const firstWord = async (heading: string) => {
      await fs.writeFile(chapter, text.replace("say`A cup shrinks`", `say\`${heading}\``));
      const planned = await made.timeline();
      expect([planned.code, planned.stderr, planned.asked]).toEqual([0, "", []]);
      const { chapters }: Timeline = JSON.parse(planned.stdout);
      const word = chapters[1]?.items.find(({ kind }) => kind === "say");
      const built = await made.build(made.url);
      expect([built.code, built.stderr]).toEqual([0, ""]);
      expect(built.asked.filter((one) => one.includes(heading))).toEqual([]);
      const files = [...built.files].filter(([file]) => file.startsWith("site/aula-mix/"));
      const saved = files
        .map(([, bytes]) => String(bytes))
        .find((file) => file.startsWith("{") && file.includes('"cues"'));
      const times: VideoTimes = JSON.parse(saved ?? "");
      return [
        word?.seconds ?? 0,
        ((times.chapters[1]?.cues[1]?.start ?? 0) - (times.chapters[0]?.samples ?? 0)) / 48_000,
      ];
    };
    const [short = 0, shortBuilt = 0] = await firstWord("Cups");
    const [long = 0, longBuilt = 0] = await firstWord("A cup shrinks and then goes to its place");
    expect(short).toBeGreaterThan(2.5);
    expect(long).toBeGreaterThan(short + 1);
    // The start of a cue has the silence before its first sound, and `aula timeline` has the frame of the word.
    expect(Math.abs(short - shortBuilt)).toBeLessThan(0.2);
    expect(Math.abs(long - longBuilt - (short - shortBuilt))).toBeLessThan(0.02);
  },
);

test(
  "speak writes each sentence of the video as a file, and the final video uses the same speech",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    const { files, ...spoken } = await made.speak(made.url, "--video", SHORT);
    expect([spoken.code, spoken.stderr]).toEqual([0, ""]);
    expect(spoken.stdout).toMatchInlineSnapshot(`
      "<out>/intro/title.wav  aula.json:1  1.4 s  One Frame Streak.
      <out>/a-cup-shrinks/L0021.wav  a-cup-shrinks.ts:21  1.2 s  A cup shrinks.
      <out>/a-cup-shrinks/L0028.wav  a-cup-shrinks.ts:28  0.7 s  Look.
      <out>/a-cup-shrinks/L0036.wav  a-cup-shrinks.ts:36  0.5 s  Go.
      <out>/index.html
      4 new sentences, $0.02
      "
    `);
    expect(spoken.asked).toHaveLength(5);
    const wavs = [...files].filter(([file]) => file.endsWith(".wav"));
    expect(wavs.map(([file]) => file).toSorted()).toEqual(
      ["a-cup-shrinks/L0021.wav", "a-cup-shrinks/L0028.wav", "a-cup-shrinks/L0036.wav", "intro/title.wav"].toSorted(),
    );
    for (const [, wav] of wavs) expect(wav.readUInt32LE(24)).toBe(48_000);
    // Each sentence is in the asset cache, by the name that a build and an export look for.
    const again = await made.speak(made.url, "--video", SHORT);
    expect([again.asked, again.files]).toEqual([[LIST], files]);
    expect(again.stdout).not.toContain("new sentence");
    const built = await made.build(made.url);
    expect([built.code, built.asked]).toEqual([0, [LIST]]);
    const exported = await made.export(made.url);
    expect([exported.code, exported.asked]).toEqual([0, [LIST]]);
  },
);

/** The files `files` in the folder of each of the two voices. */
const both = (...files: string[]) =>
  [SERVER_VOICE, "aula/george"].flatMap((voice) => files.map((file) => `${voice}/${file}.wav`)).toSorted();

test(
  "speak does not wait for a move, and speaks the sentence of a line in each voice",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    const chapter = made.at("project/a-cup-shrinks.ts");
    const text = await fs.readFile(chapter, "utf8");
    // An open move, which is an error of `aula check`, and a cue in the middle of a sentence.
    const [before, after] = [text.indexOf("    say`"), text.indexOf("  ],\n});")];
    const moves = "    say`Look.`,\n    say`A cup`,\n    show`it grows``50%`,\n    say`waits here.`,\n    say`Go.`,\n";
    await fs.writeFile(chapter, text.slice(0, before) + moves + text.slice(after));
    const line = (part: string) => `1:${String((text.slice(0, before) + moves).split(part)[0]?.split("\n").length)}`;
    const voices = ["--narrator", SERVER_VOICE, "--narrator", "aula/george"];
    const first = await made.speak(made.url, line("Look."), "--video", SHORT, ...voices);
    expect([first.code, first.stderr]).toEqual([0, ""]);
    const names = (ran: typeof first) => [...ran.files.keys()].filter((file) => file.endsWith(".wav")).toSorted();
    const L = (at: string) => `L${line(at).slice(2).padStart(4, "0")}`;
    expect(names(first)).toEqual(both(L("Look.")));
    // The sentence starts before the move: it is spoken whole, and has the name of its first line.
    const second = await made.speak(made.url, line("waits"), "--video", SHORT, ...voices);
    expect([second.code, second.stderr]).toEqual([0, ""]);
    expect(names(second)).toEqual(both(L("A cup`")));
    expect(second.stdout).toContain("  A cup waits here.\n");
    expect(second.asked).toHaveLength(2);
  },
);

/** Changes the chapter of the short video: `head` starts its module, and `moves` are after its last say. */
async function changeChapter(file: string, head: string, moves: string): Promise<void> {
  const text = await fs.readFile(file, "utf8");
  await fs.writeFile(
    file,
    head + text.replace("say, show", "embed, say, show").replace("  ],\n});", `    ${moves}\n  ],\n});`),
  );
}

test(
  "a finding of a picture does not stop speak, and an error of a chapter stops only that chapter",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    const chapter = made.at("project/a-cup-shrinks.ts");
    // A second move of the same say, with no note and no right timing, and a file that is not a clip.
    await fs.writeFile(made.at("project/no.mp4"), "no clip");
    const clip = "embed`a clip`(clip), embed` `(clip), show` ``25`(() => {}),";
    await changeChapter(chapter, 'import clip from "./no.mp4";\n', clip);
    const spoken = await made.speak(made.url, "1", "--video", SHORT);
    expect([spoken.code, spoken.stderr]).toEqual([0, ""]);
    expect([...spoken.files.keys()].toSorted()).toEqual(["L0022.wav", "L0029.wav", "L0037.wav", "index.html"]);
    // A chapter whose text cannot be read, and one with a sentence that cannot be spoken, next to the good one.
    const source = await fs.readFile(chapter, "utf8");
    const other = (id: string, code: string) =>
      source.replace('"a-cup-shrinks"', `"${id}"`).replace("timeline: () => [", code);
    const none = 'timeline: () => [...((): [] => { throw new Error("no items"); })(),';
    await fs.writeFile(made.at("project/no-text.ts"), other("no-text", none));
    await fs.writeFile(made.at("project/no-sound.ts"), other("no-sound", "timeline: () => [ paragraph(), say`...`,"));
    const json = made.at("project/aula.json");
    const listed = await fs.readFile(json, "utf8");
    await fs.writeFile(
      json,
      listed.replace(/"[^"]*a-cup-shrinks.ts"/, (one) => `"no-text.ts", ${one}, "no-sound.ts"`),
    );
    const some = await made.speak(made.url, "--video", SHORT);
    expect(said(some)).toMatchInlineSnapshot(`
      "<out>/intro/title.wav  aula.json:1  1.4 s  One Frame Streak.
      <out>/a-cup-shrinks/L0022.wav  a-cup-shrinks.ts:22  1.2 s  A cup shrinks.
      <out>/a-cup-shrinks/L0029.wav  a-cup-shrinks.ts:29  0.7 s  Look.
      <out>/a-cup-shrinks/L0037.wav  a-cup-shrinks.ts:37  0.5 s  Go.
      <out>/index.html
      no-text.ts
        27:42 error[thrown]: no items
      no-sound.ts
        27:21 error[paragraph-no-spoken]: paragraph "..." has no spoken words
              fix: give the say items words that the narrator can say
      1 new sentence, $0.0041
      exit 1
      "
    `);
  },
);

test(
  "the sentences that are spoken get their files when another one fails",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    // The first request gets this answer when the other three requests run too.
    made.server.together = 4;
    made.server.answers = [[422, {}, "this voice cannot say it"]];
    const voices = ["--narrator", SERVER_VOICE, "--narrator", "aula/george"];
    const spoken = await made.speak(made.url, "--video", SHORT, ...voices);
    expect(spoken.code).toBe(1);
    expect(spoken.stderr).toMatch(
      /^error\[sentence-refused\]: the speech server refuses the sentence "[^"]+": this voice cannot say it\nfix: [^\n]+\n3 new sentences, \$0\.01\n$/,
    );
    const wavs = [...spoken.files.keys()].filter((file) => file.endsWith(".wav"));
    expect(wavs.filter((file) => file.startsWith("aula/george/"))).toHaveLength(4);
    expect(wavs.filter((file) => file.startsWith(`${SERVER_VOICE}/`))).toHaveLength(3);
    const page = String(spoken.files.get("index.html"));
    for (const file of wavs) {
      expect(spoken.stdout).toContain(`<out>/${file}  `);
      expect(page).toContain(`"${file}"`);
    }
    expect(spoken.stdout).toMatch(/<out>\/index\.html\n$/);
  },
);

test("speak shows a type error as a warning, and speaks", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await speaking(SERVER_VOICE);
  await changeChapter(made.at("project/a-cup-shrinks.ts"), "export const wrong: string = 1;\n", "");
  const { code, stdout, stderr, files, asked } = await made.speak(made.url, "--video", SHORT);
  expect([code, files.size, asked.length]).toEqual([0, 5, 5]);
  expect(stderr).toMatch(/^a-cup-shrinks\.ts\n {2}1:14 warning\[TS2322\]: [^\n]+\n$/);
  expect(stdout).toMatch(/\n4 new sentences, \$0\.02\n$/);
});

test(
  "speak --text needs no project, and says why it cannot speak",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    await fs.rm(made.at("project/aula.json"));
    const phrase = ["--text", "A bank owes deposits."];
    const spoken = await made.speak(made.url, ...phrase, "--narrator", SERVER_VOICE);
    expect([spoken.code, spoken.stderr, [...spoken.files.keys()].toSorted()]).toEqual([
      0,
      "",
      ["index.html", "text.wav"],
    ]);
    // One list, for the language of the phrase and for the voice.
    expect(spoken.asked.filter((one) => one === LIST)).toHaveLength(1);
    expect(spoken.stdout).toMatch(
      /^<out>\/text\.wav {2}\d\.\d s {2}A bank owes deposits\.\n<out>\/index\.html\n1 new sentence, \$0\.0041\n$/,
    );
    // The warnings of a `say`, and the phrase is spoken.
    const unsure = await made.speak(made.url, "--text", "Nice is near Vrelkin.", "--narrator", SERVER_VOICE);
    expect(said(unsure)).toMatchInlineSnapshot(`
      "<out>/text.wav  1.6 s  Nice is near Vrelkin.
      <out>/index.html
      1 new sentence, $0.0041
      warning[sound-unclear]: "Nice" can be a name or another word, and its capital letter does not say which one: the voice of aula says pronounce("Nice", { ipa: "ˈnaɪs" }); the name is pronounce("Nice", { ipa: "ˈniːs" })
      fix: aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time
      warning[sound-unclear]: "Vrelkin": aula does not know it, and guesses how it sounds: pronounce("Vrelkin", { ipa: "ˈvɹɛlkɪn" })
      exit 0
      "
    `);
    const wrong = [
      await made.speak(null, ...phrase, "--narrator", SERVER_VOICE),
      await made.speak(made.url, ...phrase, "--narrator", "acme/nobody"),
      await made.speak(null, ...phrase, "--narrator", "aula/george", "--narrator", "aula/dora-pt"),
      await made.speak(null, ...phrase, "--video", SHORT),
      await made.speak(null, "--text", "..."),
      await made.speak(null, "--text", "Dr. Lee paid $.50."),
    ];
    expect(wrong.map((ran) => said(ran)).join("\n")).toMatchInlineSnapshot(`
      "error[voice-not-live]: --narrator: "acme/maeve" is not a voice of aula, and the command has no --speech-server
      fix: add --speech-server <url>, the URL of the speech server that has acme/maeve, or give --narrator aula/george or aula/dora-pt or aula/jorge
           For a voice of aula-cloud, its MCP tool make_narration_url gives this URL
      exit 1

      error[voice-not-on-server]: --narrator: the server of --speech-server does not have the voice "acme/nobody"
      fix: give one of these voices: aula/george, aula/dora-pt, aula/jorge, acme/maeve
      exit 1

      error[voice-language]: --text is one phrase in one language, but aula/george speaks en and aula/dora-pt speaks pt-BR
      fix: run aula speak one time for each language, each with its own --text
      exit 1

      error[wrong-argument]: aula speak takes --text or a video, and this command has --text and --video one-frame-streak
      fix: remove --text to speak the video, or remove --video and the chapters to speak the phrase
      exit 1

      error[wrong-argument]: --text "..." has no spoken words
      fix: give words that the narrator can say
      exit 1

      error[say-unclear]: "Dr." is a short form of more than one word. Pick one:
        1. write "Doctor"
        2. write "Drive"
      fix: for another reading, write the words that a person says; or keep it in the captions with pronounce("Dr.", { ipa: "…" })
      error[say-unclear]: "$.50" is not clear: \`$\` is not in a price that aula reads
      fix: write a price as words, for example "50 cents", and a formula as the words that the voice says, and draw the formula with m.MathTex; or keep it in the captions with pronounce("$.50", { ipa: "…" })
      exit 1
      "
    `);
  },
);

/** A sentence with the sounds `sounds` for a name. */
const says = (sounds: string) => `In 2 days, ask \${pronounce("Nguyen", { ipa: "${sounds}" })}'s team.`;

/** The request for it. The place counts the words after a number is a word, and the possessive is a part
 * of its word. */
const request = (sounds: string) =>
  `{"voice":"acme/maeve","text":"In two days, ask Nguyen's team.","ipa":[{"word":5,"sounds":"${sounds}"}]}`;

test(
  "the speech server gets the exact sounds of a word, and the word as people write it",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    const chapter = made.at("project/a-cup-shrinks.ts");
    const source = (await fs.readFile(chapter, "utf8")).replace("say, show", "pronounce, say, show");
    expect(source).toContain("pronounce, say, show");
    /** The requests for the sentences with a word of `ipa`, after the last `say` of the chapter is `text`. */
    const asked = async (text: string) => {
      await fs.writeFile(chapter, source.replace("Go.", text));
      const { code, stderr, asked: requests } = await made.build(made.url);
      expect([code, stderr]).toEqual([0, ""]);
      return requests.filter((one) => one.includes('"ipa":[{')).map((one) => one.slice(one.indexOf("{")));
    };
    expect(await asked(says("ˈwɪn"))).toEqual([request("ˈwɪnz")]);
    expect(await asked(says("ˈwɪn"))).toEqual([]);
    // Other sounds are another sentence.
    expect(await asked(says("ˈnjuːən"))).toEqual([request("ˈnjuːənz")]);
    // A word of aula's own lexicon.
    expect(await asked("Read the JSON, then go.")).toEqual([
      '{"voice":"acme/maeve","text":"Read the JSON, then go.","ipa":[{"word":3,"sounds":"ˈdʒeɪsən"}]}',
    ]);
  },
);

/** The level of the tone at `hz` in the sound of the MP4 file `bytes`, in dB. */
async function toneOf(bytes: Buffer, file: string, hz: number): Promise<number> {
  await fs.writeFile(file, bytes);
  const args = ["-v", "error", "-i", file, "-map", "0:a", "-ar", "48000", "-f", "f32le", "-"];
  const { stdout } = spawnSync("ffmpeg", args, { maxBuffer: 1 << 28 });
  const samples = new Float32Array(new Uint8Array(stdout).buffer);
  // The mean of the power at the frequency in pieces of 10 ms.
  let power = 0;
  for (let from = 0; from + 480 <= samples.length; from += 480) {
    let [cos, sin] = [0, 0];
    for (let i = 0; i < 480; i++) {
      const angle = (2 * Math.PI * hz * i) / 48_000;
      cos += (samples[from + i] ?? 0) * Math.cos(angle);
      sin += (samples[from + i] ?? 0) * Math.sin(angle);
    }
    power += cos ** 2 + sin ** 2;
  }
  return 10 * Math.log10(power);
}

test.each([44_100, 48_000])(
  "a tone at 15 kHz in a speech at %i Hz is in the MP4 file and in the saved sound",
  { tags: ["program"], timeout: 60_000 },
  async (rate) => {
    await using made = await speaking(SERVER_VOICE);
    made.server.wav = (text) => tonesWav(text, rate, [500, 15_000]);
    const exported = await made.export(made.url);
    expect([exported.code, exported.stderr]).toEqual([0, ""]);
    // `aula export-cloud` reads the saved sound.
    const built = await made.build(made.url);
    expect([built.code, built.stderr]).toEqual([0, ""]);
    const page = String(built.files.get(`site/${SHORT}/index.html`));
    const data: PageData = JSON.parse(
      /<script id="aula-page" type="application\/json">(.*?)<\/script>/s.exec(page)?.[1] ?? "",
    );
    await fs.mkdir(made.at("video"));
    await fs.writeFile(made.at("video/video.json"), JSON.stringify(Object.values(data.videos)[0]));
    const mix = "site/aula-mix/";
    for (const [file, bytes] of built.files)
      if (file.startsWith(mix)) await fs.writeFile(made.at("video", file.slice(mix.length)), bytes);
    const saved = await aula(["export-cloud", made.at("video"), made.at("saved/a.mp4"), ...SIZE], {
      cwd: made.at(),
      out: made.at("saved"),
      input: "",
      env: { AULA_CACHE: made.at("cloud-cache") },
    });
    expect([saved.code, saved.stderr]).toEqual([0, ""]);
    for (const { files } of [exported, saved]) {
      const video = files.get("a.mp4") ?? Buffer.of();
      const [low, high] = [
        await toneOf(video, made.at("tone.mp4"), 500),
        await toneOf(video, made.at("tone.mp4"), 15_000),
      ];
      expect(Math.abs(high - low)).toBeLessThan(1);
    }
  },
);

test("the requests use the proxy of the person", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await speaking(SERVER_VOICE);
  // The server answers as the proxy of an address that is not on this machine.
  const far = "http://cloud.test";
  const proxied = await made.build(far + SECRET, { HTTP_PROXY: made.server.url });
  expect([proxied.code, proxied.stderr]).toEqual([0, ""]);
  expect(proxied.asked).toHaveLength(5);
  for (const one of proxied.asked) expect(one).toContain(` ${far}${SECRET}/`);
  // An address of `NO_PROXY` gets the request itself.
  const direct = await made.build(made.url, { HTTP_PROXY: "http://127.0.0.1:9", NO_PROXY: "127.0.0.1" });
  expect([direct.code, direct.stderr, direct.asked]).toEqual([0, "", [LIST]]);
});

test("export gives the video the voice of --narrator", { tags: ["program"], timeout: 20_000 }, async () => {
  await using made = await speaking("aula/george");
  const refused = await made.export(null, "--narrator", SERVER_VOICE);
  expect(said(refused)).toContain(
    'error[voice-not-live]: --narrator: "acme/maeve" is not a voice of aula, and the command has no --speech-server\n',
  );
  const done = await made.export(made.url, "--narrator", SERVER_VOICE);
  expect([done.code, done.stderr]).toEqual([0, ""]);
  expect(done.stdout).toContain(", voice acme/maeve");
  expect(done.asked).toHaveLength(5);
  const unknown = await made.export(made.url, "--narrator", "acme/nobody");
  expect([unknown.code, unknown.stderr]).toEqual([
    1,
    `error[voice-not-on-server]: --narrator: the server of --speech-server does not have the voice "acme/nobody"
fix: give a voice that speaks en: aula/george, acme/maeve\n`,
  ]);
});

test(
  "each command gives the reason of each voice that cannot speak, with its place and the voices that can",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using made = await speaking("aula/george");
    const list = JSON.parse(made.server.voices);
    const [maeve] = list.voices;
    list.voices.push({ ...maeve, id: "acme/lia", locale: "pt-BR" }, { ...maeve, id: "aula/george" });
    made.server.voices = JSON.stringify(list);
    const names = async (narrator: string, ...prebuiltVoices: string[]) => {
      const narration = { narrator, prebuiltVoices };
      await fs.writeFile(made.at("project/theme.ts"), `export default ${JSON.stringify({ narration })};\n`);
    };
    const texts: string[] = [];
    const tells = (name: string, { stdout, stderr }: { stdout: string; stderr: string }) =>
      texts.push(`# ${name}\n${stdout}${stderr}`);
    const inCloud = async (name: string, silent: boolean) => {
      const built = await buildCloud(made.server, { cwd: made.at("project"), out: made.at("built"), silent });
      if (built.json?.result !== "failed") throw new Error(`the build did not fail: ${built.stdout}${built.stderr}`);
      const lines = built.json.errors.map(
        ({ file, line, rule, message, fix }) => `${file}:${line} ${rule}: ${message}\n  fix: ${fix}\n`,
      );
      texts.push(`# ${name}\n${lines.join("")}`);
    };

    // The check needs no speech server.
    await names("emma", "aula/nobody", "aula/dora-pt", "acme/lia");
    tells("check", await made.check());
    await names("acme/maeve", "acme/maeve", "acme/lia", "aula/george");
    tells("build", await made.build(null));
    tells("export", await made.export(null));
    tells("speak", await made.speak(null, "--video", SHORT));
    await inCloud("build-cloud", true);
    await names("acme/lia", "acme/lia", "acme/nobody", "acme/maeve");
    tells("build, with a server", await made.build(made.url));
    tells("export, with a server", await made.export(made.url));
    tells("speak, with a server", await made.speak(made.url, "--video", SHORT));
    await inCloud("build-cloud, with a server", false);
    // The option names the voices, and not the project.
    const options = ["--narrator", "acme/lia", "--narrator", "acme/nobody"];
    tells("speak --narrator", await made.speak(made.url, "--video", SHORT, ...options));
    tells("export --narrator", await made.export(made.url, ...options.slice(0, 2)));
    expect(texts.join("\n")).toMatchInlineSnapshot(`
      "# check
      aula.json
        1:142 error[narrator-not-prebuilt]: theme.narration.prebuiltVoices must include "emma"
              fix: include the initial narrator or omit prebuiltVoices
        1:142 error[voice-unknown]: theme.narration.narrator: "emma" is not the id of a voice: an id is <family>/<speaker>
              fix: give a voice that speaks en: aula/george, or a voice of a speech server
        1:142 error[voice-unknown]: theme.narration.prebuiltVoices: aula has no voice "aula/nobody"
        1:142 error[voice-language]: theme.narration.prebuiltVoices: "aula/dora-pt" speaks pt-BR, and the project is in en
      one-frame-streak: 4 errors, 0 warnings
      project: 1 video, 4 errors, 0 warnings
      next: fix the first error of each file, then run aula check --video one-frame-streak

      # build
      aula.json
        1:142 error[voice-not-live]: theme.narration.narrator: "acme/maeve" is not a voice of aula, and the command has no --speech-server
              fix: add --speech-server <url>, the URL of the speech server that has acme/maeve, or give aula/george in theme.narration
                   For a voice of aula-cloud, its MCP tool make_narration_url gives this URL
        1:142 error[voice-not-live]: theme.narration.prebuiltVoices: "acme/lia" is not a voice of aula, and the command has no --speech-server
              fix: add --speech-server <url>, the URL of the speech server that has acme/lia, or give aula/george in theme.narration
                   For a voice of aula-cloud, its MCP tool make_narration_url gives this URL

      # export
      aula.json
        1:142 error[voice-not-live]: theme.narration.narrator: "acme/maeve" is not a voice of aula, and the command has no --speech-server
              fix: add --speech-server <url>, the URL of the speech server that has acme/maeve, or give --narrator aula/george
                   For a voice of aula-cloud, its MCP tool make_narration_url gives this URL

      # speak
      aula.json
        1:142 error[voice-not-live]: theme.narration.narrator: "acme/maeve" is not a voice of aula, and the command has no --speech-server
              fix: add --speech-server <url>, the URL of the speech server that has acme/maeve, or give --narrator aula/george
                   For a voice of aula-cloud, its MCP tool make_narration_url gives this URL

      # build-cloud
      aula.json:1 voice-not-live: theme.narration.narrator: "acme/maeve" is not a voice of aula, and this aula-cloud install has no speech server
        fix: give aula/george, or ask the person who runs the install to add the server of the voice to speechServers
      aula.json:1 voice-not-live: theme.narration.prebuiltVoices: "acme/lia" is not a voice of aula, and this aula-cloud install has no speech server
        fix: give aula/george, or ask the person who runs the install to add the server of the voice to speechServers

      # build, with a server
      project: 1 video, 0 errors, 0 warnings
      aula.json
        1:142 error[voice-language]: theme.narration.narrator: "acme/lia" speaks pt-BR, and the project is in en
              fix: give a voice that speaks en: aula/george, acme/maeve
        1:142 error[voice-not-on-server]: theme.narration.prebuiltVoices: the server of --speech-server does not have the voice "acme/nobody"

      # export, with a server
      project: 1 video, 0 errors, 0 warnings
      aula.json
        1:142 error[voice-language]: theme.narration.narrator: "acme/lia" speaks pt-BR, and the project is in en
              fix: give a voice that speaks en: aula/george, acme/maeve

      # speak, with a server
      aula.json
        1:142 error[voice-language]: theme.narration.narrator: "acme/lia" speaks pt-BR, and the project is in en
              fix: give a voice that speaks en: aula/george, acme/maeve

      # build-cloud, with a server
      aula.json:1 voice-language: theme.narration.narrator: "acme/lia" speaks pt-BR, and the project is in en
        fix: give a voice that speaks en: aula/george, acme/maeve
      aula.json:1 voice-not-on-server: theme.narration.prebuiltVoices: this aula-cloud install does not have the voice "acme/nobody"
        fix: give a voice that speaks en: aula/george, acme/maeve

      # speak --narrator
      error[voice-language]: --narrator: "acme/lia" speaks pt-BR, and the project is in en
      fix: give a voice that speaks en: aula/george, acme/maeve
      error[voice-not-on-server]: --narrator: the server of --speech-server does not have the voice "acme/nobody"

      # export --narrator
      project: 1 video, 0 errors, 0 warnings
      error[voice-language]: --narrator: "acme/lia" speaks pt-BR, and the project is in en
      fix: give a voice that speaks en: aula/george, acme/maeve
      "
    `);
  },
);

test(
  "the requests that run at an error end, and their sentences are kept",
  { tags: ["program"], timeout: 20_000 },
  async () => {
    await using made = await speaking(SERVER_VOICE);
    // The first request gets this answer when the other three requests run too.
    made.server.together = 4;
    // The service took money for the sentence.
    made.server.answers = [[500, { "Speech-Cost-Dollars": "1.5" }, "no voice today"]];
    const failed = await made.export(made.url);
    expect(said(failed)).toContain("failed: HTTP 500: no voice today\n");
    expect(failed.stderr).toMatch(/\n3 new sentences, \$1\.51\n$/);
    expect(failed.asked).toHaveLength(5);
    const again = await made.export(made.url);
    expect([again.code, again.stderr]).toEqual([0, ""]);
    // The list of the voices, and the sentence that failed.
    expect(again.asked).toHaveLength(2);
  },
);

test("a server that does not say what it costs is an error", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await speaking(SERVER_VOICE);
  const { server } = made;
  const { voices } = server;
  server.voices = voices.replace(',"dollarsPerMinute":0.072', "");
  const noPrice = await made.export(made.url);
  expect(noPrice.asked).toEqual([LIST]);
  expect(noPrice.stderr).toContain(
    "error[speech-server]: the list of the speech server is wrong: missing field `dollarsPerMinute`",
  );
  server.voices = voices;
  server.answers = Array.from({ length: 4 }, () => [200, {}, "a sound"]);
  const noCost = (await made.export(made.url)).stderr;
  expect(noCost).toMatch(
    /error\[speech-server\]: the speech of "[^"]+" failed: the speech server gave a sound, but the answer has no header Speech-Cost-Dollars\n/,
  );
  expect(noCost).not.toContain("new sentence");
});

test("aula asks again for the list of the voices after a 429", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await speaking(SERVER_VOICE);
  made.server.lists = [[429, { "Retry-After": "1" }, "the server starts"]];
  // A build and not an export: an export draws and encodes each frame of the video.
  const { code, asked } = await made.build(made.url);
  expect(code).toBe(0);
  expect(asked.filter((one) => one === LIST)).toHaveLength(2);
});

test("aula does not ask again for a sentence after a 402", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await speaking(SERVER_VOICE);
  const why = "You spoke for $5.02 this month, and the limit is $5.00.";
  made.server.answers = Array.from({ length: 4 }, () => [402, { "Retry-After": "1" }, why]);
  const { code, stderr, asked } = await made.export(made.url);
  expect(code).toBe(1);
  expect(stderr).toMatch(
    /^error\[speech-server\]: the speech of "[^"]+" failed: the speech is over a limit: HTTP 402: /,
  );
  expect(stderr).toContain(
    `HTTP 402: ${why}\nfix: wait until the limit permits more speech, or ask the person who runs `,
  );
  expect(stderr).not.toContain("new sentence");
  expect(asked).toEqual([...new Set(asked)]);
});

test("an error of the server has its text, and not the URL", { tags: ["program"], timeout: 10_000 }, async () => {
  await using made = await speaking(SERVER_VOICE);
  const { server } = made;
  const errors = [
    await made.build(server.url + EXPIRED),
    await made.export(server.url + EXPIRED),
    await made.export(`${server.url}/speech/unknown`),
    await made.export(EXPIRED),
  ].map((ran) => said(ran));
  // The URL ends before the command asks for the first sentence.
  server.answers = Array.from({ length: 4 }, () => [410, {}, "This narration URL has ended."]);
  expect(said(await made.export(made.url))).toMatch(
    /failed: HTTP 410: This narration URL has ended\.\nfix: ask for a new URL, then run the command again\n/,
  );
  await server[Symbol.asyncDispose]();
  errors.push(said(await made.export(made.url)));
  expect(errors.join("\n").replaceAll(server.url, "<server>")).toMatchInlineSnapshot(`
    "project: 1 video, 0 errors, 0 warnings
    error[speech-server]: the speech server gave no list of its voices: HTTP 410: This narration URL has ended. Make a new one with make_narration_url. (/…/voices)
    fix: ask for a new URL, then run the command again
    exit 1

    project: 1 video, 0 errors, 0 warnings
    error[speech-server]: the speech server gave no list of its voices: HTTP 410: This narration URL has ended. Make a new one with make_narration_url. (/…/voices)
    fix: ask for a new URL, then run the command again
    exit 1

    project: 1 video, 0 errors, 0 warnings
    error[speech-server]: the speech server gave no list of its voices: HTTP 404
    fix: ask for a new URL, then run the command again
    exit 1

    error[speech-server]: --speech-server is not a URL
    fix: give the whole URL of the speech server, with http:// or https://
    exit 1

    project: 1 video, 0 errors, 0 warnings
    error[speech-server]: the speech server gave no list of its voices: error sending request for url (<server>/…/voices): client error (Connect): tcp connect error: Connection refused (os error 111)
    fix: correct the speech server, or ask the person who runs it, then run the command again
    exit 1
    "
  `);
});
