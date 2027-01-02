import { describe, expect, test } from "vitest";

import { openVoice } from "../src/open-voice.ts";
import type { WorkerScope } from "../src/page-worker.ts";
import type { ToVoiceWorker } from "../src/voice-worker.ts";

/** What the worker of each voice tells the page. */
type FromAnyWorker = Parameters<WorkerScope<unknown, never>["postMessage"]>[0];

// The page's side of the worker of a voice, on a fake worker. The speech of the real module is in the tests of aula-cli
// (test/voice/native.test.ts), and the browser tests speak in the real worker.

function fakeWorker() {
  const posted: { message: ToVoiceWorker; transfer: Transferable[] }[] = [];
  const messages: ((event: MessageEvent<FromAnyWorker>) => void)[] = [];
  const errors: ((event: ErrorEvent) => void)[] = [];
  let ended = 0;
  function addEventListener(type: "message", listener: (event: MessageEvent<FromAnyWorker>) => void): void;
  function addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  function addEventListener(type: string, listener: (event: never) => void): void {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the overloads give each type its listener
    const list = (type === "message" ? messages : errors) as ((event: never) => void)[];
    list.push(listener);
  }
  return {
    posted,
    ended: () => ended,
    worker: {
      postMessage: (message: ToVoiceWorker, transfer: Transferable[]) => {
        posted.push({ message, transfer });
      },
      addEventListener,
      terminate: () => {
        ended++;
      },
    },
    tell: (data: FromAnyWorker) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the listener reads only `data`
      for (const listener of messages) listener({ data } as MessageEvent<FromAnyWorker>);
    },
    /** The worker did not load: the event of a script that is not there has no message. */
    lost: () => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the listener reads only these members
      const event = { message: "", preventDefault: () => undefined } as unknown as ErrorEvent;
      for (const listener of errors) listener(event);
    },
  };
}

const SCRIPT = "https://host.example/voice-worker.js";

/** A clock whose timers fire when the test says. */
function fakeClock() {
  const timers = new Map<() => void, number>();
  return {
    after: (seconds: number, then: () => void): Disposable => {
      timers.set(then, seconds);
      return { [Symbol.dispose]: () => timers.delete(then) };
    },
    /** The seconds of each timer that waits. */
    waits: () => [...timers.values()],
    fire: () => {
      for (const then of timers.keys()) then();
    },
  };
}

describe("openVoice", () => {
  test("the weights and the port move to the worker, when its code listens", async () => {
    const { worker, posted, tell } = fakeWorker();
    const { port1 } = new MessageChannel();
    const weights = Uint8Array.of(1, 2, 3);
    const failed: Error[] = [];
    const clock = fakeClock();
    const { opened } = openVoice({
      worker,
      script: SCRIPT,
      after: clock.after,
      weights: Promise.resolve(weights),
      port: port1,
      failed: (error) => failed.push(error),
    });
    await Promise.resolve();
    expect(posted).toEqual([]);
    tell({ kind: "listens" });
    expect(clock.waits()).toEqual([]);
    await opened;
    expect(posted).toEqual([{ message: { weights, port: port1 }, transfer: [weights.buffer, port1] }]);
    expect(failed).toEqual([]);
    port1.close();
  });

  test("a worker that does not load is the error of its script, and only the first error counts", () => {
    const { worker, tell, lost, ended } = fakeWorker();
    const { port1 } = new MessageChannel();
    const failed: Error[] = [];
    const clock = fakeClock();
    openVoice({
      worker,
      script: SCRIPT,
      after: clock.after,
      weights: Promise.resolve(new Uint8Array(1)),
      port: port1,
      failed: (error) => failed.push(error),
    });
    lost();
    tell({ kind: "crash", crash: { message: "later", place: null, stack: [] } });
    expect(failed.map((error) => error.message)).toEqual([`${SCRIPT} did not load`]);
    expect(ended()).toBe(1);
    expect(clock.waits()).toEqual([]);
    port1.close();
  });

  test("a worker whose code does not run in 30 seconds is an error, but not after a stop", () => {
    const { worker, ended } = fakeWorker();
    const { port1 } = new MessageChannel();
    const clock = fakeClock();
    const failed: Error[] = [];
    const open = () =>
      openVoice({
        worker,
        script: SCRIPT,
        after: clock.after,
        weights: Promise.resolve(new Uint8Array(1)),
        port: port1,
        failed: (error) => failed.push(error),
      });
    open().stop();
    expect(clock.waits()).toEqual([]);
    open();
    expect(clock.waits()).toEqual([30]);
    clock.fire();
    expect(failed.map((error) => error.message)).toEqual([`${SCRIPT} did not start in 30 seconds. Reload the page.`]);
    expect(ended()).toBe(2);
    port1.close();
  });
});
