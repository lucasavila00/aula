// The engine leaves out the linear Lottie keyframes that a player interpolates to within a small
// error (`prune` of crates/aula-lottie/src/lottie.rs). This test draws each chapter of each real
// video of projects/ twice, with the pruned file and with every keyframe (`prune: false`), and
// checks that a player draws the same picture from both: every property of the pruned file is
// within the error of the same property of the full file, at every keyframe time of the full
// file. A property is linear between its keyframes, so these times hold the largest difference.
// It also prints the size and the keyframes of each video, before and after.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { Capabilities } from "@beff/diy";
import { renderChapter } from "@beff/aula-core";
import { estimateNarration, narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import type { FsCapability } from "../aula-narration/src/node.ts";
import { texts } from "../aula-project/src/chapters.ts";
import { host, loadProject } from "../aula-project/src/node.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, readFileSync, statSync } });

/** The error that each property may have, by the key of the property in the Lottie file: the
 * path, the position and the stroke width in pixels, the scale and the opacity in percent, the
 * colour in 0 to 1 (`POINT_ERROR` and the others of the crate). */
const ERROR: Record<string, number> = { ks: 0.01, p: 0.01, w: 0.01, s: 0.001, o: 0.1, c: 0.001 };

interface Keyframe {
  t: number;
  s: unknown;
  h?: number;
}

const isKeyframes = (node: object): node is { a: 1; k: Keyframe[] } =>
  "a" in node && node.a === 1 && "k" in node && Array.isArray(node.k);

const numbers = (value: unknown): number[] => {
  if (typeof value === "number") return [value];
  if (Array.isArray(value)) return value.flatMap(numbers);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(numbers);
  return [];
};

/** What a player reads from the keyframes at time `t`: a hold keyframe holds, any other
 * interpolates linearly to the next. */
function valueAt(keys: Keyframe[], t: number): number[] {
  let at = 0;
  while (at + 1 < keys.length && (keys[at + 1]?.t ?? Infinity) <= t) at++;
  const key = keys[at];
  const next = keys[at + 1];
  if (key === undefined) throw new Error("a property with no keyframe");
  const from = numbers(key.s);
  if (next === undefined || key.h === 1 || t <= key.t) return from;
  const to = numbers(next.s);
  const w = (t - key.t) / (next.t - key.t);
  return from.map((x, i) => x + w * ((to[i] ?? x) - x));
}

interface Stats {
  keyframes: number;
  worst: number;
  problems: string[];
}

const isRecord = (node: unknown): node is Record<string, unknown> =>
  typeof node === "object" && node !== null && !Array.isArray(node);

/** Compares the properties of `pruned` with those of `full` at each keyframe time of `full`, and
 * adds each difference to `stats.problems`. */
function compare(full: unknown, pruned: unknown, key: string, place: string, stats: Stats): void {
  if (Array.isArray(full)) {
    if (!Array.isArray(pruned) || pruned.length !== full.length) {
      stats.problems.push(`${place}: another number of items`);
      return;
    }
    for (const [i, item] of full.entries()) compare(item, pruned[i], key, `${place}/${String(i)}`, stats);
    return;
  }
  if (!isRecord(full)) return;
  if (!isRecord(pruned)) {
    stats.problems.push(`${place}: not an object in the pruned file`);
    return;
  }
  if (isKeyframes(full)) {
    if (!isKeyframes(pruned)) {
      stats.problems.push(`${place}: not animated in the pruned file`);
      return;
    }
    const kept = pruned.k;
    stats.keyframes += kept.length;
    const error = ERROR[key];
    if (error === undefined) throw new Error(`${place}: no error for the property "${key}"`);
    if (kept[0]?.t !== full.k[0]?.t || kept.at(-1)?.t !== full.k.at(-1)?.t) {
      stats.problems.push(`${place}: the first or the last keyframe is gone`);
    }
    const holds = (keys: Keyframe[]) => keys.filter((k) => k.h === 1).length;
    if (holds(kept) !== holds(full.k)) stats.problems.push(`${place}: a hold keyframe is gone`);
    for (const { t } of full.k) {
      const a = valueAt(full.k, t);
      const b = valueAt(kept, t);
      if (b.length !== a.length) {
        stats.problems.push(`${place} at frame ${String(t)}: another number of values`);
        continue;
      }
      const miss = a.reduce((m, x, i) => Math.max(m, Math.abs(x - (b[i] ?? x))), 0);
      stats.worst = Math.max(stats.worst, miss / error);
      if (miss > error + 1e-9)
        stats.problems.push(`${place} at frame ${String(t)}: ${String(miss)} is more than ${String(error)}`);
    }
    return;
  }
  for (const [name, value] of Object.entries(full)) compare(value, pruned[name], name, `${place}/${name}`, stats);
}

const countKeyframes = (node: unknown): number => {
  if (typeof node !== "object" || node === null) return 0;
  if (Array.isArray(node)) return node.reduce<number>((n, x) => n + countKeyframes(x), 0);
  if (isKeyframes(node)) return node.k.length;
  return Object.values(node).reduce<number>((n, x) => n + countKeyframes(x), 0);
};

const folders = readdirSync(path.join(ROOT, "projects"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(path.join(ROOT, "projects", entry.name, "index.ts")))
  .map((entry) => path.join(ROOT, "projects", entry.name));

const mb = (bytes: number): string => (bytes / 1e6).toFixed(2);

test("the real videos play the same from the pruned Lottie as from the full one", { timeout: 900_000 }, async () => {
  expect(folders.length).toBeGreaterThan(2);
  const rows: string[] = [];
  for (const folder of folders) {
    const project = await loadProject(capabilities, (url) => import(url), ROOT, folder);
    const h = host(capabilities, ROOT);
    const script = narrationScript(project, texts(project, h));
    const total = { full: 0, pruned: 0, fullGzip: 0, prunedGzip: 0, fullKeys: 0, prunedKeys: 0, worst: 0 };
    for (const [index, cues] of script.entries()) {
      const narration = estimateNarration(cues);
      const full = renderChapter(project, index, { host: h, narration, prune: false });
      const pruned = renderChapter(project, index, { host: h, narration });
      expect(full.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      const [a, b] = [full.value?.lottie, pruned.value?.lottie];
      if (a === undefined || b === undefined) throw new Error(`${folder} chapter ${String(index)} did not draw`);
      expect(pruned.value?.frames).toBe(full.value?.frames);
      const stats: Stats = { keyframes: 0, worst: 0, problems: [] };
      const place = `${path.basename(folder)} chapter ${String(index)}`;
      compare(JSON.parse(a), JSON.parse(b), "", place, stats);
      expect(stats.problems.slice(0, 5)).toEqual([]);
      total.full += a.length;
      total.pruned += b.length;
      total.fullGzip += gzipSync(a).length;
      total.prunedGzip += gzipSync(b).length;
      total.fullKeys += countKeyframes(JSON.parse(a));
      total.prunedKeys += stats.keyframes;
      total.worst = Math.max(total.worst, stats.worst);
    }
    expect(total.prunedKeys).toBeLessThan(total.fullKeys);
    rows.push(
      `| ${path.basename(folder)} | ${mb(total.full)} / ${mb(total.pruned)} | ${mb(total.fullGzip)} / ${mb(total.prunedGzip)} | ` +
        `${String(total.fullKeys)} / ${String(total.prunedKeys)} | ${total.worst.toFixed(2)} |`,
    );
  }
  console.log(
    [
      "| Project | Raw MB (full / pruned) | Gzip MB | Keyframes | Worst error / limit |",
      "| --- | --- | --- | --- | --- |",
      ...rows,
    ].join("\n"),
  );
});
