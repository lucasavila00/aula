// The true peak of the mixed audio of a video (#824), for aula/dora-pt, the voice of aula with the highest
// peaks. The aula program speaks one chapter in Portuguese. The engine draws it for its waits and mixes it
// with the bed of one seed in one track of the library (#1379): the peak is that of the voice, and the same in
// each track (`chapterMixer`, the mixer of the audio that `aula export` encodes and that the web app plays). The true peak
// (ITU-R BS.1770, 4× oversampling, loudness.ts) is -1 dBTP or lower.
// It gets the stems as the CLI does (assets.ts: the asset cache, downloaded on first use). `pnpm test` runs it with
// the narration tests.

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  videoRun,
} from "@beff/aula";
import { EN, lazy, resolvedVideo } from "@beff/aula/test";
import { getEngine, Lazy, stackFrames, videoText } from "aula-engine";
import { narrationScript, pageEngine } from "aula-engine/test";
import { chapterMixer, loadMusicBed, musicStems, pickBed } from "aula-music";
import { cueSpeech, narratedChapter, type Speech } from "aula-voice";
import { expect, test } from "vitest";

import { loudness, truePeak } from "./loudness.ts";
import { programSpeech } from "./program-voice.ts";

/** The root bag of a test. */
const tested = await pageEngine();

/** The seed of the bed. */
const SEED = "warm-field";
const TRACK = "major-125";
const LANGUAGE = "pt-BR";

test(
  "the mixed audio of a video has a true peak of -1 dBTP or lower",
  { tags: ["program"], timeout: 30_000 },
  async () => {
    await using _run = await videoRun(tested);
    await using _lazies = Lazy.scope();
    const chapter = AulaChapter({
      id: "sound-of-the-language",
      heading: say`O som da língua`,
      metaphor: "a voz que lê cada palavra na sua língua.",
      ambientMotion: "off",
      timeline: () => [
        paragraph(),
        say`A narração lê cada palavra com a voz da sua língua.`,
        say`Por que o backend demora 50 ms para responder?`,
        paragraph(),
        say`Em 2024, o coração da manhã guarda cada arquivo com carinho.`,
        say`O filho caminha pela terra e sonha com o ferro do carro.`,
        show`um quadrado aparece``25%`((s) => {
          s.play(m.FadeIn(m.Square()));
        }),
      ],
    });
    const project = await resolvedVideo(
      AulaVideo({
        id: "peak",
        storyboard: "",
        music: false,
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        title: say`Um vídeo`,
        chapters: [lazy(chapter)],
      }),
      { ...EN, language: LANGUAGE },
    );
    const host = {
      frames: (made: Error) => stackFrames(tested, made),
      name: (name: string) => name,
      exists: () => true,
    };
    const text = readChapter(project, 1, { host }).value;
    if (text == null) throw new Error("the chapter did not read");
    const cues = narrationScript(LANGUAGE, videoText(project, [text], host))[1] ?? [];
    const speak = await programSpeech(tested, LANGUAGE, cues);
    const speeches: Speech[] = [];
    for (const cue of cues) speeches.push(await cueSpeech(tested, cue, speak));
    const { narration } = narratedChapter(tested, cues, speeches);
    const drawn = renderChapter(project, 1, { host, narration }).value;
    if (drawn == null) throw new Error("the chapter did not draw");
    const stems = await musicStems(tested, pickBed(tested, TRACK, SEED).files);
    const bed = loadMusicBed(tested, TRACK, stems, getEngine(tested).catalog.mix);
    const { timeline } = drawn;
    const { sampleRate } = timeline;
    const spoken = speeches.map((one) => one.samples);
    using mixer = chapterMixer(tested, bed, timeline, spoken, 0, 1);
    const samples = mixer.mix(spoken);
    const peak = truePeak(samples);
    console.log(
      `true-peak: ${LANGUAGE}: ${TRACK}: ${(samples.length / sampleRate).toFixed(1)} s, ` +
        `${loudness(samples, sampleRate).toFixed(1)} LUFS, true peak ${peak.toFixed(2)} dBTP`,
    );
    expect(samples.length).toBeGreaterThan(15 * sampleRate);
    expect(peak).toBeLessThanOrEqual(-1);
  },
);
