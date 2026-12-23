// `node packages/dev-scripts/program-licenses.ts <target> <folder>` (pack-program.sh, after `pnpm build:aula`):
// writes the licenses of all that is in the aula program for <target> into <folder>:
// - the license files of the player that the program has: the npm packages of the page, and Skia
//   PathOps, the fonts, Phonon and the Rust crates of the wasm. The commands use the
//   same engine and data (packages/aula-player/vite.ts);
// - `npm-packages-LICENSES.txt`: the npm packages of the commands;
// - `rust-program-LICENSES.txt`: the Rust crates of the program, V8 with its parts too (rust-licenses.ts);
// - `rust-std-COPYRIGHT.html`: the standard library of Rust, from the toolchain;
// - `musl-COPYRIGHT.txt`: the C library, on Linux. On macOS it is that of the system.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempDisposableSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { inlinedPackages } from "aula-engine/npm-licenses";
import * as esbuild from "esbuild-wasm";

import { bundleBare, bundleTypeScript } from "../aula-cli/scripts/build-bare.ts";
import { writeRustLicenses } from "../aula-engine/scripts/rust-licenses.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const [target, out] = process.argv.slice(2);
if (target == null || out == null) throw new Error("usage: program-licenses.ts <target> <folder>");
mkdirSync(out, { recursive: true });

const player = join(root, "crates/aula-cli/dist/dist/web/site/aula-npm");
const notices = readdirSync(player).filter((name) => name.startsWith("third-party-licenses"));
if (notices.length !== 2) throw new Error(`${player} does not have the license files of the player`);
for (const name of notices) cpSync(join(player, name), join(out, name), { recursive: true });

using temp = mkdtempDisposableSync(join(tmpdir(), "aula-licenses-"));
const inputs = [
  ...(await bundleBare(join(temp.path, "run.js"))),
  ...(await bundleTypeScript(join(temp.path, "typescript.js"))),
];
await esbuild.stop();
writeFileSync(
  join(out, "npm-packages-LICENSES.txt"),
  inlinedPackages(join(root, "packages/aula-cli"), inputs)
    .map(({ name, license }) => `${"=".repeat(80)}\nPackage: ${name}\n${"=".repeat(80)}\n\n${license.trimEnd()}\n`)
    .join("\n"),
);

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
cpSync(join(root, "LICENSE"), join(out, "aula-LICENSE.txt"));
