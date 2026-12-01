// The render process that `render.ts` starts, one for each chapter, so that chapters render in
// parallel. It runs the renderer component (crates/aula-render, in ./generated): velato on
// vello_cpu draws the Lottie frames and encodes them as PNG files, or `ffmpeg` encodes them as a
// video.
//
//   node render-child.ts pictures <job>
//       <job>: the JSON of a `Pictures` job (capabilities.ts)
//       stdout: one written sheet path per line
//   node render-child.ts clip <job>
//       <job>: the JSON of a `Clip` job (capabilities.ts)
//
// Errors: one line on stderr, exit 1.

import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Writable } from "node:stream";

import type { Clip, Pictures } from "./capabilities.ts";
import { render } from "./generated/aula-render.js";
import { VIDEO } from "./media.ts";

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

/** Runs ffmpeg quietly with `args`, writing `input` to its stdin; the error has ffmpeg's message. */
async function ffmpeg(args: readonly string[], input: (stdin: Writable) => Promise<void>): Promise<void> {
  const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], {
    stdio: ["pipe", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d: string) => (stderr += d));
  const exited = new Promise<void>((resolve, reject) => {
    child.on("error", (e) => {
      const missing = "code" in e && e.code === "ENOENT";
      reject(new Error(missing ? "ffmpeg is not on the PATH: install ffmpeg" : `cannot run ffmpeg: ${e.message}`));
    });
    child.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg failed: ${stderr.trim() || (signal ?? `exit status: ${String(code)}`)}`));
    });
  });
  // A write after ffmpeg stopped fails; the exit then has the reason.
  child.stdin.on("error", () => undefined);
  // ffmpeg can stop while the frames are still being drawn: the writes stop, and its exit has the
  // reason.
  await input(child.stdin);
  child.stdin.end();
  await exited;
}

/** Writes `chunk`, waiting while the pipe is full: false when ffmpeg stopped reading. */
async function write(stdin: Writable, chunk: Uint8Array): Promise<boolean> {
  if (stdin.write(chunk)) return true;
  return new Promise((resolve) => {
    const drained = (): void => {
      stdin.off("close", closed);
      resolve(true);
    };
    const closed = (): void => {
      stdin.off("drain", drained);
      resolve(false);
    };
    stdin.once("drain", drained);
    stdin.once("close", closed);
  });
}

/** Writes the frames of one chapter as an H.264 MP4 file at the size and the rate of `VIDEO`.
 * Frame `k` is at second `from + k / fps` of the chapter: the player draws the Lottie file
 * between its frames, up to its last frame. */
async function clip(job: Clip): Promise<void> {
  const player = render.Player.parse(await readFile(job.lottie));
  await mkdir(path.dirname(job.out), { recursive: true });
  const { width, height, fps } = VIDEO;
  const last = player.frames() - 1;
  const input = ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${String(width)}x${String(height)}`, "-r", String(fps)];
  const output = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", job.out];
  await ffmpeg([...input, "-i", "-", ...output], async (stdin) => {
    for (let k = 0; k < job.frames; k++) {
      const frame = Math.min(Math.max((job.from + k / fps) * player.fps(), 0), last);
      if (!(await write(stdin, player.rgba(frame, width, height)))) return;
    }
  });
}

try {
  const [kind, job, ...rest] = process.argv.slice(2);
  if (job === undefined || rest.length > 0) throw new Error("usage: render-child.ts pictures|clip <job JSON>");
  // The parent wrote the job: it is not validated again.
  if (kind === "pictures") {
    const parsed: Pictures = JSON.parse(job);
    for (const out of await pictures(parsed)) process.stdout.write(`${out}\n`);
  } else if (kind === "clip") {
    const parsed: Clip = JSON.parse(job);
    await clip(parsed);
  } else {
    throw new Error(`unknown render job ${String(kind)}`);
  }
} catch (e) {
  process.stderr.write(`${payload(e)}\n`);
  process.exitCode = 1;
}
