// The cut of each sentence of a voice of aula is at the sound that its audio has (ADR 59). In each language,
// the predicted time of a sentence is near the time of its audio. The cut keeps the quiet sound around the
// sentence (#1075): soft onsets (/h/, /f/, /s/, /ʃ/, a vowel) and the decay of the last sound. The aula program speaks
// sentences with soft onsets and soft ends, and the voice of a page gives all the audio of the model for each one:
// every 10 ms frame of it above -60 dBFS is in the speech. A wait for the first word of a later
// sentence (#1084) comes before the margin of that sentence, so the silence never splits a soft onset from its
// word. The voice of the page has no equalizer here: the equalizer is after the cut, and it changes each sample.
//
// Each move of the method starts 0.1 s before the viewer hears the first word of its `say`. The test narrates and
// draws a chapter, and finds the sound of each word by its level in the audio of the chapter: it does not
// use the word times of the engine.
//
// `pnpm test` runs it with the narration tests.

import { fault, Lazy, stackFrames, videoText } from "aula-engine";
import { PreparedVoice } from "@beff/aula-voice/prepared";
import { AulaChapter, m, type NarrationLanguage, say, show } from "@beff/aula";
import { readChapter, renderChapter, videoRun } from "@beff/aula/commands";
import { paragraph } from "@beff/aula-method";
import { expect, test } from "vitest";

import { predictedWords, programSpeech, savedSentences, spokenList } from "@beff/aula-cli/test/program-voice";
import { resolvedVideo, textOf } from "@beff/aula/test";
import { spokenSamples } from "./test-inputs.ts";
import {
  type ScriptCue,
  cueSpeech,
  narratedChapter,
  narratedChapters,
  narrationScript,
  pageEngine,
  type Speak,
  voiceWeights,
} from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** Sentences with soft onsets and soft ends. */
const SENTENCES = {
  en: ["He has a plan.", "Five steps follow.", "Shapes move.", "All of it.", "So the model learns."],
  // The sound of a nasal end goes on for a long time.
  "pt-BR": ["Isso faz sentido.", "Fomos felizes.", "A chave é essa.", "Capim.", "Bom?", "Um."],
  es: ["Hay seis pasos.", "Fuimos felices.", "La clave es esa."],
} as const satisfies Record<NarrationLanguage, readonly string[]>;

/** A `say` of a chapter, and its text. */
const sayOf = (text: TemplateStringsArray) => ({ plain: text.join(""), item: say(text) });

/** A sentence for each kind of first sound of a move: a vowel with stress, another vowel, a plosive, a fricative, a nasal
 * and a liquid. They are short: the program speaks all of each one, and the test looks only at its start. */
const SAID = {
  en: [
    sayOf`All of it.`,
    sayOf`A bank pays.`,
    sayOf`People pay.`,
    sayOf`She pays.`,
    sayOf`Money moves.`,
    sayOf`Rates go up.`,
  ],
  "pt-BR": [
    sayOf`Essa conta.`,
    sayOf`O banco paga.`,
    sayOf`Todo mês.`,
    sayOf`Sua conta.`,
    sayOf`Mais dinheiro.`,
    sayOf`Lucros sobem.`,
  ],
  es: [
    sayOf`Ella paga.`,
    sayOf`El banco paga.`,
    sayOf`Todo cambia.`,
    sayOf`Sube hoy.`,
    sayOf`Más dinero.`,
    sayOf`La tasa sube.`,
  ],
} as const satisfies Record<NarrationLanguage, readonly unknown[]>;
/** The heading of the chapter of the moves. */
const HEADING = {
  en: sayOf`Banks`,
  "pt-BR": sayOf`Bancos`,
  es: sayOf`Bancos`,
} as const satisfies Record<NarrationLanguage, unknown>;
/** The first sentence of the cues with a wait. */
const BEFORE = {
  en: "It runs.",
  "pt-BR": "Tudo funciona.",
  es: "Todo funciona.",
} as const satisfies Record<NarrationLanguage, string>;

/** The samples a second of the sound of a video. */
const RATE = 48_000;
/** Samples of a 10 ms frame. */
const FRAME = RATE / 100;
/** -60 dBFS: the level of the quiet sound that must stay. */
const QUIET = 10 ** (-60 / 20);
/** The samples that the engine keeps before and after the sound of a sentence (`LEAD_MARGIN` and `TRAIL_MARGIN` of
 * crates/aula-script/src/pace.rs). */
const LEAD = 0.15 * RATE;
const TRAIL = 0.2 * RATE;
/** The seconds between two sentences of the default theme (`sentencePauseSeconds`), from sound to sound. */
const PAUSE = 1;
/** Samples of a frame of the model: 12.5 ms. */
const HOP = RATE / 80;

