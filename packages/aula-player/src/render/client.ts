// The page's side of the render task (render-task.ts): each message is a task on the worker pool,
// with the affinity "render", so one worker keeps the canvas and the samplers. The page asks for a
// frame on each animation frame; a frame waits while the frame before it paints, and only the last
// one that the page asked for goes: when the worker is late, the frames between are skipped.
//
// While a task says that textures of the pictures wait to be made, the client asks for one
// "texture" task at a time: the frames go between them.

import type { Rendered, RenderScene, TextureMade, ToRender } from "./protocol.ts";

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

/** The render task on `run` (a task on the pool, with its affinity), and its scene port on `send`.
 * A task that fails goes up to the page's error handler. */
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
