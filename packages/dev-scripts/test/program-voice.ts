// The speech of a test: the aula program (packages/aula-cli/test/program/run.ts) makes it, as it does for a person.
import * as fs from "node:fs/promises";
import path from "node:path";

import type { Capabilities } from "@beff/diy";
import { getEngine, type NarrationLanguage, type RunStorageCapability } from "aula-engine";
import type { SpeechSentence, VideoTimes } from "aula-engine/contract";
import type { PageData } from "aula-engine/site";
import { cueSentences, type CueText, type Speak } from "aula-engine/test";

import { aula, cachesWith, NO_PROGRAMS, temporary, writeFiles } from "../../aula-cli/test/program/run.ts";

const newCache = await cachesWith("en", "pt-BR", "es");

/** The files of a project of one chapter in `language`, which says `texts`. */
const project = (language: NarrationLanguage, texts: readonly string[]): Record<string, string> => ({
  "aula.json": JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language }),
  "theme.ts": "export default {};",
  "index.ts": `import { AulaVideo, say } from "@beff/aula";
export default AulaVideo({ id: "video", music: false, title: say\`One\`, storyboard: "",
  thumbnail: () => import("./thumbnail.ts"), chapters: [() => import("./chapter.ts")] });`,
  "thumbnail.ts": `import { AulaThumbnail, m } from "@beff/aula";
export default AulaThumbnail(() => m.Square());`,
  "chapter.ts": `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({ id: "chapter", heading: say\`One\`, metaphor: "a square", ambientMotion: "off",
  timeline: () => [paragraph(), ${texts.map((text) => `say\`${text}\``).join(", ")},
    show\`a square\`\`50%\`((s) => { s.play(m.FadeIn(m.Square())); })] });`,
});

/** The speech of the sentences of `cues` by the default voice of `language`, which `aula build --prebuilt` keeps in the asset
 * cache. */
export async function programSpeech(
  capabilities: Capabilities<RunStorageCapability>,
  language: NarrationLanguage,
  cues: readonly CueText[],
): Promise<Speak> {
  await using temp = await temporary();
  const { site, tts } = getEngine(capabilities);
  const sentences = cues.flatMap((cue) => cueSentences(capabilities, cue));
  await writeFiles(
    temp.at("project"),
    project(
      language,
      sentences.map(({ plain }) => plain),
    ),
  );
  const env = { ...NO_PROGRAMS, AULA_CACHE: await newCache(temp.at("cache")) };
  const options = { cwd: temp.at("project"), out: temp.at("out"), input: "", env };
  const { code, stderr } = await aula(["build", temp.at("out", "site"), "--prebuilt"], options);
  if (code !== 0) throw new Error(stderr);
  const folder = temp.at("cache", "aula-speech");
  const names = await fs.readdir(folder);
  const speech = new Map(
    await Promise.all(names.map(async (name) => [name, await fs.readFile(path.join(folder, name))] as const)),
  );
  return (sentence) => {
    const bytes = speech.get(tts.speechHash(site.defaultVoice(language), language, sentence));
    if (bytes == null) throw new Error(`no speech of ${sentence.plain}`);
    return Promise.resolve(tts.readSpeech(bytes));
  };
}

/** A sentence that `aula build` measures and saves for the voice of a page, with the time that it predicted before. */
interface SavedSentence extends SpeechSentence {
  predicted: { samples: number; words: readonly number[] };
}

/** The sentences `texts` as `aula build` saves them. */
export async function savedSentences(
  capabilities: Capabilities<RunStorageCapability>,
  language: NarrationLanguage,
  texts: readonly string[],
): Promise<SavedSentence[]> {
  await using temp = await temporary();
  await writeFiles(temp.at("project"), project(language, texts));
  const env = { ...NO_PROGRAMS, AULA_CACHE: await newCache(temp.at("cache")) };
  const options = { cwd: temp.at("project"), out: temp.at("out"), input: "", env };
  const { code, files, stderr } = await aula(["build", temp.at("out", "site")], options);
  if (code !== 0) throw new Error(stderr);
  const page = /<script id="aula-page" type="application\/json">(.*?)<\/script>/su.exec(
    String(files.get("site/index.html")),
  );
  const data: PageData = JSON.parse(page?.[1] ?? "");
  const [times] = Object.values(data.videos["video"]?.times ?? {});
  const { chapters }: VideoTimes = JSON.parse(String(files.get(`site/aula-mix/${times ?? ""}`)));
  const sentences = chapters.flatMap(({ sound }) =>
    sound.kind === "spoken" ? sound.cues.flatMap((cue) => cue.sentences) : [],
  );
  const { site, tts } = getEngine(capabilities);
  const [version] = await fs.readdir(temp.at("cache", "aula-times"));
  // The first sentence is the heading.
  const saved = sentences.slice(-texts.length).entries();
  // `await`: the folder closes when this function returns.
  return await Promise.all(
    Array.from(saved, async ([i, sentence]) => {
      const plain = texts[i] ?? "";
      const name = tts.speechHash(site.defaultVoice(language), language, { words: plain.split(" "), plain });
      const file = temp.at("cache", "aula-times", version ?? "", `${name}.json`);
      const time: { spoken: SavedSentence["predicted"] } = JSON.parse(await fs.readFile(file, "utf8"));
      return { ...sentence, predicted: time.spoken };
    }),
  );
}
