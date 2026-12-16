// The thumbnail of a video is an entry file of its own (ADR 16): the bundle is split at each
// `import()`, Node runs the bundle and calls the thunk of each video, and the entry file whose
// module the thunk gives is the file that the page loads alone.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm";
import { expect, test } from "vitest";

import { recommendedVoice, runEngine } from "@beff/aula";
import type { Diagnostic, Either, EngineCapability } from "aula-engine";
import { bundleFrames, original, registerSourceMap } from "aula-video";
import type { FsCapability } from "aula-voice/node";

import { bundleWorkspace, loadedInputs, SOURCE_PREFIX, type Tree } from "../src/bundle.ts";
import { writtenBundle } from "../src/node.ts";
import { thumbnailFiles } from "../src/thumbnail.ts";
import { declaredEntryTree, loadBuiltVideos, ROOT_ENTRY, workspaceHost } from "../src/workspace.ts";

/** The engine of the tests. */
const engine = runEngine();
/** The engine as a capability. */
const engineCapabilities = Capabilities.create<EngineCapability>({ getEngine: () => Promise.resolve(engine) });

const DISK = Capabilities.create<EngineCapability | FsCapability>({
  getEngine: () => Promise.resolve(runEngine()),
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** A root in memory whose entry module is `index.ts`, with the files `files`. */
const tree = (files: Record<string, string>): Tree =>
  declaredEntryTree(
    {
      read: (file) => Promise.resolve(files[file] ?? (file === "theme.ts" ? "export default {};\n" : undefined)),
      list: () => Promise.resolve([]),
    },
    {
      file: "aula.json",
      entryWritten: "./index.ts",
      themeWritten: "./theme.ts",
      entryPath: "index.ts",
      themePath: "theme.ts",
      language: "en",
      warningsAreErrors: false,
    },
  );

/** A temporary folder for the files of a bundle. */
const scratch = (): Promise<AsyncDisposable & { path: string }> =>
  fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-thumbnail-bundle-"));

/** A chapter module with a heading and one paragraph; `more` is code before it. */
const chapter = (more: string): string =>
  [
    'import { AulaChapter, paragraph, say } from "@beff/aula";',
    more,
    'export default AulaChapter({ id: "one", heading: say`One`, metaphor: "a dot", camera: "off", timeline: () => [paragraph({}, {}), say`A dot.`] });',
    "",
  ].join("\n");

/** A video module with the chapter `./one.ts` and the thumbnail field `field`; `more` is code
 * before it. */
const video = (field: string, more: string): string =>
  [
    'import { AulaVideo, say } from "@beff/aula";',
    'import one from "./one.ts";',
    more,
    `export default AulaVideo({ id: "demo", music: false, title: say\`Demo\`, chapters: [one], thumbnail: ${field} });`,
    "",
  ].join("\n");

const THUMBNAIL = 'import { AulaThumbnail, m } from "@beff/aula";\nexport default AulaThumbnail(() => m.Circle());\n';

/** The entry file of the thumbnail of the video `demo` of a root with `files` (or its
 * diagnostics), the outputs of its bundle and the text of each file. The files of the bundle go in
 * `folder`. */
async function thumbnailOf(
  folder: string,
  files: Record<string, string>,
): Promise<{
  file: Either<Diagnostic[], string>;
  outputs: Parameters<typeof loadedInputs>[0];
  text: (file: string) => string;
}> {
  const bundled = await bundleWorkspace(esbuild, tree(files), "root", ROOT_ENTRY);
  if (bundled._tag === "Left") throw new Error(bundled.left.map((d) => d.message).join("\n"));
  const { bundle } = bundled.right;
  const aula = import.meta.resolve("@beff/aula");
  const modules = await writtenBundle(
    DISK,
    folder,
    bundle.files,
    { "@beff/aula": aula, "@beff/aula-method": aula },
    (url) => import(/* @vite-ignore */ url),
    // The frames of the files map to the files of the tree, as in `aula site`.
    (at, map) => {
      registerSourceMap(pathToFileURL(at).href, map, SOURCE_PREFIX);
      registerSourceMap(at, map, SOURCE_PREFIX);
    },
  );
  const loaded = await loadBuiltVideos(
    engineCapabilities,

    bundle,
    workspaceHost(bundleFrames(engine, original)),
    modules,
    recommendedVoice,
  );
  if (loaded._tag === "Left") throw new Error(loaded.left.map((d) => d.message).join("\n"));
  const found = await thumbnailFiles(bundle.outputs, loaded.right.projects, modules);
  const file = found.get("demo");
  if (file == null) throw new Error("no thumbnail of the video demo");
  const text = (at: string): string => bundle.files.find((each) => each.path === at)?.code ?? "";
  return { file, outputs: bundle.outputs, text };
}

test(
  "the entry file of the thumbnail loads the thumbnail module and not the large module of the chapters",
  { timeout: 60_000 },
  async () => {
    await using folder = await scratch();
    const { file, outputs, text } = await thumbnailOf(folder.path, {
      "index.ts": video('() => import("./thumbnail.ts")', ""),
      "one.ts": chapter('import { LARGE } from "./large.ts";\nexport const size = LARGE.length;'),
      "large.ts": `export const LARGE = ${JSON.stringify("large-module-marker ".repeat(2000))};\n`,
      "thumbnail.ts": THUMBNAIL,
    });
    expect(file._tag).toBe("Right");
    if (file._tag !== "Right") return;
    const inputs = loadedInputs(outputs, file.right);
    expect(inputs).toContain("thumbnail.ts");
    expect([...inputs]).not.toContain("large.ts");
    expect([...inputs]).not.toContain("one.ts");
    expect(text(file.right)).not.toContain("large-module-marker");
  },
);

test(
  "a thumbnail that is not an import() of a module is thumbnail-not-import, at the AulaVideo call",
  { timeout: 60_000 },
  async () => {
    await using folder = await scratch();
    // A promise of a module that the code makes.
    const made = await thumbnailOf(path.join(folder.path, "made"), {
      "index.ts": video(
        "() => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) })",
        'import { AulaThumbnail, m } from "@beff/aula";',
      ),
      "one.ts": chapter(""),
    });
    expect(made.file).toMatchObject({
      _tag: "Left",
      left: [{ code: "thumbnail-not-import", location: { file: "index.ts", line: 4 } }],
    });
    // The module of a static import, wrapped: the page could not load it alone.
    const wrapped = await thumbnailOf(path.join(folder.path, "wrapped"), {
      "index.ts": video("() => Promise.resolve(thumbnail)", 'import * as thumbnail from "./thumbnail.ts";'),
      "one.ts": chapter(""),
      "thumbnail.ts": THUMBNAIL,
    });
    expect(wrapped.file).toMatchObject({ _tag: "Left", left: [{ code: "thumbnail-not-import" }] });
  },
);

test(
  "a thumbnail module that imports a chapter of the video is thumbnail-imports-video, at the thumbnail module",
  { timeout: 60_000 },
  async () => {
    await using folder = await scratch();
    const { file } = await thumbnailOf(folder.path, {
      "index.ts": video('() => import("./thumbnail.ts")', ""),
      "one.ts": chapter("export const RADIUS = 2;"),
      "thumbnail.ts":
        'import { AulaThumbnail, m } from "@beff/aula";\nimport { RADIUS } from "./one.ts";\nexport default AulaThumbnail(() => m.Circle({ radius: RADIUS }));\n',
    });
    expect(file).toMatchObject({
      _tag: "Left",
      left: [
        {
          code: "thumbnail-imports-video",
          location: { file: "thumbnail.ts" },
          hint: "move the shapes that both use to a module of their own (parts.ts), and import it in both",
        },
      ],
    });
  },
);
