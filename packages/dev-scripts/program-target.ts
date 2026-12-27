// The targets of cargo for this computer. Each cargo command that builds or tests the crates names
// the target of the aula program. On Linux the program is static, with the C library musl in it, so one file
// runs on every distribution. The library of V8 is another one for glibc: one target for the build and the
// tests needs only one of them. The static checks link nothing: they use the target of the machine.
const CPU: Partial<Record<NodeJS.Architecture, string>> = { x64: "x86_64", arm64: "aarch64" };

/** The target of the aula program for this computer. */
export const PROGRAM_TARGET = `${CPU[process.arch] ?? process.arch}-${process.platform === "darwin" ? "apple-darwin" : "unknown-linux-musl"}`;

/** The arguments of cargo for the target. */
const TARGET_ARGS: readonly string[] = ["--target", PROGRAM_TARGET];

/** The crates of the servers of aula-cloud. They use a database, S3 and git, and the other crates use V8 and oxc:
 * CI compiles and tests each part in a job of its own. */
const CLOUD_CRATES = ["aula-cloud-*", "aula-git-server", "aula-inertia"];

/** The arguments of cargo for the Rust tests of all the crates but those of aula-cloud. aula-cli has no Rust tests:
 * its tests start the program (Vitest). Each command that uses the build of the tests has these arguments: with
 * others, Cargo picks other features for the dependencies, and compiles them again. */
export const RUST_TESTS: readonly string[] = [
  "test",
  "--workspace",
  ...["aula-cli", ...CLOUD_CRATES].flatMap((crate) => ["--exclude", crate]),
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
