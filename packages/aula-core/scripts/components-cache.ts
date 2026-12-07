// CI (.github/actions/setup): writes the folders and the key of the components cache to the step
// outputs (`paths` and `key`), from components.ts. With `--check`, fails if a folder is missing or
// empty, so a wrong path is a failed job and not a cache that holds nothing.
import { appendFileSync, globSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { COMPONENT_INPUTS, COMPONENT_OUTPUTS, componentsCacheKey } from "./components.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const outputs = Object.values(COMPONENT_OUTPUTS);

if (process.argv.includes("--check")) {
  const empty = outputs.filter((folder) => {
    const path = join(ROOT, folder);
    return !statSync(path, { throwIfNoEntry: false })?.isDirectory() || readdirSync(path).length === 0;
  });
  if (empty.length > 0) {
    console.error(
      `The components are not in: ${empty.join(", ")}. The engine build and the cache must use these folders.`,
    );
    process.exit(1);
  }
  console.log(`The components are in: ${outputs.join(", ")}`);
} else {
  const files = globSync([...COMPONENT_INPUTS], { cwd: ROOT })
    .filter((path) => statSync(join(ROOT, path)).isFile())
    .map((path) => ({ path, bytes: readFileSync(join(ROOT, path)) }));
  const key = componentsCacheKey(files);
  const out = process.env["GITHUB_OUTPUT"];
  const text = `key=${key}\npaths<<END_OF_PATHS\n${outputs.join("\n")}\nEND_OF_PATHS\n`;
  if (out === undefined) process.stdout.write(text);
  else appendFileSync(out, text);
  console.log(`${key} from ${String(files.length)} files`);
}
