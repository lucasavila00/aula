// A repository in memory for the tests of the bundle and of the lazy parts (ADR 16): its entry module
// is `index.ts`, and its theme module `theme.ts` exports an empty part.
import { Capabilities } from "@beff/diy";
import { memoryStorage, type RunStorageCapability } from "aula-engine";

import { type Bundle, bundleRepository, type Tree } from "../src/bundle.ts";
import type { EsbuildCapability } from "../src/bundler.ts";
import { declaredEntryTree, REPOSITORY_ENTRY } from "../src/loaded-repository.ts";

/** What a test bundles with. */
export const bundling = Capabilities.create<EsbuildCapability | RunStorageCapability>({
  esbuild: () => import("esbuild-wasm"),
  runStorage: memoryStorage(),
});

/** A repository in memory whose entry module is `index.ts`, with the files `files`. */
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

/** The bundle of a repository with `files`, or the errors of the bundler. */
const bundledRepository = (files: Record<string, string>) =>
  bundleRepository(bundling, tree(files), "repository", REPOSITORY_ENTRY);

/** The bundle of a repository with `files`; an error of the bundler throws. */
export async function bundled(files: Record<string, string>): Promise<Omit<Bundle, "inputs" | "broken">> {
  const built = await bundledRepository(files);
  if (built._tag === "Left") throw new Error(built.left.map((d) => d.message).join("\n"));
  return built.right.bundle;
}

/** A chapter module with a heading and one paragraph; `more` is code before it. */
export const chapter = (more: string): string =>
  [
    'import { AulaChapter, paragraph, say } from "@beff/aula";',
    more,
    'export default AulaChapter({ id: "one", heading: say`One`, metaphor: "a dot", camera: "off", timeline: () => [paragraph({}, {}), say`A dot.`] });',
    "",
  ].join("\n");

/** A video module with the chapters `chapters` and the thumbnail `./thumbnail.ts`; `more` is code
 * before it. */
export const video = (chapters: string, more: string): string =>
  [
    'import { AulaVideo, say } from "@beff/aula";',
    more,
    `export default AulaVideo({ id: "demo", music: false, title: say\`Demo\`, chapters: ${chapters}, thumbnail: () => import("./thumbnail.ts") });`,
    "",
  ].join("\n");

/** A thumbnail module; `more` is code before it. */
export const thumbnail = (more: string): string =>
  ['import { AulaThumbnail, m } from "@beff/aula";', more, "export default AulaThumbnail(() => m.Circle());", ""].join(
    "\n",
  );
