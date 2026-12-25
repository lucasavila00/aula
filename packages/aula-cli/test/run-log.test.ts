// The output of one run: results and progress print at once, and the notices print last.
import { expect, test } from "vitest";

import { runLog } from "../src/run-log.ts";

/** A run log that keeps what it writes, in order. */
function kept() {
  const written: string[] = [];
  const output = runLog(
    (text) => written.push(`out ${text}`),
    (text) => written.push(`err ${text}`),
    "none",
  );
  return { written, output };
}

test("a notice prints on stderr after each other line of the run, also after an error", () => {
  const { written, output } = kept();
  expect(() => {
    using run = output;
    run.notice("aula is out of date");
    run.log.out("a result");
    run.log.write("a text");
    run.log.err("progress");
    throw new Error("the command failed");
  }).toThrow("the command failed");
  expect(written).toEqual(["out a result\n", "out a text", "err progress\n", "err aula is out of date\n"]);
});

test("a terminal replaces one progress line and clears it before a result; a server gets each one as a line", () => {
  const written: string[] = [];
  const output = runLog(
    (text) => written.push(`out ${text}`),
    (text) => written.push(`err ${text}`),
    "terminal",
  );
  using run = output;
  run.log.progress?.("checking 1/2 a");
  run.log.progress?.("checking 2/2 b");
  run.log.out("done");
  expect(written).toEqual([
    "err \r\x1b[2Kchecking 1/2 a",
    "err \r\x1b[2Kchecking 2/2 b",
    "err \r\x1b[2K",
    "out done\n",
  ]);
  const piped = runLog(
    () => undefined,
    () => undefined,
    "none",
  );
  expect(piped.log.progress).toBeNull();
  const lines: string[] = [];
  using server = runLog(
    (text) => lines.push(`out ${text}`),
    (text) => lines.push(`err ${text}`),
    "server",
  );
  server.log.progress?.("checking 1/2 a");
  server.log.progress?.(null);
  server.log.out("done");
  expect(lines).toEqual(["out checking 1/2 a\n", "out done\n"]);
});
