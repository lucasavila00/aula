// The render tasks of the worker pool: the frames of the scene of one chapter, drawn by the
// renderer component (crates/aula-render, in ./generated): it samples the frames of the scene
// (crates/aula-scene), vello_cpu draws them, and they are encoded as PNG files (`pictures`), or
// ffmpeg encodes them as a video (`clip`). The main process gives one `pictures` task for each
// contact sheet and one `clip` task for each chapter, so they render in parallel.

import path from "node:path";
import type { Writable } from "node:stream";

import type { Capabilities } from "@beff/diy";

import type { CaptionPictures, Clip, FfmpegCapability, Pictures } from "./capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { render } from "./generated/aula-render.js";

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

/** Writes the pictures of the page of `job`: each tile as `<out>/<folder>/<name>.png`, and the
 * sheet `<out>/<folder>/<sheet>` that tiles them `cols`×`rows` with their names. Returns the sheet
 * path. The sheet tiles the pictures that the renderer drew, with no PNG decode. */
export async function pictures(capabilities: FileCapabilities, job: Pictures): Promise<string> {
  // The worker runs many tasks: `using` gives the scene's memory back to the renderer when the
  // task ends, also after an error. A `DisposableStack` does the same for the pictures.
  using scene = await player(capabilities, job.scene);
  using drawn = new DisposableStack();
  const { page } = job;
  const { folder, cols, rows, sheet } = page;
  const out = path.join(job.out, folder, sheet);
  try {
    const tiles = await Promise.all(
      page.tiles.map(async (t) => {
        const held = drawn.use(scene.still(t.frame, job.guides, job.noticeBand));
        if (t.embed == null) return { name: t.name, picture: held };
        const picture =
          t.embed.picture == null ? undefined : new Uint8Array(await capabilities.fs.readFile(t.embed.picture));
        return { name: t.name, picture: drawn.use(render.embedStill(held, picture, t.embed.lines, job.noticeBand)) };
      }),
    );
    await capabilities.fs.mkdir(path.dirname(out), { recursive: true });
    for (const tile of tiles) {
      await capabilities.fs.writeFile(path.join(job.out, folder, `${tile.name}.png`), tile.picture.png());
    }
    await capabilities.fs.writeFile(out, render.sheet(tiles, cols, rows));
  } catch (e) {
    throw payload(e);
  }
  return out;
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

/** Writes the frames of one chapter as an H.264 MP4 file at the size and the rate of `job`.
 * Frame `k` is at second `from + k / fps` of the chapter, on the nearest frame of the scene, up to
 * its last frame (at 30 fps, every second frame of the scene at 60 fps). */
export async function clip(capabilities: RenderCapabilities, job: Clip): Promise<void> {
  await capabilities.fs.mkdir(path.dirname(job.out), { recursive: true });
  using scene = await player(capabilities, job.scene);
  const { width, height, fps } = job;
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
  }
}

/** Writes each caption of `job` as a PNG file: the caption line of the player on a transparent
 * picture (`render.caption`). */
export async function captions(capabilities: FileCapabilities, job: CaptionPictures): Promise<void> {
  for (const { text, out } of job.captions) {
    try {
      using picture = render.caption(text, job.width, job.height, job.style);
      await capabilities.fs.writeFile(out, picture.png());
    } catch (e) {
      throw payload(e);
    }
  }
}
