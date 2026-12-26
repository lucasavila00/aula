// The answer of the paint worker to a picture waits when the browser is behind with the pictures before it.
//
// A paint on a Canvas 2D context only gives commands to the graphics processor, so it ends at once, also when that
// processor needs more time than the screen gives (a 4K stage at 120 Hz). The pictures then wait in the browser, and
// after some hundreds of them the worker stops for seconds. The worker gets its own animation frames only as fast as
// the browser shows its canvas. So after `PICTURES` pictures with no animation frame, the answer waits for the next one,
// and the page asks for fewer pictures (`pace` of client.ts).

import type { Capabilities, Capability } from "@beff/diy";
import type { ClockCapability } from "aula-engine/capability";

/** `requestAnimationFrame` of the worker. */
export type ScreenCapability = Capability<"screen", { frame(then: () => void): void }>;

/** The pictures that the browser can be behind. */
const PICTURES = 6;
/** The most seconds that an answer waits: a canvas that is not on the page has no animation frames. */
const MOST = 0.25;

/** Gives a function to call after each picture: its promise ends when the page can ask for the next one. */
export function screenGate(capabilities: Capabilities<ClockCapability | ScreenCapability>): () => Promise<void> {
  /** The pictures since the last animation frame. */
  let pictures = 0;
  /** The browser gives animation frames to this worker. */
  let frames = false;
  let go: (() => void) | null | undefined = null;
  return async () => {
    pictures += 1;
    if (pictures === 1)
      capabilities.screen.frame(() => {
        frames = true;
        pictures = 0;
        go?.();
      });
    if (!frames || pictures <= PICTURES) return;
    const next = Promise.withResolvers<void>();
    go = next.resolve;
    using _stop = capabilities.clock.after(MOST, next.resolve);
    await next.promise;
    go = null;
  };
}
