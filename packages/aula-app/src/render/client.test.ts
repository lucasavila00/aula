import { expect, test } from "vitest";

import { renderClient } from "./client.ts";
import type { ToRender } from "./protocol.ts";

test("a frame waits for the frame that paints, and only the last frame that waits goes", async () => {
  const ran: ToRender[] = [];
  const done: (() => void)[] = [];
  const client = renderClient((message) => {
    ran.push(message);
    return new Promise((resolve) => done.push(resolve));
  });
  client.post({ kind: "show", index: 0, frame: 1 });
  client.post({ kind: "show", index: 0, frame: 2 });
  client.post({ kind: "show", index: 0, frame: 3 });
  client.post({ kind: "size", width: 2, height: 2 });
  expect(ran.map((m) => m.kind)).toEqual(["show", "size"]);
  done.shift()?.();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(ran.at(-1)).toEqual({ kind: "show", index: 0, frame: 3 });
  done.shift()?.();
  done.shift()?.();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  expect(ran).toHaveLength(3);
});
