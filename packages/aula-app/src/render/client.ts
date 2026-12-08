// The page's side of the render task (render-task.ts): each message is a task on the worker pool,
// with the affinity "render", so one worker keeps the canvas and the samplers. The page asks for a
// frame on each animation frame; a frame waits while the frame before it paints, and only the last
// one that the page asked for goes: when the worker is late, the frames between are skipped.

import type { ToRender } from "./protocol.ts";

/** The part of the render task that the page uses (view.ts). */
export interface RenderLike {
  /** Gives `message` to the render task. Its buffers, canvas and bitmaps move. */
  post(message: ToRender): void;
}

/** The render task on `run` (a task on the pool, with its affinity). A task that fails goes up to
 * the page's error handler. */
export function renderClient(run: (message: ToRender) => Promise<void>): RenderLike {
  /** A frame paints now. */
  let painting = false;
  /** The last frame that the page asked for while a frame painted. */
  let next: ToRender | null = null;
  const show = async (message: ToRender): Promise<void> => {
    painting = true;
    let current: ToRender | null = message;
    while (current !== null) {
      await run(current);
      current = next;
      next = null;
    }
    painting = false;
  };
  return {
    post(message) {
      if (message.kind !== "show") {
        void run(message);
        return;
      }
      if (painting) next = message;
      else void show(message);
    },
  };
}
