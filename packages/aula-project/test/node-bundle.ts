// The bundle of a repository in Node, for the tests that only need its modules. The aula program makes the
// real one in native code, which Node does not have: crates/aula-build/tests/bundle.rs has the tests of its rules.
import path from "node:path";

import { assetModule, isAssetFile } from "aula-engine";
import type { RepositoryBundle } from "aula-engine/site";
import { build } from "rolldown";

import { PROVIDED_IMPORTS, type RepositoryEntry, SOURCE_PREFIX } from "../src/bundle.ts";

/** Bundles the module `entry` of the folder `root`. An error in the code rejects. */
export async function nodeBundle(
  root: string,
  { entry, text }: RepositoryEntry,
): Promise<Pick<RepositoryBundle, "entry" | "files" | "inputs">> {
  const input = path.join(root, entry);
  const fromRoot = (file: string): string => path.relative(root, file).split(path.sep).join("/");
  const { output } = await build({
    input,
    cwd: root,
    platform: "browser",
    tsconfig: false,
    // A linked package has the path of its link, as in the program.
    resolve: { symlinks: false },
    logLevel: "silent",
    write: false,
    output: {
      dir: root,
      format: "esm",
      entryFileNames: "[name]-[hash].js",
      chunkFileNames: "[name]-[hash].js",
      sourcemap: true,
      sourcemapExcludeSources: true,
      sourcemapPathTransform: (source) => SOURCE_PREFIX + source,
    },
    plugins: [
      {
        name: "aula",
        resolveId: (id) => {
          const url = PROVIDED_IMPORTS[id];
          return id === input ? id : url == null ? null : { id: url, external: true };
        },
        load: (id) => {
          if (id === input) return text;
          return isAssetFile(id) ? { code: assetModule(fromRoot(id)), moduleType: "js" } : null;
        },
      },
    ],
  });
  const chunks = output.filter((one) => one.type === "chunk");
  const inputs = chunks.flatMap((one) => one.moduleIds).filter((id) => path.isAbsolute(id));
  return {
    entry: output[0].fileName,
    files: chunks.map(({ fileName, facadeModuleId, isEntry, imports, moduleIds, code, map }) => ({
      path: fileName,
      module: isEntry || facadeModuleId == null ? null : fromRoot(facadeModuleId),
      imports,
      inputs: moduleIds.map(fromRoot),
      code,
      map: map?.toString() ?? '{"version":3,"sources":[],"names":[],"mappings":""}',
    })),
    inputs: inputs.map(fromRoot),
  };
}
