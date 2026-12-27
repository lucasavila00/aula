// The chunks of the player build (vite.ts), from its manifest (`.vite/manifest.json` in
// packages/aula-cli/web/site/, which `pnpm install` builds): only a page whose browser speaks
// loads the voice, and the list of its files is complete. And the names of the built files:
// the two pages of the player for a host and the licenses have the hash of their bytes. The files of
// `aula-npm/assets/` are in the test of the names of a site (packages/aula-cli/test/build.test.ts).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

/** One chunk of the manifest: the manifest keys of its static and dynamic imports. */
interface Chunk {
  file: string;
  imports?: readonly string[] | null | undefined;
  dynamicImports?: readonly string[] | null | undefined;
}

const SITE = fileURLToPath(new URL("../../aula-cli/web/site/", import.meta.url));

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the manifest of the build of this package
const manifest = JSON.parse(readFileSync(join(SITE, ".vite/manifest.json"), "utf8")) as Record<string, Chunk>;

/** What the build gives to `aula build`: `live` is each file that only a page whose browser speaks loads. */
const player: { full: string; lite: string; live: string[] } = JSON.parse(
  readFileSync(join(SITE, ".player.json"), "utf8"),
);

test("the files that only a page whose browser speaks loads: no other chunk has one as a static import", () => {
  const names = player.live.map((file) => file.replace(/-[0-9a-f]{8}(\.\w+)$/, "$1"));
  expect([...new Set(names)].toSorted()).toEqual([
    "aula-npm/assets/browser-voice.wasm",
    "aula-npm/assets/voice-worker.js",
  ]);
  const others = Object.values(manifest).filter(({ file }) => !player.live.includes(file));
  const imported = others.flatMap(({ imports }) => (imports ?? []).map((key) => manifest[key]?.file));
  expect(imported.length).toBeGreaterThan(0);
  expect(imported.filter((file) => file != null && player.live.includes(file))).toEqual([]);
});

/** The manifest keys of each chunk that the page `page` loads at its start: its static imports. */
function started(page: string): Set<string> {
  const found = new Set<string>();
  const visit = (key: string): void => {
    if (found.has(key)) return;
    found.add(key);
    for (const next of manifest[key]?.imports ?? []) visit(next);
  };
  visit(page);
  return found;
}

test("no page loads the file of the dialogs at its start: it comes when the viewer opens the menu", () => {
  const dialogs = "src/pages/dialogs.tsx";
  for (const page of ["index.html", "lite.html"]) {
    expect(manifest).toHaveProperty([dialogs]);
    expect(started(page)).not.toContain(dialogs);
  }
});

test("the two pages of the player for a host and the licenses have the hash of their bytes in their names, and the build gives the names", () => {
  const files = readdirSync(SITE, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(SITE, join(entry.parentPath, entry.name)))
    .filter((file) => !file.startsWith("aula-npm/assets/") && !file.startsWith("."));
  const named = files.filter((file) => file !== "index.html");
  for (const file of named) {
    const hash = createHash("sha256")
      .update(readFileSync(join(SITE, file)))
      .digest("hex")
      .slice(0, 8);
    expect(file).toContain(`-${hash}.`);
  }
  const names = named.map((file) => file.replace(/-[0-9a-f]{8}(\.\w+)$/, "$1")).toSorted();
  expect(names.filter((name) => !name.startsWith("aula-npm/third-party-licenses/"))).toEqual([
    "aula-npm/full.html",
    "aula-npm/lite.html",
    "aula-npm/third-party-licenses.md",
  ]);
  expect(names).toContain("aula-npm/third-party-licenses/skia-pathops-NOTICE.txt");
  // The CLI reads the names of the two pages.
  for (const page of [player.full, player.lite]) expect(named).toContain(`aula-npm/${page}`);
  // The host writes its elements after `<head>`, and each URL of the page is relative to the folder of the player.
  const full = readFileSync(join(SITE, "aula-npm", player.full), "utf8");
  expect(full).toContain("<head>");
  expect(full).not.toMatch(/\{\{aula:|(?:src|href)="(?!\.\/assets\/|data:|https:)/);
});
