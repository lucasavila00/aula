// The engine stores each animation of a chapter one time, and the sampler computes each frame from
// it (#901). This test draws each chapter of each example of examples/ twice: with the scene of the
// engine, and with the oracle (`oracle: true`), a recording that takes no description of an
// animation and keeps every look and every key. The sampler draws the same frames from both:
//
// - the same commands, with the same paths and points;
// - each number within the error of the scene: 0.012 px for a point (the error of a pruned key,
//   and the outline pool rounds a point to 0.001 px), 0.0011 for a colour or an opacity, and
//   0.011 px for the width of a stroke;
// - between two tape frames (a move that is compressed or stretched to its share of the say), the
//   oracle draws a line between two looks, and the scene computes the frame at its own time: there
//   the frame can differ by the move of one tape frame (`agrees`).

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter } from "@beff/aula-core";
import { OP, type SceneInfo, type SceneSampler, loadSampler, sceneInfo, sceneLayers } from "@beff/aula-core/sampler";
import { estimateNarration, narrationScript } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import type { FsCapability } from "../aula-narration/src/node.ts";
import { texts } from "../aula-project/src/chapters.ts";
import { host, loadProject } from "../aula-project/src/node.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, readFileSync, statSync } });

/** The errors of a number of a command, by what it is. */
const ERROR = { point: 0.012, paint: 0.0011, width: 0.011 };

/** One drawn command: its op, the numbers of its paint, the width of its stroke in pixels, and the
 * points of each path of its outline after its transform, in pixels. */
interface Command {
  op: number;
  paint: number[];
  width: number;
  paths: number[][];
}

/** The commands of frame `k` of `sampler`, whose scene is `info`. */
function commands(sampler: SceneSampler, info: SceneInfo, k: number): Command[] {
  const f = sampler.frame(k);
  const [w, fl] = [f.words, f.floats];
  const out: Command[] = [];
  let i = f.commands;
  while (i < f.commands + f.length) {
    const op = w[i] ?? OP.CLEAR;
    if (op === OP.CLEAR) {
      i += 4;
      continue;
    }
    if (op === OP.PICTURE) {
      out.push({ op, paint: [fl[i + 8] ?? 0], width: 0, paths: [Array.from(fl.subarray(i + 2, i + 8))] });
      i += 9;
      continue;
    }
    const [id, word] = [w[i + 1] ?? 0, w[i + 2] ?? 0];
    const [a, b, c, d, e, g] = Array.from(fl.subarray(i + 3, i + 9));
    const [words, floats, at] = id === 0 ? [w, fl, f.geometry + word] : [info.words, info.floats, word];
    const paths: number[][] = [];
    let j = at + 1;
    for (let p = 0; p < (words[at] ?? 0); p++) {
      const n = words[j] ?? 0;
      j += 2;
      const points: number[] = [];
      for (let q = 0; q < n; q++) {
        const [x, y] = [floats[j + 2 * q] ?? 0, floats[j + 2 * q + 1] ?? 0];
        points.push((a ?? 0) * x + (c ?? 0) * y + (e ?? 0), (b ?? 0) * x + (d ?? 0) * y + (g ?? 0));
      }
      paths.push(points);
      j += 2 * n;
    }
    const scale = Math.sqrt(Math.abs((a ?? 0) * (d ?? 0) - (b ?? 0) * (c ?? 0)));
    const stroke = op === OP.STROKE;
    out.push({ op, paint: Array.from(fl.subarray(i + 9, i + 13)), width: stroke ? (fl[i + 13] ?? 0) * scale : 0, paths });
    i += stroke ? 15 : 13;
  }
  return out;
}

/** Whether two frames have the same commands, paths and points. */
function sameForm(x: Command[], y: Command[]): boolean {
  return (
    x.length === y.length &&
    x.every(
      (c, i) =>
        c.op === y[i]?.op &&
        c.paths.length === y[i]?.paths.length &&
        c.paths.every((p, j) => p.length === y[i]?.paths[j]?.length),
    )
  );
}

