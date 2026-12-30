// Writes src/generated/ (`pnpm build:engine` and the `prepare` of this package run it): the types that two Rust crates print,
// the validators that Beff makes of them (src/parsers.ts), and test data.
// - crates/aula-contract gives contract.ts;
// - crates/aula-cloud-contract gives cloud-contract.txt. It is text here: that module imports the validators that
//   aula-cloud-client makes of it, so that package copies it into its own folder;
// - the tests of crates/aula-cloud-bff give test-data/: the answers of the server that the stories of aula-storybook show.
//   Cargo tells the folder of the crate.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const PACKAGE = join(import.meta.dirname, "..");
const GENERATED = join(PACKAGE, "src/generated");

/** What the native program of the crate `crate` prints. */
const printed = (crate: string): string =>
  execFileSync("cargo", ["run", "--release", "--locked", "--quiet", "-p", crate, "--bin", crate], {
    cwd: PACKAGE,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

/** The folder of the crate `name`. */
function crateFolder(name: string): string {
  const args = ["metadata", "--format-version", "1", "--locked", "--no-deps"];
  const { packages }: { packages: { name: string; manifest_path: string }[] } = JSON.parse(
    execFileSync("cargo", args, { cwd: PACKAGE, encoding: "utf8", maxBuffer: 1 << 28 }),
  );
  const crate = packages.find((one) => one.name === name);
  if (crate == null) throw new Error(`the workspace has no crate ${name}`);
  return dirname(crate.manifest_path);
}

const contract = printed("aula-contract");
const cloudContract = printed("aula-cloud-contract");
rmSync(GENERATED, { recursive: true, force: true });
mkdirSync(GENERATED, { recursive: true });
writeFileSync(join(GENERATED, "contract.ts"), contract);
writeFileSync(join(GENERATED, "cloud-contract.txt"), cloudContract);
cpSync(join(crateFolder("aula-cloud-bff"), "src/pages/tests/storybook"), join(GENERATED, "test-data"), {
  recursive: true,
});
execFileSync("pnpm", ["exec", "beff", "-p", "beff.json"], { cwd: PACKAGE, stdio: "inherit" });
