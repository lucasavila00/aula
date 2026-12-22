// The target of the aula program: the arguments for each cargo command that builds crates/aula-build and
// crates/aula-cli. On Linux the program is static, with the C library musl in it, so one file runs on every
// distribution. The library of V8 is another one for glibc: one target for the build, the tests and the
// lint needs only one of them.
const CPU: Partial<Record<NodeJS.Architecture, string>> = { x64: "x86_64", arm64: "aarch64" };

/** The target for a Linux machine, or `null`: the target of the machine. */
export const PROGRAM_TARGET =
  process.platform === "linux" ? `${CPU[process.arch] ?? process.arch}-unknown-linux-musl` : null;

/** The arguments of cargo for the target. */
export const TARGET_ARGS: readonly string[] = PROGRAM_TARGET == null ? [] : ["--target", PROGRAM_TARGET];
