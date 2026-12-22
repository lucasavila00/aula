// The aula that the tests start as a program: the CLI in Node, from its sources, or the program that
// `AULA_PROGRAM` names. The tests of crates/aula-cli set it, and run each test of Vitest that has the
// tag `program`: a test that starts AULA has it. What fixtures/bare/ compares needs no such test.
import { fileURLToPath } from "node:url";

/** A program and its first arguments. */
export type Command = readonly [string, ...string[]];

/** The CLI in Node. */
export const NODE_CLI: Command = [process.execPath, fileURLToPath(new URL("../src/cli.ts", import.meta.url))];

const given = process.env["AULA_PROGRAM"];

/** The program, and the arguments that go before those of `aula`. */
export const [AULA, ...AULA_ARGS]: Command = given == null ? NODE_CLI : [given];
