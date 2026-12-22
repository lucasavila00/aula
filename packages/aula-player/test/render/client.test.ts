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
