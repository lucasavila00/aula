// `pnpm check:static`: the static checks of the repository: the formatting, the lint, the types,
// the docs and the dead code of the Rust and the TypeScript code. CI's lint job and the git
// pre-push hook (.githooks/pre-push) run this same command, so they cannot drift. It runs no
// tests and no builds.
// Every check runs, also after a failure. The summary names each failed check and its fix.
// The root is the current folder (`pnpm` runs scripts in the folder of the package.json). The
// Rust checks run only when the root has a Cargo.toml.
// The types, the lint and knip read the engine and renderer components (`pnpm install` or
// `pnpm build:engine` makes them). Without them, these checks would report false errors: outside
// CI they are skipped, with a message. In CI the setup always makes the components.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { cargoEnv } from "../aula-engine/scripts/cargo-env.ts";
import { COMPONENT_OUTPUTS } from "../aula-engine/scripts/components.ts";

type Command = { command: string; args: string[]; cwd: string; env?: Record<string, string> | null | undefined };
type Check = { name: string; fix: string; commands: Command[]; components?: true | null | undefined };

const root = process.cwd();
const hasCargo = existsSync(path.join(root, "Cargo.toml"));
const hasRuleTable = existsSync(path.join(root, "packages/aula-method/scripts/rule-table.ts"));
const missing = hasCargo
  ? Object.values(COMPONENT_OUTPUTS).filter((folder) => {
      const full = path.join(root, folder);
      return !existsSync(full) || readdirSync(full).length === 0;
    })
  : [];
const skipComponents = missing.length > 0 && (process.env["CI"] ?? "") === "";
const pnpm = (script: string): Command => ({ command: "pnpm", args: ["--silent", script], cwd: root });
const rustEnv = hasCargo ? cargoEnv(root, process.env) : {};
const cargo = (...args: string[]): Command => ({ command: "cargo", args, cwd: root, env: rustEnv });

const rust: Check[] = hasCargo
  ? [
      { name: "cargo fmt", fix: "cargo fmt --all", commands: [cargo("fmt", "--all", "--check")] },
      {
        name: "cargo clippy",
        fix: "the errors above (cargo clippy --workspace --all-targets)",
        commands: [cargo("clippy", "--workspace", "--all-targets", "--locked", "--", "-D", "warnings")],
      },
      {
        name: "cargo doc",
        fix: "the errors above (cargo doc --workspace --no-deps)",
        commands: [
          { ...cargo("doc", "--workspace", "--no-deps", "--locked"), env: { ...rustEnv, RUSTDOCFLAGS: "-D warnings" } },
        ],
      },
      { name: "cargo shear", fix: "cargo shear --fix", commands: [cargo("shear")] },
      // Each crate's README.md is made from its crate doc.
      {
        name: "crate READMEs",
        fix: "cargo rdme, in the folder of the crate",
        commands: readdirSync(path.join(root, "crates"), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => ({
            command: "cargo",
            args: ["rdme", "--check"],
            cwd: path.join(root, "crates", entry.name),
          })),
      },
    ]
  : [];

const methodRuleTable: Check[] = hasRuleTable
  ? [
      {
        name: "method rule table",
        fix: "node packages/aula-method/scripts/rule-table.ts",
        commands: [{ command: "node", args: ["packages/aula-method/scripts/rule-table.ts", "--check"], cwd: root }],
      },
    ]
  : [];

const checks: Check[] = [
  { name: "format", fix: "pnpm format", commands: [pnpm("format:check")] },
  ...rust,
  ...methodRuleTable,
  { name: "typecheck", fix: "the errors above (pnpm typecheck)", commands: [pnpm("typecheck")], components: true },
  { name: "lint", fix: "the errors above (pnpm lint)", commands: [pnpm("lint")], components: true },
  { name: "DIY", fix: "the errors above (pnpm diy:check)", commands: [pnpm("diy:check")] },
  { name: "knip", fix: "delete the unused code above (pnpm knip)", commands: [pnpm("knip")], components: true },
];

const results: string[] = [];
const failures: string[] = [];
const skipped: string[] = [];
for (const check of checks) {
  if (skipComponents && check.components === true) {
    results.push(`SKIP  ${check.name}`);
    skipped.push(check.name);
    continue;
  }
  console.log(`\n== ${check.name}`);
  const start = performance.now();
  let why = "";
  for (const { command, args, cwd, env } of check.commands) {
    const run = spawnSync(command, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
    if (run.status !== 0) {
      const where = cwd === root ? "" : ` in ${path.relative(root, cwd)}`;
      why = `${command} ${args.join(" ")}${where}: ${run.error == null ? `exit ${String(run.status ?? run.signal)}` : run.error.message}`;
      break;
    }
  }
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  results.push(`${why === "" ? "pass" : "FAIL"}  ${check.name} (${seconds}s)`);
  if (why !== "") failures.push(`  ${check.name}: ${why}\n    fix: ${check.fix}`);
}
console.log(`\n== Summary\n${results.join("\n")}`);
if (skipped.length > 0) {
  console.error(
    `\nSkipped (${skipped.join(", ")}): the components are not in ${missing.join(", ")}. Run pnpm build:engine, then run pnpm check:static again.`,
  );
}
if (failures.length > 0) console.error(`\nThese checks failed:\n${failures.join("\n")}`);
process.exitCode = failures.length > 0 ? 1 : 0;
