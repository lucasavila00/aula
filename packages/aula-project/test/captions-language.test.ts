// The captions of a pt-BR or es video break at the grammatical boundaries of its language: the build
// of fixtures/language-pt-br and fixtures/language-es, with a fake narrator and no hosted file.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  getEngine,
  type RunStorageCapability,
  type TexCapability,
  type Sentence,
  type SentenceSpeech,
} from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/program";
import type { BuildState, VoiceCapability } from "../src/video-types.ts";
import type { EsbuildCapability } from "../src/bundler.ts";
import { loadFixture } from "./bundled-repository.ts";
import { videoBuild } from "../src/videos.ts";
import { localProject } from "../src/loaded-repository.ts";
import { listedOf } from "./listed.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

import { fakeClock } from "./clock.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const tested = await pageEngine();
/** The root bag of the tests. */
const capabilities = Capabilities.create<
  AssetsCapability | EsbuildCapability | FsCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  esbuild: () => import("esbuild-wasm"),
  fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
});
const RATE = 24_000;

/** The videos have no prepared voice. */
const unread = () => Promise.reject(new Error("the voices are not prepared"));

/** The fake narrator: 0.3 s of a constant for each word. */
const speak = ({ words }: Sentence): SentenceSpeech => {
  const each = Math.round(0.3 * RATE);
  return {
    samples: new Float32Array(each * words.length).fill(0.1),
    words: Uint32Array.from({ length: words.length }, (_, i) => i * each),
  };
};

/** The lines of each caption block of chapter 1 of the fixture `folder`, when its build is idle. */
async function chapterLines(folder: string): Promise<string[][]> {
  const loaded = await loadFixture(capabilities, path.join(ROOT, folder));
  const local = localProject(capabilities, loaded.project, loaded.host);
  const built = videoBuild(
    Capabilities.create<AssetsCapability | ClockCapability | RunStorageCapability | TexCapability | VoiceCapability>({
      ...capabilities,
      clock: fakeClock(() => 0),
      voice: { read: unread, times: unread, speak: (sentence) => Promise.resolve(speak(sentence)), workers: () => 1 },
    }),
    { picked: null },
    () => Promise.resolve(listedOf([local])),
    () => Promise.reject(new Error("the video has no music")),
  );
  built.rate(RATE);
  const last: { state: BuildState | null | undefined } = { state: null };
  built.build.watch(local.id, {
    changed: (state) => {
      last.state = state;
    },
  });
  built.build.seek(local.id, { chapter: 1, seconds: 0 });
  await built.idle();
  for (let i = 0; i < 100; i++) await Promise.resolve();
  return (last.state?.video.chapters[1]?.captions ?? []).map((block) => block.lines);
}

// Before the verb `guarda`, and before the link `e` or `con`: by length alone, each would break
// after the first place where both lines fit.
test("the captions of a pt-BR video break at the grammatical boundaries", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(capabilities);
  const lines = await chapterLines("fixtures/language-pt-br");
  expect(lines).toContainEqual(["Em 2024, o coração da manhã", "guarda cada arquivo com carinho."]);
  expect(lines).toContainEqual(["O filho caminha pela terra", "e sonha com o ferro do carro."]);
});

test("the captions of an es video break at the grammatical boundaries", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(capabilities);
  const lines = await chapterLines("fixtures/language-es");
  expect(lines).toContainEqual(["En 2024, el corazón de la mañana", "guarda cada archivo con cariño."]);
  expect(lines).toContainEqual(["La narración lee cada palabra", "con la voz de su idioma."]);
});

test(
  "the build keeps the voice and sets the notice of the run: a non-commercial voice shows its notice, and a voice change redraws without resolving the entry again",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(capabilities);
    const loaded = await loadFixture(capabilities, path.join(ROOT, "fixtures/language-es"));
    const local = localProject(capabilities, loaded.project, loaded.host);
    let loads = 0;
    const built = videoBuild(
      Capabilities.create<AssetsCapability | ClockCapability | RunStorageCapability | TexCapability | VoiceCapability>({
        ...capabilities,
        clock: fakeClock(() => 0),
        voice: { read: unread, times: unread, speak: (sentence) => Promise.resolve(speak(sentence)), workers: () => 1 },
      }),
      { picked: null },
      () => {
        loads++;
        return Promise.resolve(listedOf([local]));
      },
      () => Promise.reject(new Error("the video has no music")),
    );
    built.rate(RATE);
    const last: { state: BuildState | null | undefined } = { state: null };
    built.build.watch(local.id, {
      changed: (state) => {
        last.state = state;
      },
    });
    const settle = async (): Promise<void> => {
      await built.idle();
      for (let i = 0; i < 200; i++) await Promise.resolve();
    };
    await settle();
    expect(last.state?.voice).toBe("aula/dora-es");
    expect(last.state?.theme?.notice).toBeUndefined();
    const expected = getEngine(capabilities).site.runNotice("phonon/noa", undefined);
    if (expected == null) throw new Error("phonon/noa has no notice");
    built.voices({ picked: "phonon/noa" }, { chapter: 0, seconds: 0 });
    await settle();
    expect(last.state?.voice).toBe("phonon/noa");
    expect(last.state?.theme?.notice).toBe(expected);
    expect(loads).toBe(1);
    built.voices({ picked: "aula/dora-es" }, { chapter: 0, seconds: 0 });
    await settle();
    expect(last.state?.voice).toBe("aula/dora-es");
    expect(last.state?.theme?.notice).toBeUndefined();
    expect(loads).toBe(1);
  },
);
