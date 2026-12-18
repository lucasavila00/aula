// The lines of a download (`hostedFiles` of aula-voice/node): one `Downloading …` line, and no retry (#1530). A
// failed download is the error that names the file and its URL. The fake fetch answers at once:
// no network.
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { runEngine } from "aula-engine";
import { MUSIC_HOST, type StemFile } from "aula-music";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { hostedFiles } from "aula-voice/node";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

const BYTES = new TextEncoder().encode("the bytes of a stem");
const STEM: StemFile = {
  host: MUSIC_HOST,
  name: "pulse-0.wav",
  bytes: BYTES.length,
  sha256: createHash("sha256").update(BYTES).digest("hex"),
};

const URL_OF_FILE = `https://aula.lucasavila.com/aula-ost/stems/${STEM.sha256}/pulse-0.wav`;

test("an HTTP 404 logs the start line, asks once, and fails with the file and its URL", async () => {
  await using run = await videoRun(await nodeEngine());
  const [file] = runEngine().site.hostedFiles([STEM]);
  if (file == null) throw new Error("no hosted file");
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-log-"));
  const errLines: string[] = [];
  let calls = 0;
  const capabilities = Capabilities.create<FsCapability | HttpCapability | LogCapability>({
    fs: testFs,
    http: () => {
      calls++;
      return Promise.resolve(new Response("not here", { status: 404 }));
    },
    log: collectingLog([], errLines),
  });
  await expect(hostedFiles(capabilities, cacheFolder.path, [file])).rejects.toThrow(
    `cannot download pulse-0.wav from ${URL_OF_FILE}: HTTP 404`,
  );
  expect(calls).toBe(1);
  expect(errLines).toEqual(["Downloading pulse-0.wav"]);
});

test("a download that succeeds logs only the start line", async () => {
  await using run = await videoRun(await nodeEngine());
  const [file] = runEngine().site.hostedFiles([STEM]);
  if (file == null) throw new Error("no hosted file");
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-log-"));
  const errLines: string[] = [];
  const capabilities = Capabilities.create<FsCapability | HttpCapability | LogCapability>({
    fs: testFs,
    http: () => Promise.resolve(new Response(BYTES)),
    log: collectingLog([], errLines),
  });
  expect(await hostedFiles(capabilities, cacheFolder.path, [file])).toEqual([BYTES]);
  expect(errLines).toEqual(["Downloading pulse-0.wav"]);
});
