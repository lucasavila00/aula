// The download of the release files for the tests (assets.ts): kept files, retries, the size and
// SHA-256 checks, and the error that names the file. A plain fake `get` serves the bytes: no
// network.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";
import { expect, test } from "vitest";

import {
  type Asset,
  fetchAssets,
  FIRST_WAIT,
  type FsCapability,
  type GetCapability,
  type LogCapability,
  ASSETS,
  AULA_VOICE_ONNX_ES,
  noDownload,
  type SleepCapability,
  PHONON_LONG_NAME_VOICE,
  PHONON_SECOND_VOICE,
  PHONON_TEST_VOICE,
  testAssets,
  TRIES,
} from "./assets.ts";
import {
  AULA_VOICE_FILES,
  AULA_VOICE_FILES_ES,
  AULA_VOICE_FILES_PT,
  AULA_VOICE_RELEASE,
  AULA_VOICE_RELEASE_PT,
  AULA_VOICE_WEIGHTS,
  AULA_VOICE_WEIGHTS_ES,
  AULA_VOICE_WEIGHTS_PT,
  MUSIC_LIBRARY,
  VOICES,
} from "../aula-narration/src/index.ts";

const BYTES = new TextEncoder().encode("the bytes of one release file");
const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** The asset of `BYTES` in `folder`. */
const assetIn = (folder: string): Asset => ({
  url: "https://example.invalid/v1/stem.wav",
  file: path.join(folder, "v1/stem.wav"),
  bytes: BYTES.byteLength,
  sha256: sha256(BYTES),
});

/** Capabilities whose `get` gives `answers` in order (the last one again after the end), and
 * that record the URLs, the waits and the log. */
function fake(answers: Either<string, Uint8Array>[]) {
  const urls: string[] = [];
  const waits: number[] = [];
  const log: string[] = [];
  const capabilities = Capabilities.create<GetCapability | SleepCapability | LogCapability | FsCapability>({
    get: (url) => {
      urls.push(url);
      const answer = answers[Math.min(urls.length, answers.length) - 1];
      if (answer == null) throw new Error("no answer");
      return Promise.resolve(answer);
    },
    sleep: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
    log: (line) => log.push(line),
    fs: { ...fs, existsSync },
  });
  return { capabilities, urls, waits, log };
}

const right = (bytes: Uint8Array): Either<string, Uint8Array> => ({ _tag: "Right", right: bytes });
const left = (why: string): Either<string, Uint8Array> => ({ _tag: "Left", left: why });

test("a missing file is downloaded, checked and kept", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-assets-"));
  const asset = assetIn(folder.path);
  const { capabilities, urls, waits } = fake([right(BYTES)]);
  expect(await fetchAssets(capabilities, [asset])).toBe(1);
  expect(urls).toEqual([asset.url]);
  expect(waits).toEqual([]);
  expect(new Uint8Array(await fs.readFile(asset.file))).toEqual(BYTES);
  expect(existsSync(`${asset.file}.part`)).toBe(false);
});

test("a kept file with the pinned SHA-256 is not downloaded again", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-assets-"));
  const asset = assetIn(folder.path);
  await fs.mkdir(path.dirname(asset.file), { recursive: true });
  await fs.writeFile(asset.file, BYTES);
  const { capabilities, urls } = fake([left("no network")]);
  expect(await fetchAssets(capabilities, [asset])).toBe(0);
  expect(urls).toEqual([]);
});

test("a kept file with another SHA-256 is downloaded again", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-assets-"));
  const asset = assetIn(folder.path);
  await fs.mkdir(path.dirname(asset.file), { recursive: true });
  await fs.writeFile(
    asset.file,
    BYTES.map((b) => b ^ 1),
  );
  const { capabilities, urls } = fake([right(BYTES)]);
  expect(await fetchAssets(capabilities, [asset])).toBe(1);
  expect(urls).toEqual([asset.url]);
  expect(new Uint8Array(await fs.readFile(asset.file))).toEqual(BYTES);
});

test("a failed or short download is tried again after a longer wait each time", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-assets-"));
  const asset = assetIn(folder.path);
  const { capabilities, urls, waits } = fake([left("HTTP 503"), right(BYTES.subarray(1)), right(BYTES)]);
  expect(await fetchAssets(capabilities, [asset])).toBe(1);
  expect(urls).toEqual([asset.url, asset.url, asset.url]);
  expect(waits).toEqual([FIRST_WAIT, 2 * FIRST_WAIT]);
  expect(new Uint8Array(await fs.readFile(asset.file))).toEqual(BYTES);
});

test("a file with the wrong SHA-256 is rejected: the error names the file, and nothing is kept", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-assets-"));
  const asset = assetIn(folder.path);
  const wrong = BYTES.map((b) => b ^ 1);
  const { capabilities, urls, waits } = fake([right(wrong)]);
  await expect(fetchAssets(capabilities, [asset])).rejects.toThrow(
    `Cannot download stem.wav from ${asset.url} after ${String(TRIES)} tries (try 1: SHA-256 ${sha256(wrong)}, not ${asset.sha256};`,
  );
  expect(urls).toHaveLength(TRIES);
  expect(waits).toEqual([FIRST_WAIT, 2 * FIRST_WAIT, 4 * FIRST_WAIT]);
  expect(existsSync(asset.file)).toBe(false);
});

