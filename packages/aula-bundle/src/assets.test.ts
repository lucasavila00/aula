// Collected by construction (#922): each file that the resolver of `m.Image`, `embed` and the
// fonts takes is a file that the collector of the zip and of the site takes. The test makes many
// files with random names in a kit package and in a project, and resolves each one from a file of
// the kit.
import { type AssetUse, resolveAsset } from "@beff/aula-core/asset";
import { expect, test } from "vitest";

import { packageAssets } from "./assets.ts";
import { pathsTree } from "./index.ts";

/** A fixed pseudo-random sequence (mulberry32): the same files on each run. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EXTENSIONS = ["png", "PNG", "jpg", "svg", "gif", "webp", "mp4", "webm", "wav", "mp3", "ttf", "otf", "jpeg"];
const OTHERS = ["ts", "txt", "json", "md", "woff2", "", "svg.bak"];
const NAMES = ["logo", "brand", "fonts", "a", "b-c", "x.y", "node_modules", ".hidden", "deep"];

test("each file that resolveAsset takes from a kit is a file that the collector takes", async () => {
  const next = random(922);
  const pick = (list: readonly string[]): string => list[Math.floor(next() * list.length)] ?? "";
  const files = new Set<string>(["node_modules/kit/package.json", "node_modules/kit/card.js", "talk/index.ts"]);
  for (let i = 0; i < 400; i++) {
    const depth = 1 + Math.floor(next() * 3);
    const folders = Array.from({ length: depth - 1 }, () => pick(NAMES));
    const extension = next() < 0.7 ? pick(EXTENSIONS) : pick(OTHERS);
    const name = `${pick(NAMES)}${extension === "" ? "" : `.${extension}`}`;
    files.add(["node_modules/kit", ...folders, name].join("/"));
  }
  const tree = pathsTree(files, (path) => Promise.resolve(files.has(path) ? "{}" : null));
  const collected = new Set(
    (await packageAssets(tree, ["talk/index.ts", "node_modules/kit/card.js"], ["talk"])).flatMap((p) => p.files),
  );

  // A host where each call is in the kit's card.js, and each file of the tree has 1 byte.
  const kitFrame = { function: "card", file: "node_modules/kit/card.js", line: 1, col: 1 };
  const host = {
    frames: (error: Error) => (error.message === "kit" ? [kitFrame] : [{ ...kitFrame, file: "aula" }]),
    name: (file: string) => (file === "aula" ? undefined : file),
    owner: (file: string) => (file === "aula" ? undefined : { root: "node_modules/kit", file }),
    media: (path: string) => (files.has(path) ? { size: 1, read: () => new Uint8Array(1) } : undefined),
  };
  const place = { host, project: "talk", related: [], fallback: undefined };
  const uses: AssetUse[] = ["m.Image", "embed", "embed image", "fonts"];
  let taken = 0;
  for (const file of files) {
    if (!file.startsWith("node_modules/kit/")) continue;
    const given = `./${file.slice("node_modules/kit/".length)}`;
    for (const use of uses) {
      const found = resolveAsset(place, given, new Error("kit"), use);
      if ("severity" in found) continue;
      taken += 1;
      expect(collected.has(found.path), `${use} takes ${found.path}`).toBe(true);
    }
  }
  // The test means something: the resolver took many files.
  expect(taken).toBeGreaterThan(100);
});
