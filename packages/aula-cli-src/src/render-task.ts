// The render tasks of the worker pool: the frames of the scene of one chapter, drawn by the
// renderer component (crates/aula-render, in ./generated): it samples the frames of the scene
// (crates/aula-scene), vello_cpu draws them, and they are encoded as PNG files (`pictures`), or
// ffmpeg encodes them as a video (`clip`). The main process gives one task for each chapter, so
// the chapters render in parallel.

import path from "node:path";
import type { Writable } from "node:stream";

import type { Capabilities } from "@beff/diy";

import type { Clip, FfmpegCapability, FsCapability, Pictures } from "./capabilities.ts";
import { render } from "./generated/aula-render.js";
import { VIDEO } from "./media.ts";

/** What a render task uses of `TaskCapabilities`: the files and ffmpeg. */
type RenderCapabilities = Capabilities<FfmpegCapability | FsCapability>;
/** The files. */
type FileCapabilities = Capabilities<FsCapability>;

/** A renderer error with its payload as the message. */
function payload(e: unknown): Error {
  if (e instanceof Error && "payload" in e && typeof e.payload === "string") return new Error(e.payload);
  return e instanceof Error ? e : new Error(String(e));
}

/** The player of the scene file `scene`. */
async function player(capabilities: FileCapabilities, scene: string): Promise<render.Player> {
  try {
    return render.Player.load(new Uint8Array(await capabilities.fs.readFile(scene)));
  } catch (e) {
    throw payload(e);
  }
}

/** Writes the pictures of each group of `job`: each tile as `<out>/<folder>/<name>.png`, and the
 * sheets `<out>/<folder>/sheet-NN.png` that tile them `cols`×`rows` with their names. Returns the
 * sheet paths. */
export async function pictures(capabilities: FileCapabilities, job: Pictures): Promise<string[]> {
  const scene = await player(capabilities, job.scene);
  const sheets: string[] = [];
  try {
    for (const group of job.groups) {
      const folder = path.join(job.out, group.folder);
      const tiles = await Promise.all(
        group.tiles.map(async (t) => {
          const held = scene.still(t.frame);
          if (t.embed === undefined) return { name: t.name, png: held };
          const picture =
            t.embed.picture === undefined ? undefined : new Uint8Array(await capabilities.fs.readFile(t.embed.picture));
          return { name: t.name, png: render.embedStill(held, picture, t.embed.lines) };
        }),
      );
      await capabilities.fs.mkdir(folder, { recursive: true });
      for (const tile of tiles) await capabilities.fs.writeFile(path.join(folder, `${tile.name}.png`), tile.png);
      const per = group.cols * group.rows;
      for (let page = 0; page * per < tiles.length; page++) {
        const out = path.join(folder, `sheet-${String(page).padStart(2, "0")}.png`);
        await capabilities.fs.writeFile(
          out,
          render.sheet(tiles.slice(page * per, (page + 1) * per), group.cols, group.rows),
        );
        sheets.push(out);
      }
    }
  } catch (e) {
    throw payload(e);
  } finally {
    // The worker runs many tasks: the scene's memory goes back to the renderer now.
    scene[Symbol.dispose]();
  }
  return sheets;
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
export async function clip(capabilities: RenderCapabilities, job: Clip): Promise<void> {
  await capabilities.fs.mkdir(path.dirname(job.out), { recursive: true });
  const scene = await player(capabilities, job.scene);
  const { width, height, fps } = VIDEO;
  const last = scene.frames() - 1;
  const input = ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${String(width)}x${String(height)}`, "-r", String(fps)];
  const output = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", job.out];
  try {
    await capabilities.ffmpeg([...input, "-i", "-", ...output], async (stdin) => {
      for (let k = 0; k < job.frames; k++) {
        const frame = Math.min(Math.max(Math.round((job.from + k / fps) * scene.fps()), 0), last);
        if (!(await write(stdin, scene.rgba(frame, width, height)))) return;
      }
    });
  } catch (e) {
    throw payload(e);
  } finally {
    scene[Symbol.dispose]();
  }
}