test("a download that always fails names the file and each failure", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-assets-"));
  const asset = assetIn(folder.path);
  const { capabilities } = fake([left("HTTP 502"), left("fetch failed")]);
  await expect(fetchAssets(capabilities, [asset])).rejects.toThrow(
    "Cannot download stem.wav from https://example.invalid/v1/stem.wav after 4 tries (try 1: HTTP 502; try 2: fetch failed; try 3: fetch failed; try 4: fetch failed)",
  );
});

test("the files are the pinned files, at <cache>/<sha256>/<file>, from the release or their host", () => {
  const assets = testAssets("/cache");
  const { model, config } = AULA_VOICE_FILES;
  expect(assets.slice(0, 4).map(({ file }) => file)).toEqual([
    `/cache/${model.sha256}/model.safetensors`,
    `/cache/${config.sha256}/config.json`,
    expect.stringMatching(/^\/cache\/[0-9a-f]{64}\/model\.onnx$/),
    `/cache/${AULA_VOICE_WEIGHTS.sha256}/aula-voice.avw`,
  ]);
  expect(assets[0]).toMatchObject({
    url: `https://github.com/lucasavila00/aula-voice/releases/download/${AULA_VOICE_RELEASE}/model.safetensors`,
    sha256: model.sha256,
    bytes: model.bytes,
  });
  // The weight files, from their releases, not from the Pages host (`voiceWeightsUrl` in assets.ts).
  expect(assets[3]?.url).toBe(
    `https://github.com/lucasavila00/aula-voice/releases/download/models-avw-${AULA_VOICE_WEIGHTS.sha256.slice(0, 8)}/aula-voice.avw`,
  );
  // The pt-BR release (#1429), beside the English one.
  expect(assets.slice(4, 8).map(({ file }) => file)).toEqual([
    `/cache/${AULA_VOICE_FILES_PT.model.sha256}/model.safetensors`,
    `/cache/${AULA_VOICE_FILES_PT.config.sha256}/config.json`,
    expect.stringMatching(/^\/cache\/[0-9a-f]{64}\/model\.onnx$/),
    `/cache/${AULA_VOICE_WEIGHTS_PT.sha256}/aula-voice.avw`,
  ]);
  expect(assets[4]).toMatchObject({
    url: `https://github.com/lucasavila00/aula-voice/releases/download/${AULA_VOICE_RELEASE_PT}/model.safetensors`,
    sha256: AULA_VOICE_FILES_PT.model.sha256,
  });
  expect(assets[7]?.url).toBe(
    `https://github.com/lucasavila00/aula-voice/releases/download/models-avw-${AULA_VOICE_WEIGHTS_PT.sha256.slice(0, 8)}/aula-voice.avw`,
  );
  // The es-419 release (#1418), beside the others.
  expect(assets.slice(8, 12).map(({ file }) => file)).toEqual([
    `/cache/${AULA_VOICE_FILES_ES.model.sha256}/model.safetensors`,
    `/cache/${AULA_VOICE_FILES_ES.config.sha256}/config.json`,
    `/cache/${AULA_VOICE_ONNX_ES.sha256}/model.onnx`,
    `/cache/${AULA_VOICE_WEIGHTS_ES.sha256}/aula-voice.avw`,
  ]);
  expect(assets[11]?.url).toBe(
    `https://github.com/lucasavila00/aula-voice/releases/download/models-avw-${AULA_VOICE_WEIGHTS_ES.sha256.slice(0, 8)}/aula-voice.avw`,
  );
  // The Phonon voices of the tests (#934): the model and the voice file of each, from their host.
  const phonon = [
    ...VOICES[PHONON_TEST_VOICE].files,
    ...VOICES[PHONON_SECOND_VOICE].files.slice(3),
    ...VOICES[PHONON_LONG_NAME_VOICE].files.slice(3),
  ];
  expect(assets.slice(12, 12 + phonon.length).map(({ url, file }) => [url, file])).toEqual(
    phonon.map((pinned) => [
      `https://lucasavila00.github.io/aula-models/phonon/${pinned.sha256}/${pinned.path.split("/").at(-1) ?? ""}`,
      `/cache/${pinned.sha256}/${pinned.path.split("/").at(-1) ?? ""}`,
    ]),
  );
  const stems = MUSIC_LIBRARY.instruments.flatMap((instrument) => instrument.takes);
  expect(assets.slice(12 + phonon.length).map(({ url }) => url)).toEqual(
    stems.map((stem) => `https://lucasavila00.github.io/aula-ost/stems/${stem.sha256}/${stem.path}`),
  );
});

test("the tests' fetch never downloads: it names the missing file and the command", async () => {
  await expect(noDownload("https://example.invalid/v1/model.safetensors")).rejects.toThrow(
    `model.safetensors is not in ${ASSETS} with its pinned SHA-256. The tests do not download: run \`node packages/dev-scripts/fetch-assets.ts\``,
  );
});
