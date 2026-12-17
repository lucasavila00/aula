// The Phonon voices in Node (#934): the narrator of the CLI on the voice phonon/maeve. It gets the
// files as the CLI does (assets.ts: the asset cache, downloaded on first use). It runs the model. `pnpm test` runs it with the narration tests.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import {
  getG2pMemoized,
  Lazy,
  narrationScript,
  stackFrames,
  type AssetsCapability,
  type RunStorageCapability,
  memoryStorage,
} from "aula-engine";
import {
  AulaChapter,
  AulaVideo,
  m,
  type Lexicon,
  paragraph,
  pronounce,
  readChapter,
  type TimelineItem,
  say,
  show,
  AulaThumbnail,
  videoRun,
} from "@beff/aula";
import * as runtime from "phonon-tts/raw";
import { beforeAll, expect, test } from "vitest";

import { CHUNK_WORDS, type NarratorParts, narratorsOf, VOICES } from "aula-voice";
import { type FsCapability, narratorParts, narrators, pinnedFiles } from "aula-voice/node";
import { TEST_DOWNLOAD, PHONON_SECOND_VOICE, PHONON_TEST_VOICE } from "../assets.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});
/** The download and the files of the models, as the CLI gives them. */
const options = TEST_DOWNLOAD;

/** The SHA-256 of the samples of `x`. */
const hash = (x: Float32Array): string => createHash("sha256").update(new Uint8Array(x.buffer)).digest("hex");

/** The cue of the long sentences (#934, step 4): three sentences, an acronym and a number. */
const LONG =
  "In March twenty twenty-three, the FDIC's standard insurance covered American deposits up to two hundred and fifty thousand dollars. The limit applied per depositor, per insured bank, per ownership category. Above that line, money was uninsured.";
/** The start of each word of the Phonon speech of `LONG`, in seconds, by MMS_FA (torchaudio, with
 * "FDIC's" as its letters said): the speech is the same on each run, so the times hold. Each
 * sentence of the speech is the same sound since #1009, only at a new place (cut to its sound,
 * with 1 s between sentences): MMS_FA on the new speech moves the words of each sentence by one
 * amount (-0.144 s, +0.193 s and +0.472 s), so each time is its first time, moved by that. Since
 * #1075 each sentence keeps 150 ms of the voice's audio before its first sound, with the same time
 * from one sound to the next: each time is 0.15 s later. */
const ALIGNED = [
  0.166, 0.306, 0.587, 0.947, 1.908, 2.069, 2.97, 3.37, 3.931, 4.231, 4.632, 5.152, 5.293, 5.433, 5.673, 5.994, 6.094,
  6.394, 6.755, 8.293, 8.413, 8.674, 9.094, 9.214, 10.215, 10.456, 10.876, 11.437, 11.657, 12.038, 13.578, 13.899,
  14.139, 14.84, 15.1, 15.26,
];

beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve("phonon-tts/wasm/phonon_tts_simd_bg.wasm");
  await runtime.default({ module_or_path: await fs.readFile(wasm) });
});

/** The bytes of a file of the voice of the tests, from the asset cache (`pinnedFiles`). */
const file = async (index: number): Promise<Uint8Array> => {
  const pinned = VOICES[PHONON_TEST_VOICE].files[index];
  if (!pinned) throw new Error(`the voice has no file ${String(index)}`);
  const [bytes] = await pinnedFiles(capabilities, options, [pinned]);
  if (!bytes) throw new Error(`no bytes for ${pinned.name}`);
  return bytes;
};

test(
  "the runtime speaks a sentence of CHUNK_WORDS of the longest words in one piece",
  { timeout: 300_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    const [weights, tokenizer, config, voice] = await Promise.all([0, 1, 2, 3].map(file));
    if (!weights || !tokenizer || !config || !voice) throw new Error("a file is missing");
    const model = await runtime.Model.load(weights, tokenizer, config, "q8", "en", "default", [], "cpu");
    // "twenty-three," is 9 tokens: the longest words of the videos.
    const sentence = `${Array.from({ length: CHUNK_WORDS }, () => "twenty-three,")
      .join(" ")
      .slice(0, -1)}.`;
    expect(model.start_generation(model.add_voice(voice), sentence, 0.3, 4_242_424_242_424_242n)).toBe(1);
  },
);

test(
  "a cue of three sentences gets each word start within 120 ms of a forced aligner",
  { timeout: 600_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using lazies = Lazy.scope();
    await using runStorage = memoryStorage();
    const words = LONG.split(" ");
    const sentences = [0, 19, 30];
    const speech = await narrators({ ...capabilities, runStorage }, options)
      .of(PHONON_TEST_VOICE, "en")
      .speak(words, { plain: words, sentences, sentencePause: 1 });
    expect(speech.words).toHaveLength(words.length);
    const off = speech.words.map((word, i) => Math.abs(word / speech.sampleRate - (ALIGNED[i] ?? 0)));
    expect(Math.max(...off)).toBeLessThan(0.12);
  },
);

test(
  "a cue gives the same samples in a new narrator, and its clock is the clock of its speech",
  { timeout: 600_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using runStorage = memoryStorage();
    const words = ["It", "runs.", "Then", "it", "stops."];
    const text = { plain: words, sentences: [0, 2], sentencePause: 1 };
    const first = narrators({ ...capabilities, runStorage }, options).of(PHONON_TEST_VOICE, "en");
    const timing = await first.time(words, text);
    const speech = await first.speak(words, text);
    const again = await narrators({ ...capabilities, runStorage }, options)
      .of(PHONON_TEST_VOICE, "en")
      .speak(words, text);
    expect(hash(again.samples)).toBe(hash(speech.samples));
    expect(timing).toEqual({
      samples: speech.samples.length,
      sampleRate: 24_000,
      words: speech.words,
      sentences: speech.sentences,
      sounds: speech.sounds,
    });
    // Each word has a start, in order, inside the speech.
    const starts = speech.words;
    expect(starts).toEqual(starts.toSorted((a, b) => a - b));
    expect(starts.at(-1)).toBeLessThan(speech.samples.length);
  },
);

