// Writes src/generated/ (`pnpm build:engine` and the `prepare` of this package run it): the types that the program of
// crates/aula-contract prints (contract.ts), and the validators that Beff makes of them (src/parsers.ts).
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PACKAGE = join(import.meta.dirname, "..");
const GENERATED = join(PACKAGE, "src/generated");

const contract = execFileSync(
  "cargo",
  ["run", "--release", "--locked", "--quiet", "-p", "aula-contract", "--bin", "aula-contract"],
  { cwd: PACKAGE, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
);
rmSync(GENERATED, { recursive: true, force: true });
mkdirSync(GENERATED, { recursive: true });
writeFileSync(join(GENERATED, "contract.ts"), contract);
execFileSync("pnpm", ["exec", "beff", "-p", "beff.json"], { cwd: PACKAGE, stdio: "inherit" });