/** Calls `f` with each number of `x` and its error, and the same number of each frame of `others`
 * (all of the same form). */
function numbers(x: Command[], others: Command[][], f: (v: number, error: number, of: number[]) => void): void {
  x.forEach((c, i) => {
    c.paint.forEach((v, j) => f(v, ERROR.paint, others.map((o) => o[i]?.paint[j] ?? Number.NaN)));
    f(c.width, ERROR.width, others.map((o) => o[i]?.width ?? Number.NaN));
    c.paths.forEach((p, j) =>
      p.forEach((v, k) => f(v, ERROR.point, others.map((o) => o[i]?.paths[j]?.[k] ?? Number.NaN))),
    );
  });
}

/** How far the ends of the paths of `drawn` (one command in several frames, of any form) move:
 * the most that a coordinate of the last point of a path changes. A part that grows or shrinks
 * changes its form, and its end moves this far in a tape frame. */
function endMove(drawn: Command[]): number {
  let most = 0;
  for (const a of drawn) {
    for (const b of drawn) {
      a.paths.forEach((p, j) => {
        const q = b.paths[j];
        if (q === undefined || p.length < 2 || q.length < 2) return;
        for (const d of [2, 1]) most = Math.max(most, Math.abs((p[p.length - d] ?? 0) - (q[q.length - d] ?? 0)));
      });
    }
  }
  return most;
}

/** Whether frame `k` of the scene draws as the oracle: the same form, and each number within its
 * error. Between two tape frames (`between`), the scene can differ by the move of one tape frame:
 * it has as many commands as the oracle at `k`, `k - 1` or `k + 1`; a command of the form of the
 * oracle's at `k` has each number within the numbers of the frames of that form, widened by the
 * move (their spread, or how far the ends of the command move, as a part grows) and the error; a
 * command of the form of the oracle's at `k - 1` or `k + 1` is a part that shows one tape frame
 * early or late. */
function agrees(scene: Command[], oracle: Command[][], k: number, between: boolean): boolean {
  const at = oracle[k] ?? [];
  let equal = sameForm(scene, at);
  if (equal) {
    numbers(scene, [at], (v, error, [o]) => {
      if (!(Math.abs(v - (o ?? Number.NaN)) <= error)) equal = false;
    });
  }
  if (equal || !between) return equal;
  const frames = [oracle[k - 1], at, oracle[k + 1]].filter(
    (n): n is Command[] => n !== undefined && n.length === scene.length,
  );
  if (frames.length === 0) return false;
  return scene.every((c, i) => {
    const near = frames.filter((n) => n[i] !== undefined && sameForm([c], [n[i] as Command]));
    if (near.length === 0) return false;
    if (at.length === scene.length && !sameForm([c], [at[i] as Command])) return true;
    const ends = endMove(frames.flatMap((n) => (n[i] === undefined ? [] : [n[i]])));
    let within = true;
    numbers(
      [c],
      near.map((n) => [n[i] as Command]),
      (v, error, of) => {
        const [lo, hi] = [Math.min(...of), Math.max(...of)];
        const move = Math.max(hi - lo, error === ERROR.point ? ends : 0) + error;
        if (v < lo - move || v > hi + move) within = false;
      },
    );
    return within;
  });
}

/** The output frames that lie between two tape frames of the oracle: next to a key whose time is
 * not a whole frame (a move that is compressed or stretched). */
function betweenTapeFrames(oracle: Uint8Array): Set<number> {
  const frames = new Set<number>();
  for (const layer of sceneLayers(oracle)) {
    for (const time of layer.segments.flatMap((s) => s.tracks.flat().map((key) => key.time))) {
      if (time === Math.round(time)) continue;
      frames.add(Math.floor(time));
      frames.add(Math.ceil(time));
    }
  }
  return frames;
}

