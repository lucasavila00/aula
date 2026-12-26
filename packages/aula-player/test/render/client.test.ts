import { expect, test } from "vitest";

import { renderClient } from "../../src/render/client.ts";
import type { Rendered, ToRender } from "../../src/render/protocol.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

const noScenes = (): void => undefined;

test("a frame waits for the frame that paints, and only the last frame that waits goes", async () => {
  await using _run = await videoRun(await pageEngine());
  const ran: ToRender[] = [];
  const done: (() => void)[] = [];
  const client = renderClient((message) => {
    ran.push(message);
    return new Promise<Rendered>((resolve) => done.push(() => resolve({ made: null, more: false })));
  }, noScenes);
  client.post({ kind: "show", index: 0, seconds: 1, camera: 1 });
  client.post({ kind: "show", index: 0, seconds: 2, camera: 2 });
  client.post({ kind: "show", index: 0, seconds: 3, camera: 3 });
  client.post({ kind: "size", width: 2, height: 2 });
  expect(ran.map((m) => m.kind)).toEqual(["show", "size"]);
  done.shift()?.();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(ran.at(-1)).toEqual({ kind: "show", index: 0, seconds: 3, camera: 3 });
  done.shift()?.();
  done.shift()?.();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(ran).toHaveLength(3);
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
  }, noScenes);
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
    noScenes,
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
        if (k === 0) client.post({ kind: "show", index: 0, seconds: time, camera: time });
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
