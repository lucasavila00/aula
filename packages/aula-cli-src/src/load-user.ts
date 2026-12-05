// Loads a user TypeScript module for the CLI: esbuild bundles it and maps bare `@beff/aula`
// and `@beff/aula/*` imports to this CLI's own public entry files, so the chapter and the CLI
// share one engine at one version. The project's installed `@beff/aula` is for types only.
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The public entry files the CLI remaps `@beff/aula` to: the bundled files next to the CLI in
 * `dist/src/`, or the shim sources next to `aula-cli-src` when running from the workspace. */
export function aulaPublicEntries(fromFile = import.meta.url): Readonly<Record<string, string>> {
  const dir = dirname(fileURLToPath(fromFile));
  const bundled = {
    "@beff/aula": join(dir, "aula.js"),
    "@beff/aula/text": join(dir, "aula-text.js"),
    "@beff/aula/errors": join(dir, "aula-errors.js"),
    "@beff/aula/check": join(dir, "aula-check.js"),
  };
  if (existsSync(bundled["@beff/aula"])) return bundled;
  // Workspace: `pnpm aula` runs aula-cli-src/src/cli.ts; point at the public shim sources.
  const shim = join(dir, "../../aula/src");
  return {
    "@beff/aula": join(shim, "index.ts"),
    "@beff/aula/text": join(shim, "text.ts"),
    "@beff/aula/errors": join(shim, "errors.ts"),
    "@beff/aula/check": join(shim, "check.ts"),
  };
}

/** A `load` for `loadProject`: bundles `url` with esbuild and remaps `@beff/aula` to the CLI. */
export function loadUserModule(entries = aulaPublicEntries()): (url: string) => Promise<unknown> {
  const map = new Map(Object.entries(entries));
  let esbuildPromise: Promise<typeof import("esbuild-wasm")> | undefined;
  return async (url) => {
    esbuildPromise ??= import("esbuild-wasm");
    const esbuild = await esbuildPromise;
    const entry = fileURLToPath(url);
    const result = await esbuild.build({
      absWorkingDir: dirname(entry),
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      target: "node24",
      packages: "external",
      logLevel: "silent",
      plugins: [
        {
          name: "aula-public-entries",
          setup(build) {
            build.onResolve({ filter: /^@beff\/aula(?:\/.*)?$/ }, (args) => {
              const mapped = map.get(args.path);
              if (mapped === undefined) return { path: args.path, external: true };
              return { path: mapped, external: true };
            });
          },
        },
      ],
    });
    const file = result.outputFiles?.[0];
    if (file === undefined) throw new Error(`esbuild produced no output for ${entry}`);
    const outdir = mkdtempSync(join(tmpdir(), "aula-user-"));
    const outfile = join(outdir, "module.js");
    writeFileSync(outfile, file.text);
    return import(pathToFileURL(outfile).href);
  };
}
