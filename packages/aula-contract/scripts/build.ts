// Writes src/generated/ (`pnpm build:engine` and the `prepare` of this package run it): the types that two Rust crates print,
// and the validators that Beff makes of them (src/parsers.ts).
// - crates/aula-contract gives contract.ts;
// - crates/aula-cloud-contract gives cloud-contract.txt. It is text here: that module imports the validators that
//   aula-cloud-client makes of it, so that package copies it into its own folder.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PACKAGE = join(import.meta.dirname, "..");
const GENERATED = join(PACKAGE, "src/generated");

/** What the native program of the crate `crate` prints. */
const printed = (crate: string): string =>
  execFileSync("cargo", ["run", "--release", "--locked", "--quiet", "-p", crate, "--bin", crate], {
    cwd: PACKAGE,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

const contract = printed("aula-contract");
const cloudContract = printed("aula-cloud-contract");
rmSync(GENERATED, { recursive: true, force: true });
mkdirSync(GENERATED, { recursive: true });
writeFileSync(join(GENERATED, "contract.ts"), contract);
writeFileSync(join(GENERATED, "cloud-contract.txt"), cloudContract);
execFileSync("pnpm", ["exec", "beff", "-p", "beff.json"], { cwd: PACKAGE, stdio: "inherit" });
