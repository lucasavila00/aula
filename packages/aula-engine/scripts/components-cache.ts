// CI (.github/workflows/engine.yml and .github/actions/setup): writes the folders and the key of the components cache to the step
// outputs (`paths` and `key`), from components.ts. With `--check`, fails if a folder is missing or
// empty, so a wrong path is a failed job and not a cache that holds nothing.
import { appendFileSync, globSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  COMPONENT_INPUTS,
  COMPONENT_OUTPUTS,
  COMPONENT_PACKAGES,
  componentsCacheKey,
  lockedPackages,
} from "./components.ts";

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
  const locked = lockedPackages(readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8"), COMPONENT_PACKAGES);
  files.push({ path: "pnpm-lock.yaml#components", bytes: Buffer.from(locked) });
  const key = componentsCacheKey(files);
  const out = process.env["GITHUB_OUTPUT"];
  const text = `key=${key}\npaths<<END_OF_PATHS\n${outputs.join("\n")}\nEND_OF_PATHS\n`;
  if (out == null) process.stdout.write(text);
  else appendFileSync(out, text);
  console.log(`${key} from ${String(files.length - 1)} files and the locked npm packages of the build`);
}
