// TEMPORARY (not committed): records the full CPU narration of every cue of projects/.
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { readChapter, type ProjectDefinition } from "@beff/aula";
import { narrationScript } from "@beff/aula/text";
import { britishPhonemizer, FILES, type Infer, REVISION, speak, voiceOf } from "@beff/aula-narration";

import { createLocks } from "./locks.ts";

const out = process.argv[2] ?? "record.json";
const models = path.join(os.homedir(), ".cache/aula/models/kokoro-v1.0-timestamped", REVISION);
const base = Capabilities.create({
  clock: { now: () => performance.now(), timeout: (s: number) => AbortSignal.timeout(Math.ceil(s * 1000)) },
  fs: { ...fs, existsSync },
  log: { out: console.log, write: console.log, err: console.error },
});
const locks = createLocks(base as never, path.join(os.homedir(), ".cache/aula/heavy.lock"));

const tokenizer = JSON.parse(await fs.readFile(path.join(models, FILES.tokenizer), "utf8"));
const voice = voiceOf(tokenizer, new Uint8Array(await fs.readFile(path.join(models, FILES.voice))));
const ort = await import("onnxruntime-node");
const session = await ort.InferenceSession.create(await fs.readFile(path.join(models, FILES.model)), {
  executionProviders: ["cpu"],
  intraOpNumThreads: 4,
  interOpNumThreads: 1,
});
const runs: { ids: number[]; speed: number; durations: number[]; audio: number }[] = [];
const infer: Infer = async (ids, style, speed) => {
  const o = await session.run({
    input_ids: new ort.Tensor(
      "int64",
      BigInt64Array.from(ids, (id) => BigInt(id)),
      [1, ids.length],
    ),
    style: new ort.Tensor("float32", style, [1, style.length]),
    speed: new ort.Tensor("float32", new Float32Array([speed]), [1]),
  });
  const audio = o["waveform"]?.data as Float32Array;
  const durations = o["durations"]?.data as Float32Array;
  runs.push({ ids: [...ids], speed, durations: Array.from(durations), audio: audio.length });
  return { audio, durations };
};
const { phonemize: espeak } = await import("phonemizer");
const phonemize = britishPhonemizer(espeak, new Set(voice.vocab.keys()));

const cues: { project: string; text: string; speed: number; samples: number; words: unknown[]; runs: typeof runs }[] =
  [];
const release = await locks.heavy();
const start = performance.now();
for (const name of await fs.readdir("projects")) {
  const index = path.resolve("projects", name, "index.ts");
  if (!existsSync(index)) continue;
  const project = ((await import(index)) as { default: ProjectDefinition }).default;
  const texts = project.chapters.map((_, i) => readChapter(project, i + 1).value!);
  for (const chapter of narrationScript(project.title, texts)) {
    for (const cue of chapter) {
      runs.length = 0;
      const s = await speak(voice, infer, phonemize, cue.text, cue.speed);
      cues.push({
        project: name,
        text: cue.text,
        speed: cue.speed,
        samples: s.samples.length,
        words: s.words,
        runs: [...runs],
      });
      console.log(name, cues.length, (s.samples.length / 24000).toFixed(2));
    }
  }
}
await release();
console.log("seconds", (performance.now() - start) / 1000);
await fs.writeFile(out, JSON.stringify(cues));
