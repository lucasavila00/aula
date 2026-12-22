// The aula program of this checkout, which the tests start: `pnpm build:aula` makes it. A test of Vitest
// that starts it has the tag `program`.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const AULA = fileURLToPath(new URL("../../../target/release/aula", import.meta.url));

if (!existsSync(AULA)) throw new Error(`${AULA} is not there: run \`pnpm build:aula\``);

/** A program and its first arguments. */
export type Command = readonly [string, ...string[]];

/** The CLI in Node. */
export const NODE_CLI: Command = [process.execPath, fileURLToPath(new URL("../src/cli.ts", import.meta.url))];
