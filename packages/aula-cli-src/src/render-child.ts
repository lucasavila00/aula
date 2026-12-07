// The render process that `render.ts` starts, one for each chapter, so that chapters render in
// parallel. It runs the renderer component (crates/aula-render, in ./generated): it samples the
// frames of the scene of a chapter (crates/aula-scene), vello_cpu draws them, and they are encoded
// as PNG files, or `ffmpeg` encodes them as a video.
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

/** Writes the pictures of each group of `job`: each tile as `<out>/<folder>/<name>.png`, and the
 * sheets `<out>/<folder>/sheet-NN.png` that tile them `cols`×`rows` with their names. Returns the
 * sheet paths. */
async function pictures(job: Pictures): Promise<string[]> {
  const player = render.Player.load(await readFile(job.scene));
  const sheets: string[] = [];
  for (const group of job.groups) {
    const folder = path.join(job.out, group.folder);
    const tiles = await Promise.all(
      group.tiles.map(async (t) => {
        const held = player.still(t.frame);
        if (t.embed === undefined) return { name: t.name, png: held };
        const picture = t.embed.picture === undefined ? undefined : await readFile(t.embed.picture);
        return { name: t.name, png: render.embedStill(held, picture, t.embed.lines) };
      }),
    );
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
 * Frame `k` is at second `from + k / fps` of the chapter, on the nearest frame of the scene, up to
 * its last frame. */
async function clip(job: Clip): Promise<void> {
  const player = render.Player.load(await readFile(job.scene));
  await mkdir(path.dirname(job.out), { recursive: true });
  const { width, height, fps } = VIDEO;
  const last = player.frames() - 1;
  const input = ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${String(width)}x${String(height)}`, "-r", String(fps)];
  const output = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", job.out];
  await ffmpeg([...input, "-i", "-", ...output], async (stdin) => {
    for (let k = 0; k < job.frames; k++) {
      const frame = Math.min(Math.max(Math.round((job.from + k / fps) * player.fps()), 0), last);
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
