// The captions of a pt-BR or es video break at the grammatical boundaries of the tagger of its
// language: the build of fixtures/language-pt-br and fixtures/language-es loads the tagger itself,
// with a fake narrator.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  Lazy,
  setNarrationLanguage,
  taggers,
  type EngineCapability,
  type TaggerCapability,
  type TexCapability,
} from "aula-engine";
import { readG2pFile } from "aula-engine/capability";
import type { Speech } from "aula-voice";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import type { BuildState, MusicCapability, VoiceCapability } from "aula-site";
import { host, loadVideo } from "../src/node.ts";
import { localVideos, type NowCapability, type WorkspaceCapability } from "../src/videos.ts";
import { localProject } from "../src/workspace.ts";
import { listedOf } from "./listed.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
// The taggers of the captions of pt-BR and es videos, from the data of their crate, in the engine
// of the tests. Their scope lives as long as the file.
const taggerData = new URL("../../../crates/aula-voice-g2p/data/", import.meta.url);
const taggerCode = { "pt-BR": "pt", es: "es" } as const;
const getTagger = taggers(Lazy.scope(), nodeEngine(), {
  g2pFile: (name) => readG2pFile((url) => fs.readFile(url), name),
  taggerFiles: async (language) => ({
    weights: await fs.readFile(new URL(`tagger_${taggerCode[language]}.bin`, taggerData)),
    labels: await fs.readFile(new URL(`labels_${taggerCode[language]}.txt`, taggerData)),
  }),
});
/** The engine of the tests. */
const engine = await nodeEngine().getEngine();

const RATE = 24_000;
const capabilities = Capabilities.extend(
  nodeEngine(),
  Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } }),
);

/** The fake narrator: 0.3 s of a constant for each word. */
const speak = (words: readonly string[]): Speech => {
  const each = Math.round(0.3 * RATE);
  return {
    samples: new Float32Array(each * words.length).fill(0.1),
    sampleRate: RATE,
    sentences: null,
    words: words.map((_, i) => i * each),
  };
};

/** The lines of each caption block of chapter 1 of the fixture `folder`, when its build is idle. */
async function chapterLines(folder: string): Promise<string[][]> {
  const loaded = await loadVideo(capabilities, (url) => import(url), ROOT, path.join(ROOT, folder), []);
  const local = localProject(engine, loaded, host(capabilities, engine, ROOT, []));
  const built = localVideos(
    Capabilities.create<
      | EngineCapability
      | MusicCapability
      | NowCapability
      | TaggerCapability
      | VoiceCapability
      | WorkspaceCapability
      | TexCapability
    >({
      ...nodeEngine(),
      getTagger,
      musicStems: () => Promise.reject(new Error("the video has no music")),
      now: () => 0,
      voice: { speak: (cue) => Promise.resolve(speak(cue.words)), workers: () => 1 },
      getProjects: () => Promise.resolve({ _tag: "Right", right: listedOf([local]) }),
    }),
  );
  built.rate(RATE);
  const last: { state: BuildState | null | undefined } = { state: null };
  built.build.watch(local.id, {
    changed: (state) => {
      last.state = state;
    },
  });
  built.build.seek(local.id, { chapter: 1, seconds: 0 });
  try {
    await built.idle();
    for (let i = 0; i < 100; i++) await Promise.resolve();
    return (last.state?.video.chapters[1]?.captions ?? []).map((block) => block.lines);
  } finally {
    setNarrationLanguage(engine, "en");
  }
}

// Before the verb `guarda`, and before the link `e` or `con`: by length alone, each would break
// after the first place where both lines fit.
test("the captions of a pt-BR video break where the tags of the pt-BR tagger say", { timeout: 60_000 }, async () => {
  await using run = await videoRun(nodeEngine());
  const lines = await chapterLines("fixtures/language-pt-br");
  expect(lines).toContainEqual(["Em 2024, o coração da manhã", "guarda cada arquivo com carinho."]);
  expect(lines).toContainEqual(["O filho caminha pela terra", "e sonha com o ferro do carro."]);
});

test("the captions of an es video break where the tags of the es tagger say", { timeout: 60_000 }, async () => {
  await using run = await videoRun(nodeEngine());
  const lines = await chapterLines("fixtures/language-es");
  expect(lines).toContainEqual(["En 2024, el corazón de la mañana", "guarda cada archivo con cariño."]);
  expect(lines).toContainEqual(["La narración lee cada palabra", "con la voz de su idioma."]);
});
