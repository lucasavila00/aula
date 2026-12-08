// `node packages/dev-scripts/pack-sizes-check.ts <tarball>...`: lists the files of each npm
// tarball over 1 MB, and stops with an error when a file breaks the size rule (pack-sizes.ts).
// publish.yml runs it on the packed packages.
import { execFileSync } from "node:child_process";
import process from "node:process";

import { type PackedFile, packProblems } from "./pack-sizes.ts";

/** The files of the tarball `tgz`, from `tar -tvzf`. */
function packed(tgz: string): PackedFile[] {
  const lines = execFileSync("tar", ["-tvzf", tgz], { encoding: "utf8" }).split("\n").filter(Boolean);
  return lines.map((line) => {
    const parts = line.trim().split(/\s+/);
    return { path: parts.slice(5).join(" "), bytes: Number(parts[2]) };
  });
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
