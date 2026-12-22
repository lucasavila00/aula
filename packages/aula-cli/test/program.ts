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
