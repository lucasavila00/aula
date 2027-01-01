// The arguments of cargo for the Rust tests, and the target of the server of aula-cloud.
import { PROGRAM_TARGET } from "@beff/aula-cli/program-file";

/** The arguments of cargo for the target. */
const TARGET_ARGS: readonly string[] = ["--target", PROGRAM_TARGET];

/** The crates of the servers of aula-cloud. They use a database, S3 and git, and the other crates use V8 and oxc:
 * CI compiles and tests each part in a job of its own. */
const CLOUD_CRATES = ["aula-cloud-*"];

/** The arguments of cargo for the Rust tests of all the crates but those of aula-cloud. aula-cli has no Rust tests:
 * its tests start the program (Vitest). Each command that uses the build of the tests has these arguments: with
 * others, Cargo picks other features for the dependencies, and compiles them again. */
export const RUST_TESTS: readonly string[] = [
  "test",
  "--workspace",
  ...["aula-cli", ...CLOUD_CRATES].flatMap((crate) => ["--exclude", crate]),
  // The tests of the golden frames and of the Manim parity start the binary `frame` of aula-bench.
  "--features",
  "aula-bench/test-support",
  "--locked",
  "--no-fail-fast",
  ...TARGET_ARGS,
];

/** The arguments of cargo for the Rust tests of the crates of aula-cloud. */
export const RUST_CLOUD_TESTS: readonly string[] = [
  "test",
  ...CLOUD_CRATES.flatMap((crate) => ["--package", crate]),
  "--locked",
  "--no-fail-fast",
  ...TARGET_ARGS,
];

/** The target of the server of aula-cloud: its image is for Linux x64 only. */
export const SERVER_TARGET = "x86_64-unknown-linux-musl";
