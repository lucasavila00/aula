// The targets of cargo for this computer. Each cargo command that builds or tests crates/aula-build and crates/aula-cli names
// the target of the aula program. On Linux the program is static, with the C library musl in it, so one file
// runs on every distribution. The library of V8 is another one for glibc: one target for the build and the
// tests needs only one of them. The static checks link nothing: they use the target of the machine.
const CPU: Partial<Record<NodeJS.Architecture, string>> = { x64: "x86_64", arm64: "aarch64" };

/** The target of the aula program for this computer. */
export const PROGRAM_TARGET = `${CPU[process.arch] ?? process.arch}-${process.platform === "darwin" ? "apple-darwin" : "unknown-linux-musl"}`;

/** The arguments of cargo for the target. */
export const TARGET_ARGS: readonly string[] = ["--target", PROGRAM_TARGET];

/** The target of the server of aula-cloud: its image is for Linux x64 only. */
export const SERVER_TARGET = "x86_64-unknown-linux-musl";
