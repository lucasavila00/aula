// `node packages/dev-scripts/pack-sizes-check.ts <tarball>...`: lists the files of each npm
// tarball over 1 MB, and stops with an error when a file breaks the rule of pack-sizes.ts: a
// model, voice or music file, or two files with the same bytes.
// publish.yml runs it on the packed packages.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempDisposableSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import process from "node:process";

import { type PackedFile, packProblems } from "./pack-sizes.ts";

/** The files of the tarball `tgz`, in the order of their paths: `tar` unpacks it in a temporary
 * folder. */
function packed(tgz: string): PackedFile[] {
  using folder = mkdtempDisposableSync(join(tmpdir(), "aula-pack-"));
  execFileSync("tar", ["-xzf", tgz, "-C", folder.path]);
  return readdirSync(folder.path, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = join(entry.parentPath, entry.name);
      const bytes = readFileSync(file);
      return {
        path: relative(folder.path, file).split(sep).join("/"),
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
    })
    .toSorted((a, b) => (a.path < b.path ? -1 : 1));
}

let failed = false;
for (const tgz of process.argv.slice(2)) {
  const files = packed(tgz);
  console.log(`== ${tgz}: ${String(files.reduce((sum, file) => sum + file.bytes, 0))} bytes`);
  for (const file of files.filter((f) => f.bytes > 1_000_000)) console.log(`${String(file.bytes)} ${file.path}`);
  for (const problem of packProblems(files)) {
    console.error(problem);
    failed = true;
  }
}
if (failed) process.exit(1);
