// TEMPORARY (not committed): the predictor's clock against the recorded CPU narration.
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { britishPhonemizer, FILES, type Predict, REVISION, time, voiceOf } from "@beff/aula-narration";

const record = JSON.parse(await fs.readFile(process.argv[2] ?? "record.json", "utf8")) as {
  project: string;
  text: string;
  speed: number;
  samples: number;
  words: { start: number; char: number }[];
  runs: { ids: number[]; speed: number; durations: number[]; audio: number }[];
}[];
const models = path.join(os.homedir(), ".cache/aula/models/kokoro-v1.0-timestamped", REVISION);
const tokenizer = JSON.parse(await fs.readFile(path.join(models, FILES.tokenizer), "utf8"));
const voice = voiceOf(tokenizer, new Uint8Array(await fs.readFile(path.join(models, FILES.voice))));
const { phonemize: espeak } = await import("phonemizer");
const phonemize = britishPhonemizer(espeak, new Set(voice.vocab.keys()));

const runs = new Map<string, number[]>();
let ratio: number[] = [];
for (const cue of record)
  for (const r of cue.runs) {
    runs.set(`${r.ids.join(",")}@${r.speed}`, r.durations);
    ratio.push(r.audio / r.durations.reduce((a, b) => a + b, 0));
  }
const predict: Predict = async (ids, _style, speed) => {
  const d = runs.get(`${ids.join(",")}@${speed}`);
  if (!d) throw new Error("no recorded run");
  return d;
};
const lengths: number[] = [];
const words: number[] = [];
const firsts: number[] = [];
for (const cue of record) {
  const t = await time(voice, predict, phonemize, cue.text, cue.speed);
  lengths.push((t.samples - cue.samples) / 24000);
  firsts.push((t.words[0]?.start ?? 0) - (cue.words[0]?.start ?? 0));
  t.words.forEach((w, i) => words.push(Math.abs(w.start - (cue.words[i]?.start ?? 0))));
}
const q = (xs: number[], p: number): number => {
  const s = xs.toSorted((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN;
};
const abs = (xs: number[]): number[] => xs.map(Math.abs);
console.log("cues", record.length, "samples per frame", q(ratio, 0), q(ratio, 1));
console.log("length diff (pred - real) min/median/max", q(lengths, 0), q(lengths, 0.5), q(lengths, 1));
console.log("length |err| median/max", q(abs(lengths), 0.5), q(abs(lengths), 1));
console.log("first word diff min/median/max", q(firsts, 0), q(firsts, 0.5), q(firsts, 1));
console.log("word |err| median/p90/max", q(words, 0.5), q(words, 0.9), q(words, 1), "n", words.length);

if (process.argv[3]) {
  const { styleFor } = await import("@beff/aula-narration");
  const ort = await import("onnxruntime-node");
  const session = await ort.InferenceSession.create(await fs.readFile(process.argv[3]), {
    executionProviders: ["cpu"],
    intraOpNumThreads: 4,
    interOpNumThreads: 1,
  });
  let same = 0;
  let total = 0;
  const start = performance.now();
  for (const cue of record)
    for (const r of cue.runs) {
      const style = styleFor(voice.styles, r.ids.length - 2);
      const o = await session.run({
        input_ids: new ort.Tensor(
          "int64",
          BigInt64Array.from(r.ids, (id) => BigInt(id)),
          [1, r.ids.length],
        ),
        style: new ort.Tensor("float32", style, [1, style.length]),
        speed: new ort.Tensor("float32", new Float32Array([r.speed]), [1]),
      });
      const d = Array.from(o["durations"]?.data as Float32Array);
      total++;
      if (JSON.stringify(d) === JSON.stringify(r.durations)) same++;
    }
  const audio = record.reduce((s, c) => s + c.samples / 24000, 0);
  console.log("subgraph durations equal to the full model:", same, "of", total, "runs");
  console.log("seconds", (performance.now() - start) / 1000, "for", audio / 60, "min of narration");
}
