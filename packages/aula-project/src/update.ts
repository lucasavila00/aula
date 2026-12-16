// The out-of-date notice of the aula command (#1651). The latest version of `@beff/aula-cli` is
// kept in a cache file of the install (`node_modules/.cache/aula/update.json`). A run reads the
// file and gives one line when the running CLI is older (`updateNotice`). When the file is missing
// or a day old, the run also asks the npm registry, with no wait (`refreshLatest`): a good answer
// writes the file, and the next run prints. Nothing here throws: a failure gives no line and
// writes nothing.

import path from "node:path";

import type { Capabilities, Capability } from "@beff/diy";
import type { FsCapability } from "aula-voice/node";

import { Parsers, type UpdateCheck } from "./parsers.ts";
import { attempt } from "./pool.ts";

/** The wall clock, in milliseconds since 1970 (`Date.now`). */
export type DateCapability = Capability<"date", () => number>;

/** The part of `fetch` that the request of the latest version uses. */
export type FetchCapability = Capability<"fetch", (url: string, init: { signal: AbortSignal }) => Promise<Response>>;

/** The npm registry's answer for the latest version of the CLI. */
export const LATEST_URL = "https://registry.npmjs.org/@beff/aula-cli/latest";

/** The age of the cache file at which a run asks the registry again: 24 hours. */
export const CHECK_EVERY = 24 * 60 * 60 * 1000;

/** The three numbers of `version` (`0.33.0`), or nothing for a version of another form. */
function numbers(version: string): readonly [number, number, number] | undefined | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (match == null) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** `a` is higher than `b`: both are three numbers, compared as numbers. A version of another
 * form is never higher. */
export function newer(a: string, b: string): boolean {
  const x = numbers(a);
  const y = numbers(b);
  if (x == null || y == null) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** The cache file `cache`, or nothing when it is missing or does not parse. */
async function readCache(
  capabilities: Capabilities<FsCapability>,
  cache: string,
): Promise<UpdateCheck | undefined | null> {
  if (!capabilities.fs.existsSync(cache)) return undefined;
  const read = await attempt(capabilities.fs.readFile(cache, "utf8").then((text) => JSON.parse(text) as unknown));
  if (read._tag === "Left") return undefined;
  const parsed = Parsers.UpdateCheck.safeParse(read.right);
  return parsed.success ? parsed.data : undefined;
}

/** The line that says that aula is out of date: when the cache file `cache` has a latest version
 * higher than `installed`, the version of the running CLI. Else nothing. */
export async function updateNotice(
  capabilities: Capabilities<FsCapability>,
  cache: string,
  installed: string,
): Promise<string | undefined | null> {
  const kept = await readCache(capabilities, cache);
  if (kept == null || !newer(kept.latest, installed)) return undefined;
  return `aula ${installed} is out of date: ${kept.latest} is the latest. Update the three aula packages and read their changelogs.`;
}

/** The request of `refreshLatest`: `done` settles when it ends (it never rejects), and the
 * dispose ends it. An answer that is not there yet is dropped and writes nothing. */
export interface LatestRequest extends Disposable {
  readonly done: Promise<void>;
}

/** Asks the npm registry for the latest version of the CLI when the cache file `cache` is
 * missing, does not parse, or is `CHECK_EVERY` old. A good answer writes the file. It starts at
 * once and does not wait: the caller holds the value for the time of its command (`using`). */
export function refreshLatest(
  capabilities: Capabilities<DateCapability | FetchCapability | FsCapability>,
  cache: string,
): LatestRequest {
  const stop = new AbortController();
  const ask = async (): Promise<void> => {
    const kept = await readCache(capabilities, cache);
    if (kept != null && capabilities.date() - kept.checked < CHECK_EVERY) return;
    const response = await capabilities.fetch(LATEST_URL, { signal: stop.signal });
    if (response.status !== 200) return;
    const parsed = Parsers.RegistryLatest.safeParse(await response.json());
    if (!parsed.success || stop.signal.aborted) return;
    const written: UpdateCheck = { checked: capabilities.date(), latest: parsed.data.version };
    await capabilities.fs.mkdir(path.dirname(cache), { recursive: true });
    await capabilities.fs.writeFile(cache, `${JSON.stringify(written)}\n`);
  };
  // A failed request writes nothing: its error is the end of the request.
  const done = attempt(ask()).then(() => undefined);
  return { done, [Symbol.dispose]: () => stop.abort() };
}
