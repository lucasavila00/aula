// The aula program of this checkout: `pnpm build:aula` puts it there.
import path from "node:path";

export const PROGRAM = path.join(import.meta.dirname, "../../../target/aula");

const CPU: Partial<Record<NodeJS.Architecture, string>> = { x64: "x86_64", arm64: "aarch64" };

/** The target of cargo of the aula program for this computer. Each cargo command that builds or tests the crates names
 * it. On Linux the program is static, with the C library musl in it, so one file runs on every distribution. The library
 * of V8 is another one for glibc: one target for the build and the tests needs only one of them. The static checks link
 * nothing: they use the target of the machine. */
export const PROGRAM_TARGET = `${CPU[process.arch] ?? process.arch}-${process.platform === "darwin" ? "apple-darwin" : "unknown-linux-musl"}`;
