// The voice of the aula program, in native code, against that of a page, in WebAssembly. The kernels of the two add in
// another order, so the samples are not equal: a sentence has the same number of samples, and audio within the quality
// gates of a weight file (`GATES`). The page speaks what `aula build` saved for it (`BrowserVoice`): the build measured the
// speech, so the number of samples of each sentence is exact. The other tests speak with the engine (`liveNarrator`), which
// reads the text itself: its clock is that of the program too.
import * as fs from "node:fs/promises";
import path from "node:path";

import { videoRun } from "@beff/aula";
import { getEngine, type NarrationLanguage, type Sentence } from "aula-engine";
import { BrowserVoice } from "aula-engine/browser-voice";
import type { SavedSite, SpeechSentence, VideoTimes } from "aula-engine/contract";
import { pageEngine } from "aula-engine/test";
import { liveNarrator } from "aula-voice";
import { expect, test } from "vitest";

import { aula, newCache, NO_PROGRAMS, temporary, writeFiles } from "../../aula-cli/test/program/run.ts";
import { sharedStorage, voiceBag } from "../../dev-scripts/assets.ts";
import { difference, GATES, medianFrameSnr } from "../src/fixtures.ts";
import { logMelDifference } from "../src/mel.ts";

const TEXTS: readonly (readonly [NarrationLanguage, string])[] = [
  ["en", "One request, three layers."],
  ["en", "Why does the move wait until the first word of its paragraph, and not start before?"],
  ["pt-BR", "Por que a jogada espera a primeira palavra da sua frase?"],
  ["es", "¿Por qué espera la jugada a la primera palabra de su frase?"],
];

/** The files of a repository of one chapter in `language`, which says `texts`. */
const repository = (language: NarrationLanguage, texts: readonly string[]): Record<string, string> => ({
  "aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language }),
  "theme.ts": "export default {};",
  "index.ts": `import { AulaVideo, say } from "@beff/aula";
export default AulaVideo({ id: "video", music: false, title: say\`One\`, storyboard: "",
  thumbnail: () => import("./thumbnail.ts"), chapters: [() => import("./chapter.ts")] });`,
  "thumbnail.ts": `import { AulaThumbnail, m } from "@beff/aula";
export default AulaThumbnail(() => m.Square());`,
  "chapter.ts": `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({ id: "chapter", heading: say\`One\`, metaphor: "a square", camera: "off",
  timeline: () => [paragraph(), ${texts.map((text) => `say\`${text}\``).join(", ")},
    show\`a square\`\`50%\`((s) => { s.play(m.FadeIn(m.Square())); })] });`,
});

test("the program speaks as a page does", { tags: ["program"], timeout: 240_000 }, async () => {
  const tested = await pageEngine();
  await using _run = await videoRun(tested);
  await using temp = await temporary();
  const { site, tts } = getEngine(tested);
  const missing = TEXTS.flatMap(([language, plain]) => {
    const sentence: Sentence = { words: plain.split(" "), plain };
    return tts.siteSpeech(language, [["video", [site.defaultVoice(language)]]], [["video", [sentence]]]);
  });
  await fs.writeFile(temp.at("missing.json"), JSON.stringify(missing));
  const out = temp.at("out");
  const env = { ...NO_PROGRAMS, AULA_CACHE: await newCache(temp.at("cache")) };
  // The program speaks each of these voices itself: it calls no server.
  const args = ["narrate", temp.at("missing.json"), out, "--narrator-url", "http://127.0.0.1:9"];
  const ran = await aula(args, { cwd: temp.at(), out, input: "", env });
  expect([ran.code, ran.files.size]).toEqual([0, TEXTS.length]);

  /** The sentences of `texts` as `aula build` saves them for the page. */
  const savedSentences = async (language: NarrationLanguage, texts: readonly string[]): Promise<SpeechSentence[]> => {
    await writeFiles(temp.at(language), repository(language, texts));
    const { code, files } = await aula(["build", path.join(out, "site")], {
      cwd: temp.at(language),
      out,
      input: "",
      env,
    });
    expect(code).toBe(0);
    const page = /<script id="aula-page" type="application\/json">(.*?)<\/script>/su.exec(
      String(files.get("site/index.html")),
    );
    const start: { host: { saved: SavedSite } } = JSON.parse(page?.[1] ?? "");
    const [times] = Object.values(start.host.saved.videos["video"]?.times ?? {});
    const { chapters }: VideoTimes = JSON.parse(String(files.get(`site/aula-mix/${times ?? ""}`)));
    const sentences = chapters.flatMap(({ sound }) =>
      sound.kind === "spoken" ? sound.cues.flatMap((cue) => cue.sentences) : [],
    );
    // The first one is the heading.
    return sentences.slice(-texts.length);
  };
  const capabilities = voiceBag(sharedStorage);
  const pages = new Map<string, Float32Array>();
  for (const [language, texts] of Map.groupBy(TEXTS, ([one]) => one)) {
    const file = site.voiceFiles(language)[0];
    const weights = file == null ? null : await capabilities.assets.hosted(file);
    if (weights?._tag !== "Right") throw new Error(`no weight file of ${language}`);
    const voice = await BrowserVoice.load(capabilities, weights.right);
    const plains = texts.map(([, plain]) => plain);
    for (const [index, { samples, sound, tokens, frames }] of (await savedSentences(language, plains)).entries()) {
      const spoken = voice.speak(Uint32Array.from([...sound, ...tokens, ...frames]));
      expect(spoken).toHaveLength(samples);
      pages.set(plains[index] ?? "", spoken);
    }
  }
  for (const { hash, key } of missing) {
    const native = tts.readSpeech(ran.files.get(hash) ?? new Uint8Array());
    const engine = await liveNarrator(capabilities, key.language).speak(key.sentence);
    expect([native.samples.length, [...native.words]]).toEqual([engine.samples.length, [...engine.words]]);
    // Both as a stored speech: its samples have 16 bits, and that rounding is most of what a silent margin has.
    const samples = pages.get(key.sentence.plain) ?? new Float32Array();
    const page = tts.readSpeech(tts.speechBytes({ samples, words: native.words }));
    expect(page.samples).toHaveLength(native.samples.length);
    const [ours, theirs] = [Float32Array.from(native.samples), Float32Array.from(page.samples)];
    const frames = medianFrameSnr(ours, theirs);
    const whole = difference(ours, theirs).snr;
    const mel = logMelDifference(ours, theirs);
    console.log(
      `${key.language}, ${String(ours.length)} samples: median frame SNR ${frames.toFixed(1)} dB, whole SNR ${whole.toFixed(1)} dB, log-mel ${mel.mean.toFixed(3)} / p99 ${mel.p99.toFixed(3)} dB`,
    );
    expect(frames).toBeGreaterThanOrEqual(GATES.medianFrameSnr);
    expect(whole).toBeGreaterThanOrEqual(GATES.wholeSnr);
    expect(mel.mean).toBeLessThanOrEqual(GATES.logMelMean);
    expect(mel.p99).toBeLessThanOrEqual(GATES.logMelP99);
  }
});
