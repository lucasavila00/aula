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

/** Writes the pictures of each group of `job`: each tile as `<out>/<folder>/<name>.png`, and the
 * sheets `<out>/<folder>/sheet-NN.png` that tile them `cols`×`rows` with their names. Returns the
 * sheet paths. */
async function pictures(job: Pictures): Promise<string[]> {
  const player = render.Player.parse(await readFile(job.lottie));
  const sheets: string[] = [];
  for (const group of job.groups) {
    const folder = path.join(job.out, group.folder);
    const tiles = group.tiles.map((t) => ({ name: t.name, png: player.png(t.frame) }));
    await mkdir(folder, { recursive: true });
    for (const tile of tiles) await writeFile(path.join(folder, `${tile.name}.png`), tile.png);
    const per = group.cols * group.rows;
    for (let page = 0; page * per < tiles.length; page++) {
      const out = path.join(folder, `sheet-${String(page).padStart(2, "0")}.png`);
      await writeFile(out, render.sheet(tiles.slice(page * per, (page + 1) * per), group.cols, group.rows));
      sheets.push(out);
    }
  }
  return sheets;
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
