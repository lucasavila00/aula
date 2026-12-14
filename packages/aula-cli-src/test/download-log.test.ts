// The lines of a download's tries (aula-voice.ts, #1428): each failed try is logged at once with
// its reason and what follows, and a download that succeeds after a failure says on which try.
// A first try that succeeds adds no line to the `Downloading …` line. The fake fetch answers at
// once and no try waits here (an HTTP 404 gives up, a first try succeeds): no network, no wait.
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import type { StemFile } from "@beff/aula-narration";
import { expect, test } from "vitest";

import type { LogCapability } from "../src/capabilities.ts";
import type { FsCapability } from "@beff/aula-video/node";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { downloadTriedLine, musicStemBytes } from "../src/aula-voice.ts";

const BYTES = new TextEncoder().encode("the bytes of a stem");
const FILE: StemFile = {
  path: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};
const URL_OF_FILE = `https://lucasavila00.github.io/aula-ost/stems/${FILE.sha256}/pulse-0.wav`;

test("the line of a try: a failure that retries, a failure that gives up, a recovered download", () => {
  expect(
    downloadTriedLine(
      { kind: "failed", file: "aula-voice.avw", attempt: 1, tries: 4, reason: "ECONNRESET", retrying: true },
      "aula-voice",
    ),
  ).toBe("aula-voice.avw of aula-voice: try 1 of 4 failed (ECONNRESET); trying again");
  expect(
    downloadTriedLine(
      { kind: "failed", file: "aula-voice.avw", attempt: 2, tries: 4, reason: "HTTP 500", retrying: true },
      "aula-voice",
    ),
  ).toBe("aula-voice.avw of aula-voice: try 2 of 4 failed (HTTP 500); trying again");
  expect(
    downloadTriedLine(
      { kind: "failed", file: "aula-voice.avw", attempt: 4, tries: 4, reason: "ECONNRESET", retrying: false },
      "aula-voice",
    ),
  ).toBe("aula-voice.avw of aula-voice: try 4 of 4 failed (ECONNRESET); giving up");
  expect(downloadTriedLine({ kind: "downloaded", file: "aula-voice.avw", attempt: 3, tries: 4 }, "aula-voice")).toBe(
    "Downloaded aula-voice.avw of aula-voice on try 3 of 4",
  );
});

test("an HTTP 404 logs the start and one giving-up line, then fails with the download Left", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-log-"));
  const errLines: string[] = [];
  const capabilities = Capabilities.create<FsCapability | LogCapability>({
    fs: testFs,
    log: collectingLog([], errLines),
  });
  let calls = 0;
  const fetch = (): Promise<Response> => {
    calls++;
    return Promise.resolve(new Response("not here", { status: 404 }));
  };
  await expect(musicStemBytes(capabilities, fetch, cacheFolder.path)([FILE])).rejects.toThrow(
    `cannot download ${URL_OF_FILE}: HTTP 404`,
  );
  expect(calls).toBe(1);
  expect(errLines).toEqual([
    "Downloading pulse-0.wav of aula-ost",
    "pulse-0.wav of aula-ost: try 1 of 4 failed (HTTP 404); giving up",
  ]);
});

test("a first try that succeeds logs only the start line", async () => {
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-log-"));
  const errLines: string[] = [];
  const capabilities = Capabilities.create<FsCapability | LogCapability>({
    fs: testFs,
    log: collectingLog([], errLines),
  });
  const fetch = (): Promise<Response> => Promise.resolve(new Response(BYTES));
  expect(await musicStemBytes(capabilities, fetch, cacheFolder.path)([FILE])).toEqual([BYTES]);
  expect(errLines).toEqual(["Downloading pulse-0.wav of aula-ost"]);
});
