#!/usr/bin/env node
// The `aula` command of this checkout (`pnpm aula`): it becomes the program that `pnpm build:aula` makes
// from the checkout. The npm package has src/proxy.ts in its place.
import { existsSync } from "node:fs";

import { PROGRAM } from "checkout-program/program-file";

if (!existsSync(PROGRAM)) {
  console.error(`${PROGRAM} is not there: run \`pnpm build:aula\``);
  process.exit(1);
}
process.execve?.(PROGRAM, [PROGRAM, ...process.argv.slice(2)]);
