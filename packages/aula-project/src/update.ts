// The out-of-date notice of the aula command (#1651, #1755). The latest version of
// `@beff/aula-cli` is kept in a cache file of the install (`node_modules/.cache/aula/update.json`).
// The engine reads that file (`update-notice` and `update-due`) and writes it (`keep-latest`); the
// request to the npm registry stays here, because the network is a capability of the entry.

import type { Capabilities } from "@beff/diy";
import { type AssetsCapability, getEngineMemoized, type RunStorageCapability } from "aula-engine";

import { Parsers } from "./parsers.ts";

/** The npm registry's answer for the latest version of the CLI. */
export const LATEST_URL = "https://registry.npmjs.org/@beff/aula-cli/latest";

/** The request of the entry: it rejects when `ended` resolves before the answer. */
export type FetchLatest = (url: string, ended: Promise<void>) => Promise<Response>;

/** The latest version of the CLI on npm, or nothing: the registry is another server, so a request
 * that fails or is ended by `ended`, a status that is not 200 and an answer of another shape
 * are all no answer. */
async function latestOnNpm(fetch: FetchLatest, ended: Promise<void>): Promise<string | undefined | null> {
  try {
    const response = await fetch(LATEST_URL, ended);
    if (response.status !== 200) return undefined;
    const parsed = Parsers.RegistryLatest.safeParse(await response.json());
    return parsed.success ? parsed.data.version : undefined;
  } catch {
    return undefined;
  }
}

/** Asks the npm registry for the latest version of the CLI and writes it to the cache file `file`
 * with the time `now` (milliseconds since 1970), when the engine says the file is due
 * (`update-due`). The caller runs it next to its command and ends it with `ended` when the command
 * ends. */
export async function refreshLatest(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  fetch: FetchLatest,
  now: number,
  file: string,
  ended: Promise<void>,
): Promise<void> {
  const { engine } = await getEngineMemoized(capabilities);
  if (!engine.updateDue(file, now)) return;
  const latest = await latestOnNpm(fetch, ended);
  if (latest == null) return;
  engine.keepLatest(file, now, latest);
}
