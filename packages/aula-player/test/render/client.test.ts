import { Capabilities } from "@beff/diy";
import type { ClockCapability } from "aula-engine/capability";
import { expect, test } from "vitest";

import { renderClient } from "../../src/render/client.ts";
import { type Auto, type AutoFrame, autoResolution } from "../../src/render/resolution.ts";
import { type ScreenCapability, screenGate } from "../../src/render/screen-gate.ts";
import { unused } from "../fixtures/page-bag.ts";
import type { Prepared } from "../../src/render/protocol.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

/** The share of `steps` that are `step`. */
const share = (steps: readonly number[], step: number): number =>
  steps.filter((one) => one === step).length / steps.length;

/** The refreshes that paint number `count` takes: less than one. */
const quick = (_count: number): number => 0.5;

test("a worker that needs more than one refresh for each picture gets every second refresh, and each refresh again when it is fast", async () => {
  await using _run = await videoRun(await pageEngine());
  let refresh = 0;
  const asked: number[] = [];
  /** The paints that are not done, with the time when each one ends, in refreshes. */
  const paints: { ends: number; done: () => void }[] = [];
  let takes = quick;
  const client = renderClient((message) => {
    if (message.kind !== "show") throw new Error("only pictures");
    asked.push(message.seconds);
    return new Promise<Prepared | null | undefined>((resolve) => {
      const done = (): void => resolve(null);
      paints.push({ ends: refresh + takes(asked.length), done });
    });
  }, unused);
  /** The refreshes between two pictures, over `count` refreshes. */
  const play = async (count: number): Promise<number[]> => {
    const from = asked.length;
    for (let i = 0; i < count; i++) {
      refresh += 1;
      while (paints[0] != null && paints[0].ends <= refresh) paints.shift()?.done();
      for (let k = 0; k < 10; k++) await Promise.resolve();
      client.ahead(refresh * 8);
      client.show({ kind: "show", index: 0, seconds: refresh, ambientSeconds: refresh, behind: "world" });
    }
    return asked.slice(from + 1).map((at, i) => at - (asked[from + i] ?? 0));
  };
  expect(new Set(await play(60))).toEqual(new Set([1]));
  // One late paint does not change the rate.
  takes = (count) => (count === 61 ? 1.5 : 0.5);
  expect((await play(60)).filter((step) => step !== 1)).toEqual([2]);
  // Each second paint is late: with a picture at each refresh that is free, the steps are 1, 2, 1, 2.
  takes = (count) => (count % 2 === 0 ? 1.3 : 0.8);
  await play(120);
  // It tries each refresh again sometimes, and less often each time.
  expect(share(await play(4000), 2)).toBeGreaterThan(0.95);
  takes = quick;
  await play(4000);
  expect(new Set(await play(60))).toEqual(new Set([1]));
});

test("the delay to the screen is the refreshes until a paint ends and one more; it follows the page in steps smaller than a frame", async () => {
  await using _run = await videoRun(await pageEngine());
  let done: (() => void) | null | undefined = null;
  const client = renderClient(
    () =>
      new Promise<Prepared | null | undefined>((resolve) => {
        done = () => resolve(null);
      }),
    unused,
  );
  let time = 0;
  /** Plays `count` pictures: each one is painted before the refresh `late` after its own, `interval`
   * milliseconds apart. Gives the delays. */
  const play = async (count: number, late: number, interval: number): Promise<number[]> => {
    const delays: number[] = [];
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < late; k++) {
        time += interval;
        delays.push(client.ahead(time));
        if (k === 0) client.show({ kind: "show", index: 0, seconds: time, ambientSeconds: time, behind: "world" });
      }
      done?.();
      for (let k = 0; k < 10; k++) await Promise.resolve();
    }
    return delays;
  };
  // The page loads: its first time between two frames is 0.5 s, and it does not count more than another one.
  await play(1, 1, 10);
  for (const delay of await play(1, 1, 500)) expect(delay).toBeLessThan(0.036);
  expect((await play(5, 1, 1000 / 60)).at(-1)).toBeCloseTo(2 / 60);
  expect((await play(20, 1, 10)).at(-1)).toBeCloseTo(0.02);
  // One frame that is 1 s late does not move the picture by a frame.
  expect((await play(1, 1, 1000)).at(-1)).toBeLessThan(0.022);
  expect((await play(3, 1, 10)).at(-1)).toBeCloseTo(0.02);
  // Paints of two refreshes, then a slower screen, then fast again: the picture never goes back.
  const slow = await play(30, 2, 10);
  expect(slow.at(-1)).toBeCloseTo(0.03);
  const slower = await play(60, 1, 20);
  expect(slower.at(-1)).toBeCloseTo(0.04);
  const fast = await play(60, 1, 10);
  expect(fast.at(-1)).toBeCloseTo(0.02);
  const all = [...slow, ...slower, ...fast];
  for (const [i, delay] of all.entries()) expect(delay - (all[i - 1] ?? delay)).toBeGreaterThan(-0.01);
});

