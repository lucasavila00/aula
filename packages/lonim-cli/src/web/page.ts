// The page of `lonim web`: the built web app (packages/lonim-web-node, which Vite builds into
// web/app/).

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "../capabilities.ts";
import { LonimError } from "../lonim-error.ts";

const APP = new URL("../../web/app/", import.meta.url);

const KINDS = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".svg", "image/svg+xml"],
  [".wasm", "application/wasm"],
  [".json", "application/json"],
]);

/** A plain file name: no folders, no `..`. */
export const plain = (name: string): boolean => name !== "" && !/[/\\]/.test(name) && !name.startsWith(".");

/** The page's own files: `/` (index.html) and `/assets/<file>`, with their content types; null
 * for any other path. */
export async function asset(
  capabilities: Capabilities<FsCapability>,
  path: string,
): Promise<{ body: Uint8Array; kind: string } | null> {
  const read = (file: string): Promise<Uint8Array | null> =>
    // oxlint-disable-next-line lonim/no-catch -- a file that the app does not have is null
    capabilities.fs.readFile(new URL(file, APP)).catch(() => null);
  if (path === "/") {
    const body = await read("index.html");
    if (!body) throw new LonimError("the web player is not built", "run `pnpm --filter lonim-web-node build`");
    return { body, kind: "text/html; charset=utf-8" };
  }
  if (!path.startsWith("/assets/")) return null;
  const name = path.slice("/assets/".length);
  const kind = KINDS.get(name.slice(name.lastIndexOf(".")));
  if (!plain(name) || kind === undefined) return null;
  const body = await read(`assets/${name}`);
  return body ? { body, kind } : null;
}
