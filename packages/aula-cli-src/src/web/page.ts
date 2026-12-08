// The page of `aula web`: the built web app (packages/aula-web-node, which Vite builds into
// web/app/). In the npm package, a file of web/app/ can be in another place of the package
// (`packageFile`).

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "../capabilities.ts";
import { packageFile, sharedFiles } from "../package.ts";
import { exists } from "../project.ts";
import { fault } from "@beff/aula-core/errors";

const KINDS = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".bin", "application/octet-stream"],
  [".svg", "image/svg+xml"],
  [".wasm", "application/wasm"],
  [".json", "application/json"],
]);

/** A plain file name: no folders, no `..`. */
const plain = (name: string): boolean => name !== "" && !/[/\\]/.test(name) && !name.startsWith(".");

/** The page's own files: `/` (index.html), `/assets/<file>` and `/assets/<folder>/<file>` (the
 * build's entry chunks, packages/aula-app/vite.ts), with their content types; null for any other
 * path. */
export async function asset(
  capabilities: Capabilities<FsCapability>,
  path: string,
): Promise<{ body: Uint8Array; kind: string } | null> {
  const read = async (file: string): Promise<Uint8Array | null> => {
    const url = packageFile(await sharedFiles(capabilities), `web/app/${file}`);
    return exists(capabilities, url) ? capabilities.fs.readFile(url) : null;
  };
  if (path === "/") {
    const body = await read("index.html");
    if (!body) fault("the web player is not built", "run `pnpm --filter aula-web-node build`");
    return { body, kind: "text/html; charset=utf-8" };
  }
  if (!path.startsWith("/assets/")) return null;
  const name = path.slice("/assets/".length);
  const parts = name.split("/");
  const kind = KINDS.get(name.slice(name.lastIndexOf(".")));
  if (parts.length > 2 || !parts.every(plain) || kind === undefined) return null;
  const body = await read(`assets/${name}`);
  return body ? { body, kind } : null;
}
