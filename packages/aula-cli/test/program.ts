// The aula program of this checkout, which the tests start: `pnpm build:aula` makes it. A test of Vitest
// that starts it has the tag `program`.
import { existsSync } from "node:fs";
import path from "node:path";

import { PROGRAM } from "../scripts/program-file.ts";

/** The aula program. */
export const AULA = PROGRAM;

if (!existsSync(PROGRAM)) throw new Error(`${PROGRAM} is not there: run \`pnpm build:aula\``);

/** A program and its first arguments. */
export type Command = readonly [string, ...string[]];

/** The CLI in Node. */
export const NODE_CLI: Command = [process.execPath, path.join(import.meta.dirname, "../src/cli.ts")];
