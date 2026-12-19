// A build stops its Container gracefully: SIGTERM first, waits for monitor(), and destroys the
// Container only if it still runs after 5 s.

import { expect, test } from "vitest";

import { stopContainer } from "../src/container.ts";

test("a build stops its Container with SIGTERM, waits for it to exit and does not destroy it", async () => {
  const calls: string[] = [];
  const exited = Promise.withResolvers<void>();
  let running = true;
  const container = {
    get running() {
      return running;
    },
    signal(signal: number) {
      calls.push(`signal ${signal}`);
      running = false;
      exited.resolve();
    },
    monitor() {
      calls.push("monitor");
      return exited.promise;
    },
    async destroy() {
      calls.push("destroy");
    },
  };
  await stopContainer(container);
  expect(calls).toEqual(["signal 15", "monitor"]);
});

test("a build destroys its Container when it does not exit after SIGTERM", async () => {
  const calls: string[] = [];
  let running = true;
  const container = {
    get running() {
      return running;
    },
    signal(signal: number) {
      calls.push(`signal ${signal}`);
    },
    monitor() {
      calls.push("monitor");
      return new Promise<void>(() => undefined);
    },
    async destroy() {
      calls.push("destroy");
      running = false;
    },
  };
  await stopContainer(container, 5);
  expect(calls).toEqual(["signal 15", "monitor", "destroy"]);
});

test("a build does not stop a Container that is not running", async () => {
  const calls: string[] = [];
  const container = {
    get running() {
      return false;
    },
    signal(signal: number) {
      calls.push(`signal ${signal}`);
    },
    monitor() {
      calls.push("monitor");
      return Promise.resolve();
    },
    async destroy() {
      calls.push("destroy");
    },
  };
  await stopContainer(container);
  expect(calls).toEqual([]);
});
