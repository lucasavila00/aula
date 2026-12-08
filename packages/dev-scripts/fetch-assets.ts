// `node packages/dev-scripts/fetch-assets.ts`: puts the release files that the tests read in the
// models folder (assets.ts). `pnpm test` runs it first, and the CI workflow runs it before
// `pnpm test`. A file that is there with its pinned SHA-256 is not downloaded again, so a second
// run downloads nothing.
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";

import { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";

import {
  fetchAssets,
  type FsCapability,
  type GetCapability,
  type LogCapability,
  MODELS,
  type SleepCapability,
  testAssets,
} from "./assets.ts";

/** One download is stopped after this time, in milliseconds, and tried again. */
const TIMEOUT = 300_000;

/** `fetch` as an Either: fetch reports a network error only by a throw. */
async function get(url: string): Promise<Either<string, Uint8Array>> {
  try {
    const response = await fetch(url, { headers: { "User-Agent": "aula" }, signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) return { _tag: "Left", left: `HTTP ${String(response.status)}` };
    return { _tag: "Right", right: new Uint8Array(await response.arrayBuffer()) };
  } catch (error) {
    return { _tag: "Left", left: error instanceof Error ? error.message : String(error) };
  }
}

const capabilities = Capabilities.create<GetCapability | SleepCapability | LogCapability | FsCapability>({
  get,
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  log: (line: string) => console.log(line),
  fs: { ...fs, existsSync },
});
const assets = testAssets(MODELS);
const downloaded = await fetchAssets(capabilities, assets);
console.log(`Release files for the tests: ${String(assets.length)} in ${MODELS}, ${String(downloaded)} downloaded`);
