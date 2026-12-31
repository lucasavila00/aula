// Packs a published npm package, @beff/aula, @beff/aula-cli, @beff/aula-method or @beff/aula-voice, after its build, from a copy of its
// files. The archive has:
// - the manifest that the build wrote (package.publish.json), in place of package.json: no development dependency, no
//   script and no private package;
// - the files that this manifest names;
// - the repository's LICENSE, the MIT text of aula's own code. `npm pack` would not add it.
// No step changes a file of the package, so a test that runs at the same time still loads the package from its sources.
//
// `pnpm --filter @beff/aula-cli pack-published <package> <archive>` packs one (pack-check.sh, program-install-check.sh).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtempDisposable, readFile, rename, writeFile } from "node:fs/promises";
import { findPackageJSON } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LICENSE = fileURLToPath(new URL("../../../LICENSE", import.meta.url));

/** Packs the package `name` into the file `archive`. */
export async function packPublished(name: string, archive: string): Promise<void> {
  const from = dirname(findPackageJSON(name, import.meta.url) ?? "");
  const manifest = await readFile(join(from, "package.publish.json"), "utf8");
  const files: unknown = Reflect.get(Object(JSON.parse(manifest)), "files");
  if (!Array.isArray(files)) throw new Error(`the package.publish.json of ${name} has no files`);
  const folder = dirname(archive);
  await using stage = await mkdtempDisposable(join(folder, "stage-"));
  for (const file of files.map(String)) {
    if (existsSync(join(from, file))) await cp(join(from, file), join(stage.path, file), { recursive: true });
  }
  await writeFile(join(stage.path, "package.json"), manifest);
  await cp(LICENSE, join(stage.path, "LICENSE"));
  const packed = execFileSync("npm", ["pack", stage.path, "--pack-destination", folder], { encoding: "utf8" });
  await rename(join(folder, packed.trim().split("\n").at(-1) ?? ""), archive);
}

if (import.meta.main) {
  const [name, archive] = process.argv.slice(2);
  if (name == null || archive == null) throw new Error("usage: pack-published.ts <package> <archive>");
  await packPublished(name, archive);
}
