// The target of the aula program: the arguments for each cargo command that builds crates/aula-build and
// crates/aula-cli. The program is static, with the C library musl in it, so one file runs on every
// distribution of Linux. The library of V8 is another one for glibc: one target for the build and the
// tests needs only one of them. The static checks link nothing: they use the target of the machine.
export const PROGRAM_TARGET = "x86_64-unknown-linux-musl";

/** The arguments of cargo for the target. */
export const TARGET_ARGS: readonly string[] = ["--target", PROGRAM_TARGET];
