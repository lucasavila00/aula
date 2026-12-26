// The files that the tests read come through the product's download (#1530), as a user's install
// gets them: aula-voice's weight files and the stems. `voiceBag` is the bag of a
// test that narrates, with the `assets.hosted` of the CLI: a missing file is downloaded from its
// host into the asset cache (`AULA_CACHE`, or `~/.cache/aula/assets`) and checked by its SHA-256.
// A failed download fails the test with the file and its URL. CI keeps the asset cache in the
// Actions cache.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";

import { Capabilities } from "@beff/diy";
import {
  memoryStorage,
  type AssetsCapability,
  type RunStorage,
  type RunStorageCapability,
  type TexCapability,
  texClientOf,
} from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { texClient } from "aula-engine/mathjax";
import { diskFiles } from "aula-engine/test";
import { assetCache, type FsCapability, hostedBytes } from "aula-voice/program";

/** aula's asset cache: the CLI and the tests keep the pinned files here. */
const ASSETS = assetCache(process.env, os.homedir());

/** What a test that narrates uses. */
export type VoiceBag = Capabilities<
  AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability | TexCapability
>;

/** The run storage of the narrating tests in one worker: the loaded models
 * stay for each file the worker runs, as in a long-lived process. Tests that need a new narrator
 * give `memoryStorage()` of their own. */
export const sharedStorage = memoryStorage();

/** The bag of a test that narrates, with the values of the run in `runStorage`: aula's packages,
 * the hosted files in `ASSETS` as the CLI gets them (a line for each download: a run with a warm
 * cache prints none), the files and the network. */
export function voiceBag(runStorage: RunStorage): VoiceBag {
  const bag: VoiceBag = Capabilities.create<
    AssetsCapability | FsCapability | HttpCapability | LogCapability | RunStorageCapability | TexCapability
  >({
    runStorage,
    assets: {
      ...diskFiles,
      hosted: (file) => hostedBytes(bag, ASSETS, null, file),
    },
    tex: (capabilities) => texClientOf(capabilities, texClient()),
    fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
    http: (url, init) => fetch(url, init?.headers == null ? {} : { headers: init.headers }),
    log: {
      out: (line) => {
        console.log(line);
      },
      write: (text) => {
        console.log(text);
      },
      err: (line) => {
        console.error(`${line} into ${ASSETS}`);
      },
    },
  });
  return bag;
}

/** The place of the first tensor of a weight file whose header has `length` bytes. */
const tensorsAt = (length: number): number => Math.ceil((8 + length) / 16) * 16;

/** The weight file `file` ("AVW2", crates/aula-voice-tts/src/weights.rs) with no equalizer in its settings: its
 * speech has the samples of the model. */
export function withoutEqualizer(file: Uint8Array): Uint8Array {
  const length = new DataView(file.buffer, file.byteOffset).getUint32(4, true);
  const settings: unknown = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + length)));
  const header = new TextEncoder().encode(
    JSON.stringify(settings, (key, value: unknown) => (key === "eq" ? undefined : value)),
  );
  const tensors = file.subarray(tensorsAt(length));
  const out = new Uint8Array(tensorsAt(header.length) + tensors.length);
  out.set(file.subarray(0, 4));
  new DataView(out.buffer).setUint32(4, header.length, true);
  out.set(header, 8);
  out.set(tensors, tensorsAt(header.length));
  return out;
}
