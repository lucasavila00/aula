// The one check of the lazy parts (ADR 16): no chapter module loads with the entry file or with
// the file of a thumbnail module. It reads the metafile of the bundle, and draws nothing.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { videoRun } from "@beff/aula";
import { type AssetsCapability, type Diagnostic, memoryStorage, type RunStorageCapability } from "aula-engine";
import { bundleFrames, getSourceMapsMemoized } from "aula-video";
import type { FsCapability } from "aula-voice/program";

import { SOURCE_PREFIX } from "../src/bundle.ts";
import { writtenBundle } from "../src/program.ts";
import { partFindings } from "../src/parts.ts";
import { loadBuiltVideos, loadProject, bundledRepositoryHost } from "../src/loaded-repository.ts";
import { bundled, chapter, thumbnail, video } from "./repository-tree.ts";
import { pageEngine } from "aula-engine/test";

/** The engine as a capability. */
const engineCapabilities = await pageEngine();

const DISK = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...engineCapabilities,
  fs: { ...fs, existsSync, statSync, readFileSync, realpathSync },
});

/** The findings of the lazy parts of the video `demo` of a repository with `files`, as `aula build` finds
 * them: the files of its bundle are written and imported, in a temporary folder. */
async function findingsOf(files: Record<string, string>): Promise<Diagnostic[]> {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-parts-"));
  const bundle = await bundled(files);
  await using runStorage = memoryStorage();
  const maps = getSourceMapsMemoized(Capabilities.create<RunStorageCapability>({ runStorage }));
  const modules = await writtenBundle(
    DISK,
    folder.path,
    bundle.files,
    // Vitest finds the provided packages (vitest.config.ts).
    (code) => code,
    (url) => import(/* @vite-ignore */ url),
    // The frames of the files map to the files of the tree, as in `aula build`.
    (at, map) => {
      maps.add(pathToFileURL(at).href, map, SOURCE_PREFIX);
      maps.add(at, map, SOURCE_PREFIX);
    },
  );
  const host = bundledRepositoryHost(await bundleFrames(engineCapabilities, maps.original));
  const loaded = await loadBuiltVideos(engineCapabilities, bundle, host, modules);
  if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
  const projects = await Promise.all(loaded.right.videos.map((one) => loadProject(engineCapabilities, one, host)));
  const right = projects.flatMap((project) => (project._tag === "Right" ? [project.right] : []));
  if (right.length !== projects.length) throw new Error("a video did not load its chapters");
  return (await partFindings(engineCapabilities, bundle, right)).get("demo") ?? [];
}

test("chapters that are import() of their modules give no finding", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await findingsOf({
      "index.ts": video('[() => import("./one.ts")]', ""),
      "one.ts": chapter(""),
      "thumbnail.ts": thumbnail(""),
    }),
  ).toEqual([]);
});

test(
  "a chapter that an import statement brings in is chapter-static-import at its AulaChapter call, naming the module that imports it",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    const [found, ...rest] = await findingsOf({
      "index.ts": video("[() => Promise.resolve({ default: one })]", 'import one from "./one.ts";'),
      "one.ts": chapter(""),
      "thumbnail.ts": thumbnail(""),
    });
    expect(rest).toEqual([]);
    expect(found).toMatchObject({
      code: "chapter-static-import",
      location: { file: "one.ts", line: 3 },
      hint: 'write chapters: [() => import("./one.ts")], and import the chapter nowhere else',
    });
    expect(found?.message).toContain("index.ts");
  },
);

test("a thumbnail module that imports a chapter module is chapter-static-import", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  const found = await findingsOf({
    "index.ts": video('[() => import("./one.ts")]', ""),
    "one.ts": chapter("export const RADIUS = 2;"),
    "thumbnail.ts": thumbnail('import { RADIUS } from "./one.ts";\nexport const size = RADIUS;'),
  });
  expect(found).toMatchObject([{ code: "chapter-static-import", location: { file: "one.ts" } }]);
  expect(found[0]?.message).toContain("thumbnail.ts");
});

test("a thumbnail module that imports the video module gives no finding", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await findingsOf({
      "index.ts": video('[() => import("./one.ts")]', ""),
      "one.ts": chapter(""),
      "thumbnail.ts": thumbnail('import demo from "./index.ts";\nexport const id = demo.id;'),
    }),
  ).toEqual([]);
});
