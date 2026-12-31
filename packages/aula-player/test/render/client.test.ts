import { Capabilities } from "@beff/diy";
import type { ClockCapability } from "aula-engine/capability";
import { expect, test } from "vitest";

import { renderClient } from "../../src/render/client.ts";
import { type Auto, type AutoFrame, autoResolution } from "../../src/render/resolution.ts";
import { type ScreenCapability, screenGate } from "../../src/render/screen-gate.ts";
import { unused } from "../fixtures/page-bag.ts";
import type { Prepared } from "../../src/render/protocol.ts";
import { videoRun } from "@beff/aula/commands";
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
    /** The next part of the video: its paints take `nextWork` and `nextPixels` refreshes. */
    part: (nextWork: number, nextPixels: number): void => {
      work = nextWork;
      pixels = nextPixels;
    },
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

/** Work of a paint in refreshes, for a screen of `hz`: `work` and `pixels` are milliseconds. */
const slowComputer = (hz: number, work: number, pixels: number, side: number) =>
  computer(hz, (work * hz) / 1000, (pixels * hz) / 1000, side);

test("Auto: about 30 pictures in a second are enough on each screen, and the picture keeps all its pixels", async () => {
  await using _run = await videoRun(await pageEngine());
  // A paint of 32 ms gives 30 pictures in a second at 60, 120 and 240 Hz, 28.8 at 144 Hz and 27.5 at 165 Hz.
  for (const hz of [60, 120, 144, 165, 240])
    expect(await slowComputer(hz, 2, 30, 2160).play(60, {}), `${String(hz)} Hz`).toEqual([1]);
});

test("Auto: fewer than 30 pictures in a second give a picture of 75% after 5 seconds, and it stays when that is enough", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const hz of [60, 120, 144]) {
    // 45 ms with all the pixels, and 27 ms with 75%.
    const slow = slowComputer(hz, 4, 41, 2160);
    expect(await slow.play(6, {}), `${String(hz)} Hz`).toEqual([1]);
    expect(await slow.play(1.5, {}), `${String(hz)} Hz`).toEqual([1, 0.75]);
    expect(await slow.play(30, {}), `${String(hz)} Hz`).toEqual([0.75]);
    expect(await slow.play(30, { chapter: 2 }), `${String(hz)} Hz`).toEqual([0.75]);
    slow.open();
    expect(await slow.play(6, {}), `${String(hz)} Hz`).toEqual([1]);
  }
});

test("Auto: when 75% is not enough, the picture gets 50% after 5 more seconds, and never less", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const hz of [60, 120, 144]) {
    // 60 ms, 39 ms and 24 ms.
    const slow = slowComputer(hz, 12, 48, 2160);
    expect(await slow.play(12, {}), `${String(hz)} Hz`).toEqual([1, 0.75]);
    expect(await slow.play(2, {}), `${String(hz)} Hz`).toEqual([0.75, 0.5]);
    expect(await slow.play(30, {}), `${String(hz)} Hz`).toEqual([0.5]);
    // 130 ms, 79 ms and 42 ms: 50% helps, but it is not enough.
    expect(await slowComputer(hz, 13, 117, 2160).play(60, {}), `${String(hz)} Hz`).toEqual([1, 0.75, 0.5]);
  }
  // 36 ms, 34.4 ms and 33.3 ms: at 60 Hz the gain of 75% does not show, because a paint still needs three refreshes.
  expect(await slowComputer(60, 32.3, 3.7, 2160).play(60, {})).toEqual([1, 0.75, 0.5]);
});

test("Auto: when 50% does not help, the picture gets all its pixels again, and Auto tries one time in each chapter", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const hz of [60, 120, 144]) {
    const slow = slowComputer(hz, 42, 3, 2160);
    expect(await slow.play(60, {}), `${String(hz)} Hz`).toEqual([1, 0.75, 0.5, 1]);
    expect(await slow.play(60, { chapter: 2 }), `${String(hz)} Hz`).toEqual([1, 0.75, 0.5, 1]);
    // A chapter that ends before the result is known gives no result.
    expect(await slow.play(8, { chapter: 3 }), `${String(hz)} Hz`).toEqual([1, 0.75]);
    expect(await slow.play(1, { chapter: 4 }), `${String(hz)} Hz`).toEqual([0.75, 1]);
  }
});

test("Auto: when 75% was enough and 50% does not help in a heavier part, the picture gets 75% again", async () => {
  await using _run = await videoRun(await pageEngine());
  const heavy = [(26 * 60) / 1000, (39 * 60) / 1000] as const;
  // 45 ms with all the pixels, and 27 ms with 75%. Then 65 ms, 48 ms and 36 ms: 15, 20 and 20 pictures in a second.
  const slow = slowComputer(60, 4, 41, 2160);
  expect(await slow.play(20, {})).toEqual([1, 0.75]);
  slow.part(...heavy);
  expect(await slow.play(60, {})).toEqual([0.75, 0.5, 0.75]);
  // A chapter that starts before the result is known.
  expect(await slow.play(8, { chapter: 2 })).toEqual([0.75, 0.5]);
  expect(await slow.play(1, { chapter: 3 })).toEqual([0.5, 0.75]);
});

test("Auto: a smaller picture has 540 pixels or more on its shorter side", async () => {
  await using _run = await videoRun(await pageEngine());
  // Each size helps, and none is enough.
  expect(await slowComputer(60, 13, 117, 1080).play(60, {})).toEqual([1, 0.75, 0.5]);
  expect(await slowComputer(60, 13, 117, 1079).play(60, {})).toEqual([1, 0.75]);
  expect(await slowComputer(60, 13, 117, 720).play(60, {})).toEqual([1, 0.75]);
  expect(await slowComputer(60, 13, 117, 719).play(60, {})).toEqual([1]);
});

test("Auto: a stop, a pause and other work do not make the picture smaller", async () => {
  await using _run = await videoRun(await pageEngine());
  const slow = computer(60, 0.2, 3, 2160);
  for (let i = 0; i < 5; i++) {
    expect(await slow.play(4, {})).toEqual([1]);
    if (i % 2 === 0) slow.stop(3);
    else await slow.play(3, { plays: false });
  }
  expect(await slow.play(20, { works: true })).toEqual([1]);
  // The seconds with other work do not count, and those before them stay.
  const busy = computer(60, 0.2, 3, 2160);
  await busy.play(4, {});
  await busy.play(3, { works: true });
  expect(await busy.play(5, {})).toEqual([1, 0.75]);
});
