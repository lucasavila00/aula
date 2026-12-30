// CI (.github/workflows/engine.yml and .github/actions/setup): writes the folders and the key of the components cache to the step
// outputs (`path` and `key`), from components.ts. With `--check`, fails if a folder is missing or
// empty, so a wrong path is a failed job and not a cache that holds nothing.
import { appendFileSync, globSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { COMPONENT_INPUTS, COMPONENTS, COMPONENT_PACKAGES, componentsCacheKey, lockedPackages } from "./components.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

if (process.argv.includes("--check")) {
  for (const folder of COMPONENTS) {
    const path = join(ROOT, folder);
    if (!statSync(path, { throwIfNoEntry: false })?.isDirectory() || readdirSync(path).length === 0) {
      console.error(`The components are not in ${folder}. Its build and the cache must use this folder.`);
      process.exit(1);
    }
    console.log(`The components are in ${folder}`);
  }
} else {
  const files = globSync([...COMPONENT_INPUTS], { cwd: ROOT })
    .filter((path) => statSync(join(ROOT, path)).isFile())
    .map((path) => ({ path, bytes: readFileSync(join(ROOT, path)) }));
  const locked = lockedPackages(readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8"), COMPONENT_PACKAGES);
  files.push({ path: "pnpm-lock.yaml#components", bytes: Buffer.from(locked) });
  const key = componentsCacheKey(files);
  const out = process.env["GITHUB_OUTPUT"];
  const text = `key=${key}\npath<<END\n${COMPONENTS.join("\n")}\nEND\n`;
  if (out == null) process.stdout.write(text);
  else appendFileSync(out, text);
  console.log(`${key} from ${String(files.length - 1)} files and the locked npm packages of the build`);
}
