// A build stops its Container gracefully: SIGTERM first, waits for monitor(), and destroys the
// Container only if it still runs after 5 s.

import { expect, test } from "vitest";

import { type CommandContainer, retryCommand, runCommand, stopContainer, TIMED_OUT } from "../src/container.ts";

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

test("a build tolerates a Container monitor that rejects for the non-zero exit of SIGTERM", async () => {
  const calls: string[] = [];
  let running = true;
  const container = {
    get running() {
      return running;
    },
    signal(signal: number) {
      calls.push(`signal ${signal}`);
      running = false;
    },
    monitor() {
      calls.push("monitor");
      return Promise.reject(new Error("Container exited with unexpected exit code: 143"));
    },
    async destroy() {
      calls.push("destroy");
    },
  };
  await stopContainer(container);
  expect(calls).toEqual(["signal 15", "monitor"]);
});

test("a command that runs past its deadline is killed and gives the timeout code", async () => {
  let aborted = false;
  const container = {
    exec(_cmd: string[], options?: { signal?: AbortSignal | null | undefined } | null | undefined) {
      options?.signal?.addEventListener("abort", () => {
        aborted = true;
      });
      return Promise.resolve({
        output: () => new Promise<{ stdout: ArrayBuffer; exitCode: number }>(() => undefined),
      });
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake Container.exec with only output()
  const fake = container as unknown as CommandContainer;
  const result = await runCommand(fake, ["git", "fetch"], { timeoutMs: 20 });
  expect(result.code).toBe(TIMED_OUT);
  expect(result.output).toBe("timed out after 0 s");
  expect(aborted).toBe(true);
});

test("a command that rejects because its abort signal fired gives the timeout code", async () => {
  const container = {
    exec(_cmd: string[], options?: { signal?: AbortSignal | null | undefined } | null | undefined) {
      return new Promise<never>((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      });
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake Container.exec that rejects on abort
  const fake = container as unknown as CommandContainer;
  const result = await runCommand(fake, ["git", "fetch"], { timeoutMs: 20 });
  expect(result.code).toBe(TIMED_OUT);
});

test("a command gives its exit code and output", async () => {
  const output = new TextEncoder().encode("hello\n").buffer;
  const container = {
    exec() {
      return Promise.resolve({
        output: () => Promise.resolve({ stdout: output, exitCode: 3 }),
      });
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake Container.exec with only output()
  const fake = container as unknown as CommandContainer;
  expect(await runCommand(fake, ["true"], { timeoutMs: 1000 })).toEqual({ code: 3, output: "hello\n" });
});

test("a transient failure runs again and the retry can pass", async () => {
  const results = [
    { code: TIMED_OUT, output: "timed out after 45 s" },
    { code: 0, output: "" },
  ];
  const seen: number[] = [];
  const result = await retryCommand(() => Promise.resolve(results.shift() ?? { code: 1, output: "" }), {
    attempts: 2,
    retry: (one) => one.code !== 0,
    onRetry: (one, next) => seen.push(one.code, next),
  });
  expect(result).toEqual({ code: 0, output: "" });
  expect(seen).toEqual([TIMED_OUT, 1]);
});
