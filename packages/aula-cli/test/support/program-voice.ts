// The speech of a test: the aula program (run.ts) makes it, as it does for a person.
import * as fs from "node:fs/promises";
import path from "node:path";

import type { Lexicon } from "aula-engine";
import type { SpeechSentence, VideoTimes, NarrationLanguage } from "aula-contract";
import type { PageData } from "aula-engine/site";
import { cueSentences, type CueText, type Speak, speechName, storedSpeech } from "aula-engine/test";

import { aulaJson, videoIn } from "./aula-json.ts";
import { aula, cachesWith, NO_PROGRAMS, temporary, writeFiles } from "./run.ts";

const newCache = await cachesWith("en", "pt-BR", "es");

/** The files of a project of one chapter in `language`, which says `texts` with the readings of `lexicon`. */
const project = (language: NarrationLanguage, texts: readonly string[], lexicon: Lexicon): Record<string, string> => ({
  "aula.json": aulaJson({ video: { title: "One", ...videoIn(".", "chapter.ts") } }, { language }),
  "theme.ts": `export default { narration: { lexicon: ${JSON.stringify(lexicon)} } };`,
  "thumbnail.ts": `import { AulaDrawing, m } from "@beff/aula";
export default AulaDrawing(() => m.Square());`,
  "chapter.ts": `import { AulaChapter, m, paragraph, pronounce, say, show } from "@beff/aula";
export default AulaChapter({ id: "chapter", heading: say\`One\`, metaphor: "a square", ambientMotion: "off",
  timeline: () => [paragraph(), ${texts.map((text) => `say\`${text}\``).join(", ")},
    show\`a square\`\`50%\`((s) => { s.play(m.FadeIn(m.Square())); })] });`,
});

/** The speech of the sentences of `cues` by the default voice of `language`. */
export const programSpeech = (language: NarrationLanguage, cues: readonly CueText[]): Promise<Speak> =>
  writtenSpeech(
    language,
    cues.flatMap(cueSentences).map(({ plain }) => plain),
    {},
  );

/** A project in a temporary folder, with an asset cache of its own. */
async function speaking(language: NarrationLanguage) {
  const temp = await temporary();
  const env = { ...NO_PROGRAMS, AULA_CACHE: await newCache(temp.at("cache")) };
  return {
    /** Builds the site of the project with a chapter that says `texts`, and gives its files. */
    build: async (texts: readonly string[], lexicon: Lexicon, ...options: string[]): Promise<Map<string, Buffer>> => {
      await writeFiles(temp.at("project"), project(language, texts, lexicon));
      const at = { cwd: temp.at("project"), out: temp.at("out"), input: "", env };
      const { code, stdout, stderr, files } = await aula(["build", temp.at("out", "site"), ...options], at);
      if (code !== 0) throw new Error(`${stdout}${stderr}`);
      return files;
    },
    /** The speech in the asset cache. */
    speech: async (): Promise<Speak> => {
      const folder = temp.at("cache", "aula-speech");
      const names = await fs.readdir(folder);
      const speech = new Map(
        await Promise.all(names.map(async (name) => [name, await fs.readFile(path.join(folder, name))] as const)),
      );
      return (sentence) => {
        const bytes = speech.get(speechName(language, sentence));
        if (bytes == null) throw new Error(`no speech of ${sentence.plain}`);
        return Promise.resolve(storedSpeech(bytes));
      };
    },
    [Symbol.asyncDispose]: () => temp[Symbol.asyncDispose](),
  };
}

/** The speech of the sentences `texts`, as an author writes them, with the readings of `lexicon`: by the default voice of
 * `language`, which `aula build --prebuilt` keeps in the asset cache. */
export async function writtenSpeech(
  language: NarrationLanguage,
  texts: readonly string[],
  lexicon: Lexicon,
): Promise<Speak> {
  await using made = await speaking(language);
  await made.build(texts, lexicon, "--prebuilt");
  return await made.speech();
}

/** The second where each word of each of `texts` starts, as `aula timeline` predicts it. Each text is one sentence. Each word
 * has its own `say`, and the timeline gives the frame where it starts. */
export async function predictedWords(language: NarrationLanguage, texts: readonly string[]): Promise<number[][]> {
  await using temp = await temporary();
  const words = texts.map((text) => text.split(" "));
  await writeFiles(temp.at("project"), project(language, words.flat(), {}));
  const options = { cwd: temp.at("project"), out: temp.at("out"), input: "", env: NO_PROGRAMS };
  const { code, stdout, stderr } = await aula(["timeline", "--video", "video", "--json"], options);
  if (code !== 0) throw new Error(stderr);
  const { chapters }: { chapters: { items: { kind: string; seconds: number }[] }[] } = JSON.parse(stdout);
  const says = chapters.flatMap(({ items }) => items.filter(({ kind }) => kind === "say"));
  return words.map(({ length }) => says.splice(0, length).map(({ seconds }) => seconds));
}

/** The list of `PreparedVoice.speak` for the saved sentence `sentence`, with the sound `sound`. */
export const spokenList = (
  { tokens, frames, words, text }: SpeechSentence,
  sound: readonly [number, number],
): Uint32Array =>
  Uint32Array.from([
    ...sound,
    tokens.length,
    ...tokens,
    ...frames,
    ...words,
    ...Array.from(text, (character) => character.codePointAt(0) ?? 0),
  ]);

/** The speech of the sentences `texts`, and the first `count` of them as `aula build` saves them for a page. The second build finds
 * the speech of the first one. */
export async function speechAndSaved(
  language: NarrationLanguage,
  texts: readonly string[],
  count: number,
): Promise<{ speak: Speak; saved: SpeechSentence[] }> {
  await using made = await speaking(language);
  await made.build(texts, {}, "--prebuilt");
  const files = await made.build(texts.slice(0, count), {});
  const page = /<script id="aula-page" type="application\/json">(.*?)<\/script>/su.exec(
    String(files.get("site/index.html")),
  );
  const data: PageData = JSON.parse(page?.[1] ?? "");
  const [times] = Object.values(data.videos["video"]?.times ?? {});
  const { chapters }: VideoTimes = JSON.parse(String(files.get(`site/aula-mix/${times ?? ""}`)));
  const sentences = chapters.flatMap(({ sound }) =>
    sound.kind === "spoken" ? sound.cues.flatMap((cue) => cue.sentences) : [],
  );
  // The first sentence is the heading.
  return { speak: await made.speech(), saved: sentences.slice(-count) };
}
