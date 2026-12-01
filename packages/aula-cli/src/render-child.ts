// The render process that `render.ts` starts, one for each chapter, so that chapters render in
// parallel. It runs the renderer component (crates/aula-render, in ./generated): velato on
// vello_cpu draws the Lottie frames and encodes them as PNG files.
//
//   node render-child.ts <job>
//       <job>: the JSON of a `Pictures` job (capabilities.ts)
//       stdout: one written sheet path per line
//
// Errors: one line on stderr, exit 1.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Pictures } from "./capabilities.ts";
import { render } from "./generated/aula-render.js";

/** The message of an error: a renderer error's payload, or the error's message. */
function payload(e: unknown): string {
  if (e instanceof Error && "payload" in e && typeof e.payload === "string") return e.payload;
  return e instanceof Error ? e.message : String(e);
}

/** A picture and its name. */
interface Tile {
  name: string;
  png: Uint8Array;
}

/** Writes each tile as `<folder>/<name>.png`, and the sheets `<folder>/sheet-NN.png` that tile
 * them `cols`×`rows` with their names. Returns the sheet paths. */
async function save(tiles: readonly Tile[], folder: string, cols: number, rows: number): Promise<string[]> {
  await mkdir(folder, { recursive: true });
  for (const tile of tiles) await writeFile(path.join(folder, `${tile.name}.png`), tile.png);
  const sheets: string[] = [];
  const per = cols * rows;
  for (let page = 0; page * per < tiles.length; page++) {
    const out = path.join(folder, `sheet-${String(page).padStart(2, "0")}.png`);
    await writeFile(out, render.sheet(tiles.slice(page * per, (page + 1) * per), cols, rows));
    sheets.push(out);
  }
  return sheets;
}

/** The pictures of one chapter: a still at the frame of each move, a motion still each half
 * second of the window (frame `floor(k × fps / 2)`, named by its chapter second), and their
 * contact sheets. Move stills miss defects mid-motion and the final state, so reviews also look
 * at the motion stills. */
async function pictures(job: Pictures): Promise<string[]> {
  const player = render.Player.parse(await readFile(job.lottie));
  const fps = player.fps();
  const stills = job.stills.map((s) => ({ name: s.name, png: player.png(s.frame) }));
  const [from, to] = job.window;
  const motion: Tile[] = [];
  for (let k = Math.ceil((from * 2) / fps); Math.floor((k * fps) / 2) < to; k++) {
    const name = `t${(k / 2).toFixed(1).padStart(5, "0")}s`;
    motion.push({ name, png: player.png(Math.floor((k * fps) / 2)) });
  }
  return [
    ...(await save(stills, path.join(job.out, "stills"), 3, 3)),
    ...(await save(motion, path.join(job.out, "motion"), 4, 4)),
  ];
}

try {
  const [job, ...rest] = process.argv.slice(2);
  if (job === undefined || rest.length > 0) throw new Error("usage: render-child.ts <job JSON>");
  // The parent wrote the job: it is not validated again.
  const parsed: Pictures = JSON.parse(job);
  for (const out of await pictures(parsed)) process.stdout.write(`${out}\n`);
} catch (e) {
  process.stderr.write(`${payload(e)}\n`);
  process.exitCode = 1;
}
