// The page of `lonim web`: the built web player (packages/lonim-app, which Vite builds into
// web/app/), and the videos it lists.

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "../capabilities.ts";
import { sceneFile, type Recipe } from "../recipe.ts";

const APP = new URL("../../web/app/", import.meta.url);

const KINDS = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".svg", "image/svg+xml"],
]);

/** A plain file name: no folders, no `..`. */
export const plain = (name: string): boolean => name !== "" && !/[/\\]/.test(name) && !name.startsWith(".");

/** The page's own files: `/` (index.html) and `/assets/<file>`, with their content types; null
 * for any other path. */
export async function asset(
  capabilities: Capabilities<FsCapability>,
  path: string,
): Promise<{ body: Uint8Array; kind: string } | null> {
  if (path === "/") {
    const body = await capabilities.fs.readFile(new URL("index.html", APP)).catch((error: unknown) => {
      throw new Error("the web player is not built: run `pnpm --filter lonim-app build`", { cause: error });
    });
    return { body, kind: "text/html; charset=utf-8" };
  }
  if (!path.startsWith("/assets/")) return null;
  const name = path.slice("/assets/".length);
  const kind = KINDS.get(name.slice(name.lastIndexOf(".")));
  if (!plain(name) || kind === undefined) return null;
  const body = await capabilities.fs.readFile(new URL(`assets/${name}`, APP)).catch(() => null);
  return body ? { body, kind } : null;
}

/** A recipe the page lists: every section has its scene. Moves still `todo` hold the
 * picture, so a recipe that is only written plays as an animatic. */
export async function watchable(capabilities: Capabilities<FsCapability>, recipe: Recipe): Promise<boolean> {
  if (recipe.sections.length === 0) return false;
  const found = await Promise.all(
    recipe.sections.map((section) =>
      capabilities.fs.access(sceneFile(section)).then(
        () => true,
        () => false,
      ),
    ),
  );
  return found.every(Boolean);
}