test(
  "the script cue of a project gives the narrator its plain words and its sentences",
  { timeout: 600_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using runStorage = memoryStorage();
    const host = {
      frames: (made: Error) => stackFrames(engine, made),
      name: (name: string) => path.basename(name),
      exists: () => true,
    };
    const chapter = AulaChapter({
      id: "units",
      heading: say`Units`,
      metaphor: "a pipe",
      camera: "off",
      timeline: () => [paragraph({}, {}), say`It takes 50 ms. Then it stops.`, show`a hold``25%`],
    });
    const project = await resolvedVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "pipes",
        music: false,
        title: say`Pipes`,
        chapters: [lazy(chapter)],
      }),
    );
    const read = readChapter(project, 1, { host });
    if (read.value == null) throw new Error("the chapter did not read");
    const cue = narrationScript(engine, project, [read.value])[1]?.[1];
    if (cue == null) throw new Error("the script has no paragraph");
    const speech = await narrators({ ...capabilities, runStorage }, options)
      .of(PHONON_TEST_VOICE, "en")
      .speak(cue.words, cue);
    expect(speech.words).toHaveLength(cue.words.length);
  },
);

/** The paragraph cue of a project with the say `item` and the lexicon `lexicon`. */
const cueOf = async (item: TimelineItem, lexicon: Lexicon) => {
  const host = {
    frames: (made: Error) => stackFrames(engine, made),
    name: (name: string) => path.basename(name),
    exists: () => true,
  };
  const timeline = () => [paragraph({}, {}), item, show`a hold``25%`];
  const chapter = AulaChapter({ id: "names", heading: say`Names`, metaphor: "a card", camera: "off", timeline });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "names",
      music: false,
      title: say`Names`,
      theme: { narration: { lexicon } },
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, { host });
  if (read.value == null) throw new Error("the chapter did not read");
  const cue = narrationScript(engine, project, [read.value])[1]?.[1];
  if (cue == null) throw new Error("the script has no paragraph");
  return cue;
};

// A reading has a say for every provider and phonemes for aula (#1132): the voices of aula speak
// the phonemes, and the voices of Phonon the say.
test("each voice speaks the reading of the lexicon for its provider", { timeout: 600_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  await using runStorage = memoryStorage();
  const lexicon: Lexicon = { Felix: { say: "Fee-lix", phonemes: { aula: "fˈilɪks" } } };
  const both = await cueOf(say`Felix runs.`, lexicon);
  const written = await cueOf(say`Felix runs.`, {});
  const aulaOnly = await cueOf(say`${pronounce("Felix", { phonemes: { aula: "fˈilɪks" } })} runs.`, {});
  const phononOnly = await cueOf(say`Fee-lix runs.`, {});
  const speak = async (voice: "aula/aula" | typeof PHONON_TEST_VOICE, cue: typeof both) =>
    hash(
      (
        await narrators({ ...capabilities, runStorage }, options)
          .of(voice, "en")
          .speak(cue.words, cue)
      ).samples,
    );
  const aula = await Promise.all([both, aulaOnly, written].map((cue) => speak("aula/aula", cue)));
  expect(aula[0]).toBe(aula[1]);
  expect(aula[0]).not.toBe(aula[2]);
  const phonon = await Promise.all([both, phononOnly, written].map((cue) => speak(PHONON_TEST_VOICE, cue)));
  expect(phonon[0]).toBe(phonon[1]);
  expect(phonon[0]).not.toBe(phonon[2]);
});

// A worker of the page's pool runs each cue of the Phonon voices with `narratorsOf` (#1049): a pick
// of a second Phonon voice uses the runtime and the model that the first voice loaded, and reads
// only its own voice file.
test(
  "the narrators of one worker speak Maeve, then Hugh, with one runtime and one model",
  { timeout: 600_000 },
  async () => {
    await using run = await videoRun(await nodeEngine());
    await using runStorage = memoryStorage();
    const files = narratorParts(capabilities, options);
    let runtimes = 0;
    /** The reads of each file, by its path. */
    const reads = new Map<string, number>();
    const parts: NarratorParts = {
      aulaVoice: (language) => files.aulaVoice(language),
      file: (pinned) => {
        reads.set(pinned.sha256, (reads.get(pinned.sha256) ?? 0) + 1);
        return files.file(pinned);
      },
      phonon: () => {
        runtimes += 1;
        return files.phonon();
      },
    };
    const worker = narratorsOf({ ...tested, runStorage }, parts);
    const words = ["It", "runs."];
    const text = { plain: words, sentences: [0], sentencePause: 1 };
    const maeve = await worker.of(PHONON_TEST_VOICE, "en").speak(words, text);
    const hugh = await worker.of(PHONON_SECOND_VOICE, "en").speak(words, text);
    expect(hash(hugh.samples)).not.toBe(hash(maeve.samples));
    expect(runtimes).toBe(1);
    const model = VOICES[PHONON_TEST_VOICE].files.slice(0, 3);
    const voiceFiles = [VOICES[PHONON_TEST_VOICE].files[3], VOICES[PHONON_SECOND_VOICE].files[3]];
    expect(VOICES[PHONON_SECOND_VOICE].files.slice(0, 3)).toEqual(model);
    expect(Object.fromEntries(reads)).toEqual(
      Object.fromEntries([...model, ...voiceFiles].map((pinned) => [pinned?.sha256 ?? "", 1])),
    );
  },
);
