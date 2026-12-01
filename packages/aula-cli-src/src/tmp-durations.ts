// TEMPORARY (evidence for #327, not merged): the predictor's durations of every cue of projects/,
// and the time that the clock takes. Prints a SHA-256 of all durations; writes them as JSON.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { readChapter, type ProjectDefinition } from "@beff/aula";
import { narrationScript } from "@beff/aula/text";
import {
  batchesOf,
  britishPhonemizer,
  FILES,
  PREDICTOR,
  REVISION,
  styleFor,
  tokenize,
  voiceOf,
} from "@beff/aula-narration";

import { createKokoro } from "./kokoro.ts";

const out = process.argv[2] ?? "durations.json";
const models = path.join(os.homedir(), ".cache/aula/models");
const base = Capabilities.create({
  fs: { ...fs, existsSync },
  spawn,
  log: { out: console.log, write: console.log, err: console.error },
});

const cues: { project: string; text: string; speed: number }[] = [];
for (const name of (await fs.readdir("projects")).toSorted()) {
  const index = path.resolve("projects", name, "index.ts");
  if (!existsSync(index)) continue;
  const project = ((await import(index)) as { default: ProjectDefinition }).default;
  const texts = project.chapters.map((_, i) => readChapter(project, i + 1).value!);
  for (const chapter of narrationScript(project.title, texts))
    for (const cue of chapter) cues.push({ project: name, text: cue.text, speed: cue.speed });
}

// The clock as check runs it: load, then every cue.
const narrator = createKokoro(base as never, fetch, models, "cpu");
let start = performance.now();
await narrator.time("Warm up.", 1);
const load = (performance.now() - start) / 1000;
start = performance.now();
let audio = 0;
const clocks: unknown[] = [];
for (const cue of cues) {
  const t = await narrator.time(cue.text, cue.speed);
  audio += t.samples / t.sampleRate;
  clocks.push({ text: cue.text, samples: t.samples, starts: t.words.map((w) => w.start) });
}
await fs.writeFile(out.replace(/\.json$/, "-clock.json"), JSON.stringify(clocks));
const seconds = (performance.now() - start) / 1000;

// The raw durations of each batch of each cue.
const folder = path.join(models, "kokoro-v1.0-timestamped", REVISION);
const tokenizer = JSON.parse(await fs.readFile(path.join(folder, FILES.tokenizer), "utf8"));
const voice = voiceOf(tokenizer, new Uint8Array(await fs.readFile(path.join(folder, FILES.voice))));
const { phonemize: espeak } = await import("phonemizer");
const phonemize = britishPhonemizer(espeak, new Set(voice.vocab.keys()));
const ort = await import("onnxruntime-node");
const file = path.join(models, "kokoro-v1.0-durations", PREDICTOR.sha256, PREDICTOR.file);
const session = await ort.InferenceSession.create(await fs.readFile(file), {
  executionProviders: ["cpu"],
  intraOpNumThreads: 4,
  interOpNumThreads: 1,
});
const all: { project: string; text: string; speed: number; durations: number[][] }[] = [];
for (const cue of cues) {
  const durations: number[][] = [];
  for (const batch of await batchesOf(phonemize, cue.text)) {
    const { ids } = tokenize(voice.vocab, batch);
    const padded = [0, ...ids, 0];
    const style = styleFor(voice.styles, ids.length);
    const o = await session.run({
      input_ids: new ort.Tensor(
        "int64",
        BigInt64Array.from(padded, (id) => BigInt(id)),
        [1, padded.length],
      ),
      style: new ort.Tensor("float32", style, [1, style.length]),
      speed: new ort.Tensor("float32", new Float32Array([cue.speed]), [1]),
    });
    durations.push(Array.from(o["durations"]?.data as Float32Array));
  }
  all.push({ ...cue, durations });
}
const json = JSON.stringify(all);
await fs.writeFile(out, json);
console.log(`platform ${process.platform} ${process.arch}, onnxruntime-node ${ort.env.versions.common}`);
console.log(`cues ${String(all.length)}, batches ${String(all.reduce((n, c) => n + c.durations.length, 0))}`);
console.log(`sha256 of all durations ${createHash("sha256").update(json).digest("hex")}`);
for (const name of [...new Set(all.map((c) => c.project))]) {
  const part = JSON.stringify(all.filter((c) => c.project === name));
  console.log(`  ${name}: ${createHash("sha256").update(part).digest("hex")}`);
}
console.log(
  `clock: load ${load.toFixed(2)} s; ${seconds.toFixed(2)} s for ${(audio / 60).toFixed(2)} min of narration = ${(seconds / (audio / 60)).toFixed(2)} s per minute`,
);
