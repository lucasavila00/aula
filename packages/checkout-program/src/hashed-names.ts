// The check of the names of the files that aula serves (ADR 44), for a site on the disk (packages/aula-cli/test/program/site.test.ts)
// and for a site of aula-cloud (packages/web-tests/tests/cloud.spec.ts).
import { createHash } from "node:crypto";
import path from "node:path";

import { getEngine } from "aula-engine";
import { pageEngine } from "aula-engine/test";

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** The names of `files` that do not agree with their content (ADR 44), each with its problem. The
 * hash of a file is of its bytes, but for files that name each other in a circle: `named-files`
 * gives each the hash of all their texts, and gives a file with its last name the same name again. */
export async function wrongHashes(files: ReadonlyMap<string, Buffer>): Promise<string[]> {
  const all = [...files];
  const named = getEngine(await pageEngine()).site.namedFiles(
    all.map(([file, bytes]) => ({
      path: file,
      content: /\.(js|css|json)$/.test(file)
        ? { tag: "text", val: bytes.toString("utf8") }
        : { tag: "sha256", val: sha256(bytes) },
    })),
  );
  const renamed = all.flatMap(([file], index) =>
    named[index]?.path === file ? [] : [`${file} has the name ${named[index]?.path ?? ""}`],
  );
  const others = all.filter(([file, bytes]) => !file.includes(`-${sha256(bytes).slice(0, 8)}.`));
  const inCircle = (bytes: Buffer): boolean => others.some(([other]) => bytes.includes(path.posix.basename(other)));
  return [...renamed, ...others.flatMap(([file, bytes]) => (inCircle(bytes) ? [] : [`${file} has another hash`]))];
}
