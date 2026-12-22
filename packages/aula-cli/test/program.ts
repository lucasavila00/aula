// The aula program of this checkout, which the tests start: `pnpm build:aula` makes it. A test of Vitest
// that starts it has the tag `program`.
import { existsSync } from "node:fs";
import path from "node:path";

import { PROGRAM } from "../scripts/program-file.ts";

function made(file: string): string {
  if (!existsSync(file)) throw new Error(`${file} is not there: run \`pnpm build:aula\``);
  return file;
}

/** The aula program. */
export const AULA = made(PROGRAM);

/** A program and its first arguments. */
export type Command = readonly [string, ...string[]];

/** The CLI in Node. */
export const NODE_CLI: Command = [process.execPath, path.join(import.meta.dirname, "../src/cli.ts")];
