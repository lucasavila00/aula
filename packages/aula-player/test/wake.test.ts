import { describe, expect, test } from "vitest";

import { screenWake, type WakeHost } from "../src/wake.ts";

/** A lock of the fake browser: it says when it is released. */
class Sentinel extends EventTarget implements WakeLockSentinel {
  released = false;
  readonly type: WakeLockType = "screen";
  onrelease: WakeLockSentinel["onrelease"] = null;
  readonly log: string[];
  constructor(log: string[]) {
    super();
    this.log = log;
  }
  release(): Promise<void> {
    if (!this.released) {
      this.released = true;
      this.log.push("release");
      this.dispatchEvent(new Event("release"));
    }
    return Promise.resolve();
  }
}

/** A page with the Screen Wake Lock API, as a browser has it: a hidden page gets no lock, and
 * hiding the page releases its lock. `refuse` makes the browser refuse each request. */
function page(api: boolean) {
  const log: string[] = [];
  const locks: Sentinel[] = [];
  let state: DocumentVisibilityState = "visible";
  const events = new EventTarget();
  const browser = { refuse: false };
  const wakeLock = {
    request: (): Promise<WakeLockSentinel> => {
      log.push("request");
      if (browser.refuse || state !== "visible") return Promise.reject(new DOMException("no", "NotAllowedError"));
      const sentinel = new Sentinel(log);
      locks.push(sentinel);
      return Promise.resolve(sentinel);
    },
  };
  const host: WakeHost = {
    navigator: api ? { wakeLock } : {},
    document: {
      get visibilityState() {
        return state;
      },
      addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        events.addEventListener(type, listener);
      },
    },
  };
  const visibility = async (to: DocumentVisibilityState): Promise<void> => {
    state = to;
    if (to === "hidden") for (const lock of locks) await lock.release();
    events.dispatchEvent(new Event("visibilitychange"));
    await settle();
  };
  return { host, log, browser, visibility };
}

/** Lets the promises of the requests settle. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("the screen wake lock", () => {
  test("hold takes one lock, and a second hold takes no other; release releases it", async () => {
    const { host, log } = page(true);
    const holdWake = screenWake(host);
    holdWake(true);
    holdWake(true);
    await settle();
    expect(log).toEqual(["request"]);
    holdWake(false);
    holdWake(false);
    await settle();
    expect(log).toEqual(["request", "release"]);
  });

  test("a lock that comes after the release is released at once", async () => {
    const { host, log } = page(true);
    const holdWake = screenWake(host);
    holdWake(true);
    holdWake(false);
    await settle();
    expect(log).toEqual(["request", "release"]);
  });

  test("a page that is visible again takes a new lock while it holds, and none after a release", async () => {
    const { host, log, visibility } = page(true);
    const holdWake = screenWake(host);
    holdWake(true);
    await settle();
    await visibility("hidden");
    expect(log).toEqual(["request", "release"]);
    await visibility("visible");
    expect(log).toEqual(["request", "release", "request"]);
    holdWake(false);
    await visibility("hidden");
    await visibility("visible");
    expect(log).toEqual(["request", "release", "request", "release"]);
  });

  test("a refusal is not an error, and the module does not ask again until the next hold", async () => {
    const { host, log, browser } = page(true);
    browser.refuse = true;
    const holdWake = screenWake(host);
    holdWake(true);
    await settle();
    holdWake(true);
    await settle();
    expect(log).toEqual(["request"]);
    browser.refuse = false;
    holdWake(false);
    holdWake(true);
    await settle();
    expect(log).toEqual(["request", "request"]);
  });

  test("with no API, hold does nothing", async () => {
    const { host, visibility } = page(false);
    const holdWake = screenWake(host);
    expect(() => {
      holdWake(true);
    }).not.toThrow();
    await visibility("hidden");
    await visibility("visible");
    expect(() => {
      holdWake(false);
    }).not.toThrow();
  });
});
