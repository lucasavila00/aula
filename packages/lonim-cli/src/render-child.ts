// The render process that `render.ts` starts, one for each job, so that chapters render in
// parallel. It runs the renderer component (crates/lonim-render, in ./generated): velato on
// vello_cpu draws the Lottie frames, and `ffmpeg` encodes them.
//
//   node render-child.ts video <lottie.json> <out.mp4> <fps> <from-frame> <to-frame>
//   node render-child.ts sheet <cols> <rows> <out-folder> <png>...
//       stdout: one written sheet path per line
//
// Errors: one line on stderr, exit 1.

import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Writable } from "node:stream";

import { render } from "./generated/lonim-render.js";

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
  const writing = input(child.stdin).finally(() => child.stdin.end());
  // Both settle: ffmpeg can fail while the frames are still being drawn, and its exit has the
  // reason of a failed write.
  const [exit, wrote] = await Promise.allSettled([exited, writing]);
  if (exit.status === "rejected") throw exit.reason;
  if (wrote.status === "rejected") throw wrote.reason;
}

/** Writes `chunk`, waiting while the pipe is full. */
async function write(stdin: Writable, chunk: Uint8Array): Promise<void> {
  if (stdin.write(chunk)) return;
  await new Promise<void>((resolve, reject) => {
    const drained = (): void => {
      stdin.off("close", closed);
      resolve();
    };
    const closed = (): void => {
      stdin.off("drain", drained);
      reject(new Error("ffmpeg stopped reading frames"));
    };
    stdin.once("drain", drained);
    stdin.once("close", closed);
  });
}

const rawInput = (width: number, height: number): string[] => [
  "-f",
  "rawvideo",
  "-pix_fmt",
  "rgba",
  "-s",
  `${String(width)}x${String(height)}`,
];

function number(what: string, text: string | undefined): number {
  const n = Number(text);
  if (text === undefined || text === "" || !Number.isFinite(n))
    throw new Error(`${what} must be a number, not ${JSON.stringify(text)}`);
  return n;
}

/** The message of an error: a renderer error's payload, or the error's message. */
function payload(e: unknown): string {
  if (e instanceof Error && "payload" in e && typeof e.payload === "string") return e.payload;
  return e instanceof Error ? e.message : String(e);
}

/** Renders Lottie frames `[from, to)` into an H.264 MP4 at `fps` (sampling the file's frames when
 * `fps` differs from its frame rate). */
async function video(lottie: string, out: string, fps: number, from: number, to: number): Promise<void> {
  const bytes = await readFile(lottie);
  let player: render.Player;
  try {
    player = render.Player.parse(bytes);
    // oxlint-disable-next-line lonim/no-catch -- the renderer's WIT error has no file name; this error names the Lottie file
  } catch (e) {
    throw new Error(`${lottie}: ${payload(e)}: build the chapter again to write it`, { cause: e });
  }
  await mkdir(path.dirname(out), { recursive: true });
  const step = player.fps() / fps;
  const count = Math.round(Math.max(Math.min(to, player.frames()) - from, 0) / step);
  const args = [
    ...rawInput(player.width(), player.height()),
    "-r",
    String(fps),
    "-i",
    "-",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "23",
    "-movflags",
    "+faststart",
    out,
  ];
  await ffmpeg(args, async (stdin) => {
    for (let k = 0; k < count; k++) await write(stdin, player.frame(Math.floor(from + k * step)));
  });
}

/** Writes `sheet-NN.jpg` files that tile `pngs` `cols`×`rows` with their names into `folder`;
 * returns their paths. */
async function sheets(pngs: readonly string[], folder: string, cols: number, rows: number): Promise<string[]> {
  await mkdir(folder, { recursive: true });
  const outputs: string[] = [];
  const per = cols * rows;
  for (let page = 0; page * per < pngs.length; page++) {
    const batch = pngs.slice(page * per, (page + 1) * per);
    const tiles = await Promise.all(
      batch.map(async (p) => ({ name: path.basename(p, path.extname(p)), png: await readFile(p) })),
    );
    const image = render.sheet(tiles, cols, rows);
    const out = path.join(folder, `sheet-${String(page).padStart(2, "0")}.jpg`);
    await ffmpeg([...rawInput(image.width, image.height), "-i", "-", "-q:v", "3", out], (stdin) =>
      write(stdin, image.rgba),
    );
    outputs.push(out);
  }
  return outputs;
}

const USAGE =
  "usage: render-child.ts video <lottie.json> <out.mp4> <fps> <from-frame> <to-frame> | sheet <cols> <rows> <out-folder> <png>...";

async function main(args: readonly string[]): Promise<void> {
  const [command, ...rest] = args;
  if (command === "video" && rest.length === 5) {
    const [lottie = "", out = "", fps, from, to] = rest;
    await video(lottie, out, number("fps", fps), number("from-frame", from), number("to-frame", to));
  } else if (command === "sheet" && rest.length > 3) {
    const [cols, rows, folder = "", ...pngs] = rest;
    for (const out of await sheets(pngs, folder, number("cols", cols), number("rows", rows))) {
      process.stdout.write(`${out}\n`);
    }
  } else {
    throw new Error(USAGE);
  }
}

try {
  await main(process.argv.slice(2));
  // oxlint-disable-next-line lonim/no-catch -- the process boundary: the parent reads the message on stderr
} catch (e) {
  process.stderr.write(`${payload(e)}\n`);
  process.exitCode = 1;
}
