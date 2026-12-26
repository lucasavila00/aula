import { Capabilities } from "@beff/diy";
import type { ClockCapability } from "aula-engine/capability";
import { expect, test } from "vitest";

import { renderClient } from "../../src/render/client.ts";
import { type ScreenCapability, screenGate } from "../../src/render/screen-gate.ts";
import { unused } from "../fixtures/page-bag.ts";
import type { Rendered, ToRender } from "../../src/render/protocol.ts";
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
    return new Promise<Rendered>((resolve) => {
      const done = (): void => resolve({ made: null, more: false });
      paints.push({ ends: refresh + takes(asked.length), done });
    });
  });
  /** The refreshes between two pictures, over `count` refreshes. */
  const play = async (count: number): Promise<number[]> => {
    const from = asked.length;
    for (let i = 0; i < count; i++) {
      refresh += 1;
      while (paints[0] != null && paints[0].ends <= refresh) paints.shift()?.done();
      for (let k = 0; k < 10; k++) await Promise.resolve();
      client.ahead(refresh * 8);
      client.show({ kind: "show", index: 0, seconds: refresh, camera: refresh });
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

test("while a task says that textures wait, one texture task at a time goes, and each texture reaches the page", async () => {
  await using _run = await videoRun(await pageEngine());
  const ran: ToRender[] = [];
  let left = 3;
  const client = renderClient((message) => {
    ran.push(message);
    if (message.kind !== "texture") return Promise.resolve({ made: null, more: left > 0 });
    left -= 1;
    return Promise.resolve({ made: { index: 1, id: 7, made: 3 - left }, more: left > 0 });
  });
  const made: number[] = [];
  client.listen((texture) => {
    if (texture) made.push(texture.made);
  });
  client.post({ kind: "size", width: 4, height: 4 });
  client.post({ kind: "size", width: 8, height: 8 });
  for (let i = 0; i < 30; i++) await Promise.resolve();
  expect(ran.map((m) => m.kind)).toEqual(["size", "size", "texture", "texture", "texture"]);
  expect(made).toEqual([1, 2, 3]);
});

test("the delay to the screen is the refreshes until a paint ends and one more; it follows the page in steps smaller than a frame", async () => {
  await using _run = await videoRun(await pageEngine());
  let done: (() => void) | null | undefined = null;
  const client = renderClient(
    () =>
      new Promise<Rendered>((resolve) => {
        done = () => resolve({ made: null, more: false });
      }),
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
        if (k === 0) client.show({ kind: "show", index: 0, seconds: time, camera: time });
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
    return { made: null, more: false };
  });
  for (let i = 0; i < 6000; i++) {
    refresh += 1;
    // The worker gets an animation frame when the browser shows a picture.
    if (refresh % 2 === 0) {
      behind = Math.max(0, behind - 1);
      if (behind < 2) for (const then of frames.splice(0)) then();
    }
    for (let k = 0; k < 10; k++) await Promise.resolve();
    client.ahead(refresh * 8);
    client.show({ kind: "show", index: 0, seconds: refresh, camera: refresh });
  }
  expect(most).toBeLessThan(10);
  const steps = asked.slice(1).map((at, i) => at - (asked[i] ?? 0));
  expect(share(steps.slice(200), 2)).toBeGreaterThan(0.95);
});
