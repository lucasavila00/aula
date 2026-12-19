// The lines of a download (`hostedFiles` of aula-voice/node): one `Downloading …` line, and no retry (#1530). A
// failed download is the error that names the file and its URL. The fake fetch answers at once:
// no network.
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { type AssetsCapability, getEngine, type RunStorageCapability } from "aula-engine";
import type { StemFile } from "aula-music";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { hostedFiles } from "aula-voice/node";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of the tests. */
const tested = await nodeEngine();

const BYTES = new TextEncoder().encode("the bytes of a stem");
const NAME = "pulse-0.wav";

/** The host of the stems in the catalog, and the pinned stem `NAME`. */
function stemOfRun(): { stem: StemFile; url: string } {
  const host = getEngine(tested).site.catalog().tracks[0]?.instruments[0]?.takes[0]?.host;
  if (host == null) throw new Error("the catalog has no stems");
  const stem: StemFile = {
    host,
    name: NAME,
    bytes: BYTES.length,
    sha256: createHash("sha256").update(BYTES).digest("hex"),
  };
  return { stem, url: `${host}${stem.sha256}/${NAME}` };
}

test("an HTTP 404 logs the start line, asks once, and fails with the file and its URL", async () => {
  await using run = await videoRun(await nodeEngine());
  const { stem, url } = stemOfRun();
  const [file] = getEngine(tested).site.hostedFiles([stem], undefined);
  if (file == null) throw new Error("no hosted file");
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-log-"));
  const errLines: string[] = [];
  let calls = 0;
  const capabilities = Capabilities.create<
    AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability
  >({
    ...tested,
    fs: testFs,
    http: () => {
      calls++;
      return Promise.resolve(new Response("not here", { status: 404 }));
    },
    log: collectingLog([], errLines),
  });
  await expect(hostedFiles(capabilities, cacheFolder.path, [file])).rejects.toThrow(
    `cannot download pulse-0.wav from ${url}: HTTP 404`,
  );
  expect(calls).toBe(1);
  expect(errLines).toEqual(["Downloading pulse-0.wav"]);
});

test("a download that succeeds logs only the start line", async () => {
  await using run = await videoRun(await nodeEngine());
  const { stem } = stemOfRun();
  const [file] = getEngine(tested).site.hostedFiles([stem], undefined);
  if (file == null) throw new Error("no hosted file");
  await using cacheFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-download-log-"));
  const errLines: string[] = [];
  const capabilities = Capabilities.create<
    AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability
  >({
    ...tested,
    fs: testFs,
    http: () => Promise.resolve(new Response(BYTES)),
    log: collectingLog([], errLines),
  });
  expect(await hostedFiles(capabilities, cacheFolder.path, [file])).toEqual([BYTES]);
  expect(errLines).toEqual(["Downloading pulse-0.wav"]);
});