/** The first and the last sample of the 10 ms frames of `raw` above -60 dBFS RMS. */
function quietSpan(raw: Float32Array): { start: number; end: number } {
  let start = -1;
  let end = -1;
  for (let at = 0; at + FRAME <= raw.length; at += FRAME) {
    let power = 0;
    for (let i = at; i < at + FRAME; i++) power += (raw[i] ?? 0) ** 2;
    if (Math.sqrt(power / FRAME) > QUIET) {
      if (start < 0) start = at;
      end = at + FRAME;
    }
  }
  return { start, end };
}

/** The place of the first tensor of a weight file whose header has `length` bytes. */
const tensorsAt = (length: number): number => Math.ceil((8 + length) / 16) * 16;

/** The weight file `file` ("AVW2", crates/aula-voice-tts/src/weights.rs) with no equalizer in its settings: its
 * speech has the samples of the model. */
function withoutEqualizer(file: Uint8Array): Uint8Array {
  const length = new DataView(file.buffer, file.byteOffset).getUint32(4, true);
  const settings: unknown = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + length)));
  const header = new TextEncoder().encode(
    JSON.stringify(settings, (key, value: unknown) => (key === "eq" ? undefined : value)),
  );
  const tensors = file.subarray(tensorsAt(length));
  const out = new Uint8Array(tensorsAt(header.length) + tensors.length);
  out.set(file.subarray(0, 4));
  new DataView(out.buffer).setUint32(4, header.length, true);
  out.set(header, 8);
  out.set(tensors, tensorsAt(header.length));
  return out;
}

/** The voice of a page for `language`, with no equalizer (`withoutEqualizer`). */
const plainVoice = async (language: NarrationLanguage): Promise<PreparedVoice> =>
  PreparedVoice.load((url) => tested.assets.wasm(url), withoutEqualizer(await voiceWeights(language)));

/** A cue of one paragraph that says `sentences`, with a second between them. */
function cueOf(sentences: readonly string[]): ScriptCue {
  const words = sentences.map((sentence) => sentence.split(" "));
  const starts = words.map((_, i) => words.slice(0, i).flat().length);
  return {
    text: sentences.join(" "),
    words: words.flat(),
    plain: words.flat(),
    ipa: [],
    sentences: starts,
    sentencePause: 1,
    says: [],
    kind: "paragraph",
    spoken: true,
    readSeconds: 0,
    pause: 0,
  };
}

/** The speech of each language, from one build for all the tests of this file. */
const speeches = new Map<NarrationLanguage, Promise<Speak>>();

/** The speech of all the sentences of this file in `language`. The first test that needs it runs the build. */
function speechOf(language: NarrationLanguage): Promise<Speak> {
  const texts = [
    `${HEADING[language].plain}.`,
    BEFORE[language],
    ...SENTENCES[language],
    ...SAID[language].map(({ plain }) => plain),
  ];
  const made =
    speeches.get(language) ??
    programSpeech(
      language,
      texts.map((text) => cueOf([text])),
    );
  speeches.set(language, made);
  return made;
}

test.for(["en", "pt-BR", "es"] as const)(
  "%s: the predicted time is near the time of the audio, and the cut keeps the quiet sound around each sentence",
  { tags: ["program"], timeout: 30_000 },
  async (language) => {
    await using _run = await videoRun(await pageEngine());
    const speak = await speechOf(language);
    const saved = await savedSentences(language, SENTENCES[language]);
    // One more sentence: its start gives the end of the last one.
    const predicted = await predictedWords(language, [...SENTENCES[language], "Um."]);
    const voice = await plainVoice(language);
    for (const [i, plain] of SENTENCES[language].entries()) {
      const sentence = { words: plain.split(" "), plain, ipa: [] };
      const speech = await speak(sentence);
      const spoken = saved[i] ?? fault(`no saved sentence for ${plain}`, "build it");
      const { samples, sound, frames } = spoken;
      expect(speech.samples).toHaveLength(samples);
      // The voice does not end a sentence exactly where its lengths say: the largest difference that we measured in
      // 67 sentences of the three languages is 0.17 s. A word inside a sentence has the same place in the audio in
      // both, but its time counts from the start of the sound: the measured start and the predicted one differ by at
      // most 0.06 s in these sentences. The predicted times are those of frames, so they add 0.017 s at most.
      const [starts = [], [next = 0] = []] = predicted.slice(i);
      const [start = 0] = starts;
      expect(Math.abs((samples - LEAD - TRAIL) / RATE + PAUSE - (next - start))).toBeLessThanOrEqual(0.2);
      expect(speech.words).toHaveLength(starts.length);
      for (const [word, at] of starts.entries())
        expect(Math.abs(((speech.words[word] ?? 0) - LEAD) / RATE - (at - start))).toBeLessThanOrEqual(0.07);
      // All the audio of the model: a sound from its first sample to its last one has all of it between the margins.
      const length = frames.reduce((sum, count) => sum + count, 0) * HOP;
      const whole = voice.speak(spokenList(spoken, [0, length]));
      const quiet = quietSpan(whole.slice(LEAD, LEAD + length));
      // Every frame above -60 dBFS is in the speech, and not in the outer 10 ms of its margins, which fade.
      expect(quiet.start).toBeGreaterThanOrEqual(sound[0] - LEAD + FRAME);
      expect(quiet.end).toBeLessThanOrEqual(sound[1] + TRAIL - FRAME);
    }
  },
);

