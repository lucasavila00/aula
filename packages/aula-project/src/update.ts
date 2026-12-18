// The out-of-date notice of the aula command. The latest version of `@beff/aula-cli` is
// kept in a cache file of the install (`node_modules/.cache/aula/update.json`). A run gives one
// line while the running CLI is older than the kept version (`outOfDate`). When the file is
// missing or a day old, the run also asks the npm registry (`refreshLatest`) and writes the
// answer: the next run reads it.

import type { Capabilities } from "@beff/diy";
import { inStep, parseJson } from "aula-engine";
import { type FsCapability, writeAtomic } from "aula-voice/node";

import { Parsers, type UpdateCheck } from "./parsers.ts";
import { INSTALL_COMMAND } from "./install.ts";
import { newer } from "./version-order.ts";

/** The npm registry's answer for the latest version of the CLI. */
export const LATEST_URL = "https://registry.npmjs.org/@beff/aula-cli/latest";

/** The age of the cache file at which a run asks the registry again: 24 hours. */
export const CHECK_EVERY = 24 * 60 * 60 * 1000;

/** The part of `fetch` that the request uses: `signal` ends it. */
export type FetchLatest = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/** The cache file `file`, or nothing when it is missing or has the shape of another aula. The
 * file is written whole (`writeAtomic`), so a text that is not JSON is an error with its path. */
async function kept(capabilities: Capabilities<FsCapability>, file: string): Promise<UpdateCheck | undefined | null> {
  if (!capabilities.fs.existsSync(file)) return undefined;
  const text = await capabilities.fs.readFile(file, "utf8");
  const parsed = Parsers.UpdateCheck.safeParse(
    await inStep(`read ${file}`, () => {
      const json = parseJson(text);
      if (json._tag === "Left") throw json.left;
      return json.right;
    }),
  );
  return parsed.success ? parsed.data : undefined;
}

/** The line that says that aula is out of date: when the cache file `file` has a latest version
 * higher than `installed`, the version of the running CLI. Else nothing. */
export async function outOfDate(
  capabilities: Capabilities<FsCapability>,
  file: string,
  installed: string,
): Promise<string | undefined | null> {
  const latest = (await kept(capabilities, file))?.latest;
  if (latest == null || !newer(latest, installed)) return undefined;
  return `aula ${installed} is out of date: ${latest} is the latest. Run ${INSTALL_COMMAND} and read the changelogs.`;
}

/** The latest version of the CLI on npm, or nothing: the registry is another server, so a request
 * that fails or is ended by `signal`, a status that is not 200 and an answer of another shape
 * are all no answer. */
async function latestOnNpm(fetch: FetchLatest, signal: AbortSignal): Promise<string | undefined | null> {
  try {
    const response = await fetch(LATEST_URL, { signal });
    if (response.status !== 200) return undefined;
    const parsed = Parsers.RegistryLatest.safeParse(await response.json());
    return parsed.success ? parsed.data.version : undefined;
  } catch {
    return undefined;
  }
}

/** Asks the npm registry for the latest version of the CLI and writes it to the cache file `file`
 * with the time `now` (milliseconds since 1970), when the file is missing or `CHECK_EVERY` old.
 * The caller runs it next to its command and ends it with `signal` when the command ends. */
export async function refreshLatest(
  capabilities: Capabilities<FsCapability>,
  fetch: FetchLatest,
  now: number,
  file: string,
  signal: AbortSignal,
): Promise<void> {
  const last = await kept(capabilities, file);
  if (last != null && now - last.checked < CHECK_EVERY) return;
  const latest = await latestOnNpm(fetch, signal);
  if (latest == null) return;
  const check: UpdateCheck = { checked: now, latest };
  await writeAtomic(capabilities, file, new TextEncoder().encode(`${JSON.stringify(check)}\n`));
}
