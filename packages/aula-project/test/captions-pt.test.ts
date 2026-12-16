// The captions of a pt-BR video break at the grammatical boundaries of the pt-BR tagger: the build
// of fixtures/language-pt-br loads the tagger itself, with a fake narrator.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { setNarrationLanguage } from "aula-engine";
import type { Speech } from "aula-voice";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import type { BuildState, MusicCapability, VoiceCapability } from "aula-site";
import { host, loadVideo } from "../src/node.ts";
import { localVideos, type NowCapability, type WorkspaceCapability } from "../src/videos.ts";
import { localProject } from "../src/workspace.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const RATE = 24_000;
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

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

test("the captions of a pt-BR video break where the tags of the pt-BR tagger say", { timeout: 60_000 }, async () => {
  const loaded = await loadVideo(
    capabilities,
    (url) => import(url),
    ROOT,
    path.join(ROOT, "fixtures/language-pt-br"),
    [],
  );
  const local = localProject(loaded, host(capabilities, ROOT, []));
  const built = localVideos(
    Capabilities.create<MusicCapability | NowCapability | VoiceCapability | WorkspaceCapability>({
      music: { stems: () => Promise.reject(new Error("the video has no music")) },
      now: () => 0,
      voice: { speak: (cue) => Promise.resolve(speak(cue.words)), workers: () => 1 },
      workspace: {
        projects: () =>
          Promise.resolve({
            _tag: "Right",
            right: {
              listing: { root: "series" as const, title: "", description: null, series: [] },
              projects: [local],
            },
          }),
      },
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
    const lines = (last.state?.video.chapters[1]?.captions ?? []).map((block) => block.lines);
    // Before the verb `guarda`, and before the link `e`: by length alone, each would break
    // after the first place where both lines fit.
    expect(lines).toContainEqual(["Em 2024, o coração da manhã", "guarda cada arquivo com carinho."]);
    expect(lines).toContainEqual(["O filho caminha pela terra", "e sonha com o ferro do carro."]);
  } finally {
    setNarrationLanguage("en");
  }
});