test(
  "a wait at the first word of a later sentence comes before the margin of that sentence",
  { tags: ["program"], timeout: 10_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    // Two sentences with soft onsets: the wait placement is the same for every sentence.
    const cues = SENTENCES.en.slice(0, 2).map((second) => cueOf([BEFORE.en, second]));
    const speak = await speechOf("en");
    const said = cues.map(async (cue) => ({ cues: [cue], speeches: [await cueSpeech(cue, speak)] }));
    for (const narrated of narratedChapters(await Promise.all(said))) {
      const { narration } = narrated;
      const samples = spokenSamples(narrated);
      const start = narration.cues[0]?.sentences[1];
      if (start?.word !== 2) throw new Error("no start of the second sentence");
      // The first word of the second sentence is after the margin.
      expect(narration.cues[0]?.words[2]?.start).toBe(start.start + LEAD);
      // One second of wait there, as the engine puts it for a move.
      const wait = { sample: start.start, samples: RATE };
      // The chapter with the wait: silence at its sample, as the engine places the pieces of the
      // speech around a wait.
      const heard = new Float32Array(samples.length + wait.samples);
      heard.set(samples.subarray(0, wait.sample));
      heard.set(samples.subarray(wait.sample), wait.sample + wait.samples);
      // Before the wait: the pause, with no sound above -60 dBFS.
      expect(quietSpan(heard.slice(wait.sample - LEAD, wait.sample)).start).toBe(-1);
      // After the wait: all the sound of the second sentence, with its soft onset.
      expect(quietSpan(heard.slice(wait.sample + wait.samples)).start).toBeGreaterThan(0);
    }
  },
);

/** -40 dBFS: the level of a sound that the viewer hears. */
const HEARD = 10 ** (-40 / 20);

/** The first second at or after `from` where 5 ms of `samples` are above -40 dBFS RMS, in steps of 1 ms. */
function soundAfter(samples: Float32Array, from: number): number {
  const [step, half] = [RATE / 1000, RATE / 400];
  for (let at = Math.round(from * RATE); at + half <= samples.length; at += step) {
    let power = 0;
    for (let i = Math.max(at - half, 0); i < at + half; i++) power += (samples[i] ?? 0) ** 2;
    if (Math.sqrt(power / (2 * half)) > HEARD) return at / RATE;
  }
  throw new Error(`no sound after ${String(from)} s`);
}

test.for(["en", "pt-BR", "es"] as const)(
  "%s: a move starts 0.1 s before the viewer hears its word",
  { tags: ["program"], timeout: 10_000 },
  async (language) => {
    await using _run = await videoRun(await pageEngine());
    await using _lazies = Lazy.scope();
    const chapter = AulaChapter({
      id: "banks",
      heading: HEADING[language].item,
      metaphor: "a vault",
      ambientMotion: "off",
      timeline: () => [
        paragraph`a bank keeps a part of each deposit`({ sources: [] }),
        ...SAID[language].flatMap(({ item }) => [
          item,
          show`a circle fades in``25%`((s) => {
            s.play(m.FadeIn(m.Circle({ radius: 1 })), { runTime: 0.2 });
          }),
        ]),
      ],
    });
    const project = await resolvedVideo({ title: "Banks", chapters: [chapter], language });
    const host = {
      frames: (made: Error) => stackFrames(tested, made),
      name: (name: string) => name,
      exists: () => true,
    };
    const text = readChapter(project, 1, { host }).value;
    if (text == null) throw new Error("the chapter did not read");
    const cues = narrationScript(language, videoText(project, [textOf(project, 0), text], host))[1] ?? [];
    const speak = await speechOf(language);
    const said = [];
    for (const cue of cues) said.push(await cueSpeech(cue, speak));
    const narrated = narratedChapter(cues, said);
    const drawn = renderChapter(project, 1, { host, narration: narrated.narration }).value;
    if (drawn == null) throw new Error("the chapter did not draw");
    // The audio of the chapter: each piece of a speech at its place.
    const samples = new Float32Array(drawn.timeline.samples);
    for (const [i, cue] of drawn.timeline.cues.entries())
      for (const piece of cue.pieces)
        samples.set(said[i]?.samples.subarray(piece.from, piece.from + piece.samples) ?? [], piece.at);
    const starts = [...drawn.timeline.moves].map((frame) => frame / 60);
    expect(starts).toHaveLength(SAID[language].length);
    const leads = starts.map((start) => soundAfter(samples, start) - start);
    console.log(`${language}: the leads are ${leads.map((lead) => (lead * 1000).toFixed(0)).join(", ")} ms`);
    // The engine finds the start of the sound in steps of 10 ms, and a move starts at a frame of 17 ms.
    for (const lead of leads) expect(Math.abs(lead - 0.1)).toBeLessThanOrEqual(0.02);
  },
);
