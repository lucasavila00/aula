// The output of one run: results and progress print at once.
import { expect, test } from "vitest";

import { runLog } from "../src/run-log.ts";

test("a terminal replaces one progress line and clears it before a result; a server gets each one as a line", () => {
  const written: string[] = [];
  const output = runLog(
    {
      stdout: (text) => written.push(`out ${text}`),
      stderr: (text) => written.push(`err ${text}`),
      progress: (text) => written.push(`now ${text}`),
    },
    "terminal",
    () => 0,
  );
  using run = output;
  run.log.progress?.("checking 1/2 a");
  run.log.progress?.("checking 2/2 b");
  run.log.out("done");
  expect(written).toEqual([
    "now \r\x1b[2Kchecking 1/2 a",
    "now \r\x1b[2Kchecking 2/2 b",
    "now \r\x1b[2K",
    "out done\n",
  ]);
  const nothing = () => undefined;
  const piped = runLog({ stdout: nothing, stderr: nothing, progress: nothing }, "none", () => 0);
  expect(piped.log.progress).toBeNull();
  const lines: string[] = [];
  using server = runLog(
    { stdout: (text) => lines.push(`out ${text}`), stderr: nothing, progress: nothing },
    "server",
    () => 0,
  );
  server.log.progress?.("checking 1/2 a");
  server.log.progress?.(null);
  server.log.out("done");
  expect(lines).toEqual(["out checking 1/2 a\n", "out done\n"]);
});

test("a long part of a command prints a line only after 5 seconds with no other one, and only for a server", () => {
  let now = 0;
  const lines: string[] = [];
  const write = (text: string) => void lines.push(text);
  const writers = { stdout: write, stderr: write, progress: write };
  using server = runLog(writers, "server", () => now);
  server.log.progress?.("checking 1/1 a");
  now = 4000;
  server.log.working?.("a: drew 1/9 chapters");
  now = 5000;
  server.log.working?.("a: drew 2/9 chapters");
  now = 6000;
  server.log.working?.("a: drew 3/9 chapters");
  expect(lines).toEqual(["checking 1/1 a\n", "a: drew 2/9 chapters\n"]);
  using terminal = runLog(writers, "terminal", () => now);
  expect(terminal.log.working).toBeNull();
});
