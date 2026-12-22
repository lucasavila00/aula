#!/usr/bin/env node
// The `aula` command of this checkout (`pnpm aula`): it becomes `target/release/aula`, the program that
// `pnpm build:aula` makes from the checkout. The npm package has src/proxy.ts in its place.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const program = fileURLToPath(new URL("../../../target/release/aula", import.meta.url));
if (!existsSync(program)) {
  console.error(`${program} is not there: run \`pnpm build:aula\``);
  process.exit(1);
}
process.execve?.(program, [program, ...process.argv.slice(2)]);
