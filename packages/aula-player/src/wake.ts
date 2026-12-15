// The screen wake lock (#931): the screen does not sleep while a video plays.
//
// The player draws on a canvas and plays its sound with Web Audio, not with a `<video>` element.
// So the browser and the system do not know that a video plays: after the idle time of the system,
// they dim the screen, lock it or start the screen saver. While the player wants the screen on
// (`hold(true)`), this module holds a screen wake lock (the Screen Wake Lock API,
// `navigator.wakeLock.request("screen")`).
//
// The lifecycle:
// - `hold(true)` asks for a lock, when the page is visible and no lock is held or asked for.
// - `hold(false)` releases the lock (a pause, the end of the video, another video, an error).
// - The browser releases the lock when the page is hidden. When the page is visible again and the
//   player still wants the lock, the module asks for a new lock (`visibilitychange`).
// - A lock that comes after `hold(false)` is released at once.
// - With no API, or when the browser refuses the lock (no permission, low battery, an insecure
//   origin), nothing happens: playback continues, and the viewer sees no error. The module asks
//   again only at the next `hold(true)` or when the page is visible again: a refusal does not
//   make a request on each animation frame.
// - When the page closes, the browser releases the lock.

import type { Capability } from "@beff/diy";

/** The screen wake lock of the page. */
export interface WakeLike {
  /** True: keep the screen on while the page is visible. False: let it sleep. The player calls
   * it after each event, so a call that changes nothing does nothing. */
  hold(on: boolean): void;
}
export type WakeCapability = Capability<"wake", WakeLike>;

/** The browser globals that the wake lock uses. `wakeLock` is undefined in a browser with no
 * Screen Wake Lock API. */
export interface WakeHost {
  navigator: { readonly wakeLock?: WakeLock | null | undefined };
  document: Pick<Document, "visibilityState" | "addEventListener">;
}

/** Releases `sentinel`. */
const release = (sentinel: WakeLockSentinel): void => {
  // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a lock that does not release is no error for the viewer (#931)
  sentinel.release().catch(() => undefined);
};

/** The screen wake lock of `host`'s page. */
export function screenWake({ navigator, document }: WakeHost): WakeLike {
  let wanted = false;
  /** The lock that the page holds now. */
  let lock: WakeLockSentinel | null | undefined = null;
  /** True while a request is on its way. */
  let asking = false;

  /** Asks for a lock when the player wants one, the page is visible and no lock is held or asked
   * for. */
  const ask = (): void => {
    const api = navigator.wakeLock;
    if (!wanted || lock != null || asking || api == null || document.visibilityState !== "visible") return;
    asking = true;
    // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- a refused lock is no error for the viewer: playback continues (#931)
    api.request("screen").then(
      (sentinel) => {
        asking = false;
        if (!wanted) {
          release(sentinel);
          return;
        }
        if (sentinel.released) return;
        lock = sentinel;
        // The browser releases the lock when the page is hidden.
        sentinel.addEventListener("release", () => {
          if (lock === sentinel) lock = null;
        });
      },
      () => {
        asking = false;
      },
    );
  };

  document.addEventListener("visibilitychange", ask);

  return {
    hold: (on) => {
      if (on === wanted) return;
      wanted = on;
      if (on) {
        ask();
        return;
      }
      const held = lock;
      lock = null;
      if (held) release(held);
    },
  };
}
