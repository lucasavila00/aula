// `node packages/dev-scripts/program-licenses.ts <target> <system> <folder>` (pack-program.sh, after `pnpm build:aula`):
// writes the licenses of all that is in the npm package of the aula program for <target> into <folder>:
// - the license files of the player that the program has: the npm packages of the page, and Skia
//   PathOps, the fonts and the Rust crates of the wasm. The commands use the
//   same engine and data (packages/aula-player/vite.ts);
// - `npm-packages-LICENSES.txt`: the npm packages of the commands;
// - `typescript-LICENSE.txt` and `typescript-NOTICE.txt`: the native TypeScript next to the program;
// - `rust-program-LICENSES.txt`: the Rust crates of the program, V8 with its parts too (rust-licenses.ts);
// - `rust-std-COPYRIGHT.html`: the standard library of Rust, from the toolchain;
// - `musl-COPYRIGHT.txt`: the C library, on Linux. On macOS it is that of the system.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempDisposableSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { inlinedPackages } from "aula-engine/npm-licenses";

import { bundleBare } from "../aula-cli/scripts/build-bare.ts";
import { typescriptPackage } from "../aula-cli/scripts/typescript.ts";
import { writeRustLicenses } from "../aula-engine/scripts/rust-licenses.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const [target, system, out] = process.argv.slice(2);
if (target == null || system == null || out == null) {
  throw new Error("usage: program-licenses.ts <target> <system> <folder>");
}
mkdirSync(out, { recursive: true });

const player = join(root, "crates/aula-cli/dist/dist/web/site/aula-npm");
const notices = readdirSync(player).filter((name) => name.startsWith("third-party-licenses"));
if (notices.length !== 2) throw new Error(`${player} does not have the license files of the player`);
for (const name of notices) cpSync(join(player, name), join(out, name), { recursive: true });

using temp = mkdtempDisposableSync(join(tmpdir(), "aula-licenses-"));
const inputs = await bundleBare(join(temp.path, "run.js"));
writeFileSync(
  join(out, "npm-packages-LICENSES.txt"),
  inlinedPackages("/", inputs)
    .map(({ name, license }) => `${"=".repeat(80)}\nPackage: ${name}\n${"=".repeat(80)}\n\n${license.trimEnd()}\n`)
    .join("\n"),
);

cpSync(join(typescriptPackage(system), "LICENSE"), join(out, "typescript-LICENSE.txt"));
cpSync(join(typescriptPackage(system), "NOTICE.txt"), join(out, "typescript-NOTICE.txt"));

writeRustLicenses(root, join(out, "rust-program-LICENSES.txt"), {
  roots: ["aula-cli"],
  target,
  intro:
    "The Rust crates compiled into the aula program, each with its license and the license files of its source.\n\n",
});
const toolchain = execFileSync("rustc", ["--print", "sysroot"], { cwd: root, encoding: "utf8" }).trim();
cpSync(join(toolchain, "share/doc/rust/COPYRIGHT-library.html"), join(out, "rust-std-COPYRIGHT.html"));
if (target.endsWith("-musl")) {
  cpSync(join(root, "packages/aula-engine/licenses/musl-1.2.5/COPYRIGHT"), join(out, "musl-COPYRIGHT.txt"));
}
