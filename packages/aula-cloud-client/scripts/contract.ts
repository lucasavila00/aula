// Writes src/generated/ (the first part of `prepare`, which `pnpm build:engine` runs too), all of it from Rust:
// - contract.ts: the types of the pages and the actions, which the program of crates/aula-cloud-contract prints;
// - test-data/: the answers of the server that the stories of aula-storybook show, which the tests of crates/aula-cloud-bff
//   write. Cargo tells the folder of the crate.
// The parsers that Beff makes of contract.ts are not here: `build:parsers` writes them, and it needs no cargo. CI takes this
// folder from a cache (packages/dev-scripts/components.ts).
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const PACKAGE = join(import.meta.dirname, "..");
const GENERATED = join(PACKAGE, "src/generated");

/** What `cargo` prints with the arguments `args`. */
const cargo = (...args: string[]): string =>
  execFileSync("cargo", args, {
    cwd: PACKAGE,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "inherit"],
  });

/** The folder of the crate `name`. */
function crateFolder(name: string): string {
  const { packages }: { packages: { name: string; manifest_path: string }[] } = JSON.parse(
    cargo("metadata", "--format-version", "1", "--locked", "--no-deps"),
  );
  const crate = packages.find((one) => one.name === name);
  if (crate == null) throw new Error(`the workspace has no crate ${name}`);
  return dirname(crate.manifest_path);
}

const CONTRACT = "aula-cloud-contract";
const contract = cargo("run", "--release", "--locked", "--quiet", "-p", CONTRACT, "--bin", CONTRACT);
const testData = join(crateFolder("aula-cloud-bff"), "src/pages/tests/storybook");
rmSync(GENERATED, { recursive: true, force: true });
mkdirSync(GENERATED, { recursive: true });
writeFileSync(join(GENERATED, "contract.ts"), contract);
cpSync(testData, join(GENERATED, "test-data"), { recursive: true });
