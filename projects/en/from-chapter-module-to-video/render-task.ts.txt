// The render tasks of the worker pool: the frames of the scene of one chapter, drawn by the
// renderer component (crates/aula-render, in ./generated): it samples the frames of the scene
// (crates/aula-scene), vello_cpu draws them, and they are encoded as PNG files (`pictures`), or
// ffmpeg encodes them as a video (`clip`). The main process gives one `pictures` task for each
// contact sheet and one `clip` task for each chapter, so they render in parallel.

import path from "node:path";
import type { Writable } from "node:stream";

import type { Capabilities } from "@beff/diy";

import type { AssetsCapability, RunStorageCapability } from "aula-engine";
import type { SpawnCapability } from "aula-project/node";
import type { FsCapability } from "aula-voice/node";

import type { Clip, Pictures, Ran } from "./capabilities.ts";
import type { Player } from "./generated/interfaces/exports/aula-render-render.js";
import { run } from "./process.ts";
import { getRendererMemoized } from "./renderer.ts";

/** What the pictures use of `TaskCapabilities`: the files, and the renderer of the worker. */
type PictureCapabilities = Capabilities<AssetsCapability | FsCapability | RunStorageCapability>;
/** What a clip uses besides: child processes (ffmpeg). */
type ClipCapabilities = Capabilities<AssetsCapability | FsCapability | RunStorageCapability | SpawnCapability>;

/** The player of the scene file `scene`. */
async function player(capabilities: PictureCapabilities, scene: string): Promise<Player> {
  const render = await getRendererMemoized(capabilities);
  return render.Player.load(new Uint8Array(await capabilities.fs.readFile(scene)));
}

/** Writes the pictures of the page of `job`: each tile as `<out>/<folder>/<name>.png`, and the
 * sheet `<out>/<folder>/<file>` that tiles them `cols`×`rows` with their names. Returns the sheet
 * path. The sheet tiles the pictures that the renderer drew, with no PNG decode. */
export async function pictures(capabilities: PictureCapabilities, job: Pictures): Promise<string> {
  // The worker runs many tasks: `using` gives the scene's memory back to the renderer when the
  // task ends, also after an error. A `DisposableStack` does the same for the pictures.
  const render = await getRendererMemoized(capabilities);
  using scene = await player(capabilities, job.scene);
  using drawn = new DisposableStack();
  const { page } = job;
  const { folder, cols, rows, file } = page;
  const out = path.join(job.out, folder, file);
  const tiles = await Promise.all(
    page.tiles.map(async (t) => {
      const held = drawn.use(scene.still(t.frame, job.guides));
      if (t.embed == null) return { name: t.name, picture: held };
      const picture =
        t.embed.picture == null ? undefined : new Uint8Array(await capabilities.fs.readFile(t.embed.picture));
      return { name: t.name, picture: drawn.use(render.embedStill(held, picture, t.embed.lines)) };
    }),
  );
  await capabilities.fs.mkdir(path.dirname(out), { recursive: true });
  for (const tile of tiles) {
    await capabilities.fs.writeFile(path.join(job.out, folder, `${tile.name}.png`), tile.picture.png());
  }
  await capabilities.fs.writeFile(out, render.sheet(tiles, cols, rows));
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

/** Writes the frames of one chapter as an H.264 MP4 file at the size and the rate of `job`: the
 * scene frame of each video frame (`job.frames`), with the caption of that frame over it (the
 * engine's commands, drawn after the frame as the player draws them), encoded by ffmpeg with the
 * arguments that the engine's export plan gives (`job.ffmpeg`). Gives how ffmpeg ended: null when it
 * is not on the PATH. */
export async function clip(capabilities: ClipCapabilities, job: Clip): Promise<Ran | null | undefined> {
  await capabilities.fs.mkdir(path.dirname(job.out), { recursive: true });
  using scene = await player(capabilities, job.scene);
  const { width, height } = job;
  const feed = async (stdin: Writable): Promise<void> => {
    for (const [k, frame] of job.frames.entries()) {
      const over = job.captions.find((c) => c.from <= k && k < c.to)?.over;
      if (!(await write(stdin, scene.rgba(frame, width, height, over)))) return;
    }
  };
  return await run(capabilities, "ffmpeg", job.ffmpeg, { feed });
}
