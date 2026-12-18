// The tarball of an npm package of hosted files, as the registry serves it: `npm pack` of a folder
// with a package.json and each file at its place (`<sha256>/<name>`).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** A file of a package: its place in the package and its bytes. */
export interface PackedFile {
  path: string;
  bytes: Uint8Array;
}

/** The tarball of a package with `files`. */
export function npmTarball(files: readonly PackedFile[]): Uint8Array {
  using folder = mkdtempDisposableSync(path.join(os.tmpdir(), "aula-npm-tarball-"));
  const root = path.join(folder.path, "package");
  mkdirSync(root);
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "@beff/aula-test", version: "1.0.0" }));
  for (const file of files) {
    mkdirSync(path.dirname(path.join(root, file.path)), { recursive: true });
    writeFileSync(path.join(root, file.path), file.bytes);
  }
  execFileSync("npm", ["pack", "--silent", "--pack-destination", folder.path], { cwd: root, stdio: "ignore" });
  return new Uint8Array(readFileSync(path.join(folder.path, "beff-aula-test-1.0.0.tgz")));
}