const folders = readdirSync(path.join(ROOT, "projects"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(path.join(ROOT, "projects", entry.name, "index.ts")))
  .map((entry) => path.join(ROOT, "projects", entry.name));

test("each chapter of the examples draws the frames of the oracle", { timeout: 900_000 }, async () => {
  expect(folders.length).toBeGreaterThan(0);
  const sampler = await loadSampler();
  const problems: string[] = [];
  for (const folder of folders) {
    const project = await loadProject(capabilities, (url) => import(url), ROOT, folder);
    const h = host(capabilities, ROOT);
    const script = narrationScript(project, texts(project, h));
    for (const [index, cues] of script.entries()) {
      const narration = estimateNarration(cues);
      const drawn = renderChapter(project, index, { host: h, narration })?.value?.scene;
      const kept = renderChapter(project, index, { host: h, narration, oracle: true })?.value?.scene;
      if (drawn === undefined || kept === undefined) throw new Error(`${folder} chapter ${String(index)} did not draw`);
      const [one, other] = [sampler.load(drawn), sampler.load(kept)];
      const [info, oracleInfo] = [sceneInfo(drawn), sceneInfo(kept)];
      expect(info.frames).toBe(oracleInfo.frames);
      const oracle = Array.from({ length: oracleInfo.frames }, (_, k) => commands(other, oracleInfo, k));
      const between = betweenTapeFrames(kept);
      for (let k = 0; k < info.frames; k++) {
        const mine = commands(one, info, k);
        if (!agrees(mine, oracle, k, between.has(k))) {
          const at = oracle[k] ?? [];
          let why = `count ${String(mine.length)} ${String(at.length)}`;
          if (sameForm(mine, at)) {
            let worst = 0;
            mine.forEach((c, i) => {
              const o = at[i]!;
              c.paint.forEach((v, j) => { const dd = Math.abs(v - o.paint[j]!) / 0.0011; if (dd > worst) { worst = dd; why = `cmd ${i} op ${c.op} paint[${j}] ${v.toFixed(4)} oracle ${o.paint[j]!.toFixed(4)} (k-1 ${oracle[k-1]?.[i]?.paint[j]?.toFixed(4)} k+1 ${oracle[k+1]?.[i]?.paint[j]?.toFixed(4)})`; } });
              { const dd = Math.abs(c.width - o.width) / 0.011; if (dd > worst) { worst = dd; why = `cmd ${i} width ${c.width.toFixed(4)} oracle ${o.width.toFixed(4)}`; } }
              c.paths.forEach((p, j) => p.forEach((v, q) => { const dd = Math.abs(v - o.paths[j]![q]!) / 0.012; if (dd > worst) { worst = dd; why = `cmd ${i} op ${c.op} pt ${q}/${p.length} ${v.toFixed(3)} oracle ${o.paths[j]![q]!.toFixed(3)} (k-1 ${oracle[k-1]?.[i]?.paths[j]?.[q]?.toFixed(3)} k+1 ${oracle[k+1]?.[i]?.paths[j]?.[q]?.toFixed(3)}) paint ${c.paint.map((x) => x.toFixed(2)).join(",")}`; } }));
            });
          } else {
            const kinds = (cs: Command[]) => cs.map((c) => `${c.op}:${c.paths.map((p) => p.length).join("+")}:${c.paint.map((x) => x.toFixed(3)).join(",")}`);
            const [km, ko] = [kinds(mine), kinds(at)];
            let first = 0;
            while (first < km.length && km[first] === ko[first]) first++;
            why += `\n   mine ${km.slice(first, first + 4).join(" | ")}\n   orac ${ko.slice(first, first + 4).join(" | ")}\n   k-1 ${kinds(oracle[k - 1] ?? []).slice(first, first + 4).join(" | ")}\n   k+1 ${kinds(oracle[k + 1] ?? []).slice(first, first + 4).join(" | ")}`;
          }
          const compressed = between.has(k);
          problems.push(`${path.basename(folder)} ${String(index)} frame ${String(k)}${compressed ? " (compressed)" : ""}: ${why}`);
        }
      }
      one.release();
      other.release();
    }
  }
  console.log(problems.length, problems.slice(0, 60).join("\n"));
  expect(problems.slice(0, 10)).toEqual([]);
});
