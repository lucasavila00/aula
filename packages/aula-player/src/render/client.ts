// The page's side of the render task (render-task.ts): each message is a call of the paint worker. The page asks for a
// frame on each animation frame; a frame waits while the frame before it paints, and only the last
// one that the page asked for goes: when the worker is late, the frames between are skipped.
//
// While a task says that textures of the pictures wait to be made, the client asks for one
// "texture" task at a time: the frames go between them.
//
// The stills of an article, a thumbnail and a slide frame are calls of the same worker.

import type { Capabilities } from "@beff/diy";
import type { RunStorageCapability, SceneFile } from "aula-engine";

import type { PageAssetsCapability, PageCapability, ThreadCapability } from "../capabilities.ts";
import { getPaintWorkerMemoized } from "../workers/page-workers.ts";
import { transferables } from "../workers/transfer.ts";
import type { Rendered, RenderScene, TextureMade, ToRender, ToSlide } from "./protocol.ts";

/** What the paint worker of the page uses. */
type PaintCapabilities = Capabilities<PageAssetsCapability | RunStorageCapability | ThreadCapability>;

/** The part of the render task that the page uses (view.ts). */
export interface RenderLike {
  /** Gives `message` to the render task. Its buffers, canvas and bitmaps move. */
  post(message: ToRender): void;
  /** Gives the bytes of a scene to the render worker at once, before its `add` (protocol.ts). */
  scene(scene: RenderScene): void;
  /** Calls `listener` after each task of the render task: with the texture that it made (none
   * for a task that makes none), and whether textures wait to be made. */
  listen(listener: (made: TextureMade | null | undefined, more: boolean) => void): void;
}

/** The render task on `run` (a call of the paint worker), and its scene port on `send`. */
export function renderClient(
  run: (message: ToRender) => Promise<Rendered>,
  send: (scene: RenderScene) => void,
): RenderLike {
  /** A frame paints now. */
  let painting = false;
  /** The last frame that the page asked for while a frame painted. */
  let next: ToRender | null | undefined = null;
  /** A "texture" task runs now. */
  let making = false;
  let listener: ((made: TextureMade | null | undefined, more: boolean) => void) | null | undefined = null;
  /** Asks for "texture" tasks while textures wait. */
  const make = async (): Promise<void> => {
    making = true;
    let more = true;
    while (more) {
      const answer = await run({ kind: "texture" });
      listener?.(answer.made, answer.more);
      more = answer.more;
    }
    making = false;
  };
  const answered = (answer: Rendered): void => {
    listener?.(answer.made, answer.more);
    if (answer.more && !making) void make();
  };
  const show = async (message: ToRender): Promise<void> => {
    painting = true;
    let current: ToRender | null | undefined = message;
    while (current != null) {
      answered(await run(current));
      current = next;
      next = null;
    }
    painting = false;
  };
  return {
    post(message) {
      if (message.kind !== "show") {
        void run(message).then(answered);
        return;
      }
      if (painting) next = message;
      else void show(message);
    },
    scene: send,
    listen(found) {
      listener = found;
    },
  };
}

/** The render task of the paint worker. The scene bytes of the player go on a port of their own
 * (protocol.ts `RenderScene`): the first call gives the worker its end. */
export function pageRenderer(
  capabilities: Capabilities<PageAssetsCapability | PageCapability | RunStorageCapability | ThreadCapability>,
): RenderLike {
  const worker = getPaintWorkerMemoized(capabilities);
  const scenes = capabilities.page.channel();
  void worker.call("scenePort", { port: scenes.port2 });
  return renderClient(
    (message) => worker.call("take", message),
    (scene) => {
      scenes.port1.postMessage(scene, transferables(scene));
    },
  );
}

/** The PNG of each frame of `frames` of `scene`: the stills of an article (#1265). */
export const paintStills = (capabilities: PaintCapabilities, scene: SceneFile, frames: number[]): Promise<Blob[]> =>
  getPaintWorkerMemoized(capabilities).call("stills", { scene, frames });

/** The bitmap of the thumbnail scene `scene` (ADR 16): it moves to the page. */
export const paintThumbnail = (capabilities: PaintCapabilities, scene: SceneFile): Promise<ImageBitmap> =>
  getPaintWorkerMemoized(capabilities).call("thumbnail", { scene });

/** Gives `message` to the slide task (#1262): it paints one slide frame live
 * on the slides page's canvas, with the sampler module of the render task. */
export const paintSlide = (capabilities: PaintCapabilities, message: ToSlide): Promise<{ frame: number }> =>
  getPaintWorkerMemoized(capabilities).call("slide", message);