test("a browser that needs two refreshes to show each picture is never far behind, and the movement is regular", async () => {
  await using _run = await videoRun(await pageEngine());
  let refresh = 0;
  /** The pictures that the browser did not show yet, and what waits for an animation frame of the worker. */
  let behind = 0;
  let most = 0;
  const frames: (() => void)[] = [];
  const gate = screenGate(
    Capabilities.create<ClockCapability | ScreenCapability>({
      clock: { now: unused, wall: unused, after: () => ({ [Symbol.dispose]: () => undefined }) },
      screen: { frame: (then) => frames.push(then) },
    }),
  );
  const asked: number[] = [];
  const client = renderClient(async (message) => {
    if (message.kind !== "show") throw new Error("only pictures");
    asked.push(message.seconds);
    behind += 1;
    most = Math.max(most, behind);
    await gate();
    return null;
  }, unused);
  for (let i = 0; i < 6000; i++) {
    refresh += 1;
    // The worker gets an animation frame when the browser shows a picture.
    if (refresh % 2 === 0) {
      behind = Math.max(0, behind - 1);
      if (behind < 2) for (const then of frames.splice(0)) then();
    }
    for (let k = 0; k < 10; k++) await Promise.resolve();
    client.ahead(refresh * 8);
    client.show({ kind: "show", index: 0, seconds: refresh, ambientSeconds: refresh, behind: "world" });
  }
  expect(most).toBeLessThan(10);
  const steps = asked.slice(1).map((at, i) => at - (asked[i] ?? 0));
  expect(share(steps.slice(200), 2)).toBeGreaterThan(0.95);
});

/** A computer that plays with Auto, on a screen of `hz`. A paint takes `work` refreshes, and `pixels` more when the picture
 * has all the pixels of the stage. */
function computer(hz: number, work: number, pixels: number, side: number) {
  let auto: Auto = autoResolution(side);
  let time = 0;
  const paints: { ends: number; done: () => void }[] = [];
  const client = renderClient(
    (message) =>
      message.kind === "show"
        ? new Promise<Prepared | null | undefined>((resolve) => {
            const takes = work + pixels * auto.share() ** 2;
            paints.push({ ends: time + (takes * 1000) / hz, done: () => resolve(null) });
          })
        : Promise.resolve(null),
    unused,
  );
  return {
    share: () => auto.share(),
    /** Another video: the page starts Auto again. */
    open: (): void => {
      auto = autoResolution(side);
    },
    /** The browser stops for `seconds`. */
    stop: (seconds: number): void => {
      time += seconds * 1000;
    },
    /** `seconds` of animation frames. Gives each size that the picture had. */
    play: async (seconds: number, changes: Partial<AutoFrame>): Promise<number[]> => {
      const shares = [auto.share()];
      for (let i = 0; i < seconds * hz; i++) {
        time += 1000 / hz;
        while (paints[0] != null && paints[0].ends <= time) paints.shift()?.done();
        for (let k = 0; k < 10; k++) await Promise.resolve();
        client.ahead(time);
        const frame = { time, pictures: client.pictures(), plays: true, works: false, chapter: 1, ...changes };
        if (frame.plays) client.show({ kind: "show", index: 0, seconds: time, ambientSeconds: time, behind: "world" });
        auto.frame(frame);
        if (auto.share() === shares.at(-1)) continue;
        shares.push(auto.share());
        void client.post({ kind: "size", width: 2 * side, height: side, share: auto.share() });
      }
      return shares;
    },
  };
}

test("Auto: a computer that is too slow for the pixels gets half of them on each side after 5 seconds of play, until the next video", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const hz of [60, 120, 240]) {
    const slow = computer(hz, 0.2, 3, 2160);
    expect(await slow.play(6, {}), `${String(hz)} Hz`).toEqual([1]);
    expect(await slow.play(1.5, {}), `${String(hz)} Hz`).toEqual([1, 0.5]);
    expect(await slow.play(20, {}), `${String(hz)} Hz`).toEqual([0.5]);
    expect(await slow.play(20, { chapter: 2 }), `${String(hz)} Hz`).toEqual([0.5]);
    slow.open();
    expect(await slow.play(6, {})).toEqual([1]);
  }
});

test("Auto: when fewer pixels do not help, the picture gets all of them again, and Auto tries one time in each chapter", async () => {
  await using _run = await videoRun(await pageEngine());
  const slow = computer(60, 1.5, 0.2, 2160);
  expect(await slow.play(60, {})).toEqual([1, 0.5, 1]);
  expect(await slow.play(60, { chapter: 2 })).toEqual([1, 0.5, 1]);
  // A chapter that ends before the result is known gives no result.
  expect(await slow.play(8, { chapter: 3 })).toEqual([1, 0.5]);
  expect(await slow.play(1, { chapter: 4 })).toEqual([0.5, 1]);
});

test("Auto: the goal is the rate of the screen, and at most 120 pictures in a second", async () => {
  await using _run = await videoRun(await pageEngine());
  // A paint of 1.5 refreshes gives a picture at every second one.
  expect(await computer(120, 0.1, 1.4, 2160).play(20, {})).toEqual([1, 0.5]);
  expect(await computer(240, 0.1, 1.4, 2160).play(20, {})).toEqual([1]);
});

test("Auto: a stop, a pause, other work and a small stage do not make the picture smaller", async () => {
  await using _run = await videoRun(await pageEngine());
  const slow = computer(60, 0.2, 3, 2160);
  for (let i = 0; i < 5; i++) {
    expect(await slow.play(4, {})).toEqual([1]);
    if (i % 2 === 0) slow.stop(3);
    else await slow.play(3, { plays: false });
  }
  expect(await slow.play(20, { works: true })).toEqual([1]);
  expect(await computer(60, 0.2, 3, 1079).play(20, {})).toEqual([1]);
  // The seconds with other work do not count, and those before them stay.
  const busy = computer(60, 0.2, 3, 2160);
  await busy.play(4, {});
  await busy.play(3, { works: true });
  expect(await busy.play(5, {})).toEqual([1, 0.5]);
});
