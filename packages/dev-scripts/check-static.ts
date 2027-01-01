// `pnpm check:static`: the static checks of the repository: the formatting, the lint, the types,
// the docs and the dead code of the Rust and the TypeScript code. The git pre-push hook
// (.githooks/pre-push) runs this command. CI runs it in two jobs, so they cannot drift: `pnpm check:static rust`
// has only the Rust checks (the job `rust-lint`), and `pnpm check:static js` all the others (`lint`).
// Clippy and `cargo doc` need the files of the aula program (target/aula-files): its build.rs stops
// without them. No lint reads their bytes, so old files give the same result as new ones. Thus the Rust
// checks build them (`pnpm build:bare`) only when they are missing.
// The one test here is the boundary test: it takes seconds, and each change of code must pass it. The job `vitest` runs
// only the tests of the packages that a change affects.
// Every check runs, also after a failure. The summary names each failed check and its fix.
// The checks run in five groups at the same time; the checks of one group run one after the other:
// - the Rust checks that share the `target/` folder;
// - the READMEs of the crates;
// - the types and the boundary test;
// - the formatting, the method rule table and the lint;
// - DIY and the two runs of knip (knip.jsonc).
// Each group keeps the output of its checks and prints it when the group ends, so the output of two
// groups does not mix.
// Cargo never deletes the files of old builds. So, outside CI, the command ends with `cargo clean` when `target/` is
// larger than 30 GB. sccache keeps most of the compiled crates, and `pnpm build:aula` makes the aula program again.
// The root is the current folder (`pnpm` runs scripts in the folder of the package.json). The
// Rust checks run only when the root has a Cargo.toml.
// The types, the lint, knip and the aula program read the engine component (`pnpm install`
// or `pnpm build:engine` makes them). Without them, these checks would report false errors: outside
// CI they are skipped, with a message. In CI the setup always makes the components.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { COMPONENTS } from "./components.ts";

type Command = { command: string; args: string[]; cwd: string; env?: Record<string, string> | null | undefined };
type Check = { name: string; fix: string; commands: Command[]; components?: true | null | undefined };

const root = process.cwd();
const hasCargo = existsSync(path.join(root, "Cargo.toml"));
const BOUNDARY_TEST = "packages/dev-scripts/test/boundary.test.ts";
const hasBoundaryTest = existsSync(path.join(root, BOUNDARY_TEST));
const hasRuleTable = existsSync(path.join(root, "packages/aula-method/scripts/rule-table.ts"));
const missing =
  hasCargo &&
  COMPONENTS.map((folder) => path.join(root, folder)).some(
    (folder) => !existsSync(folder) || readdirSync(folder).length === 0,
  );
const skipComponents = missing && (process.env["CI"] ?? "") === "";
const pnpm = (script: string): Command => ({ command: "pnpm", args: ["--silent", script], cwd: root });
// Clippy and rustdoc link nothing, so they use the target of the machine and need no library of V8.
const rustEnv = hasCargo ? { RUSTY_V8_SKIP_DOWNLOAD: "1" } : {};
const cargo = (...args: string[]): Command => ({ command: "cargo", args, cwd: root, env: rustEnv });

/** `build:bare` writes this package.json last, so the files are complete when it exists. */
const programFiles: Check[] = existsSync(path.join(root, "target/aula-files/package.json"))
  ? []
  : [
      {
        name: "files of the aula program",
        fix: "the errors above (pnpm build:bare)",
        commands: [pnpm("build:bare")],
        components: true,
      },
    ];

const rust: Check[] = hasCargo
  ? [
      { name: "cargo fmt", fix: "cargo fmt --all", commands: [cargo("fmt", "--all", "--check")] },
      ...programFiles,
      {
        name: "cargo clippy",
        fix: "the errors above (cargo clippy --workspace --all-targets)",
        commands: [cargo("clippy", "--workspace", "--all-targets", "--locked", "--", "-D", "warnings")],
        components: true,
      },
      {
        name: "cargo doc",
        fix: "the errors above (cargo doc --workspace --no-deps)",
        commands: [
          {
            ...cargo("doc", "--workspace", "--no-deps", "--locked"),
            env: { ...rustEnv, RUSTDOCFLAGS: "-D warnings" },
          },
        ],
        components: true,
      },
      { name: "cargo shear", fix: "cargo shear --fix", commands: [cargo("shear")] },
    ]
  : [];

const readmes: Check[] = hasCargo
  ? [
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

const format: Check = { name: "format", fix: "pnpm format", commands: [pnpm("format:check")] };
const typecheck: Check = {
  name: "typecheck",
  fix: "the errors above (pnpm typecheck)",
  commands: [pnpm("typecheck")],
  components: true,
};
const lint: Check = { name: "lint", fix: "the errors above (pnpm lint)", commands: [pnpm("lint")], components: true };
const diy: Check = { name: "DIY", fix: "the errors above (pnpm diy:check)", commands: [pnpm("diy:check")] };
const knip: Check = {
  name: "knip",
  fix: "delete the unused code above (pnpm knip)",
  commands: [pnpm("knip")],
  components: true,
};
/** An export that only tests, stories or scripts of a developer use (knip.jsonc). */
const productExports: Check = {
  name: "exports with a user",
  fix: `no code of the product uses the exports above outside their file (pnpm knip:product). Delete each one that nothing else uses, with its tests. Remove the word "export" when only its own file uses it: a test then checks it through what the product uses. Move code that only tests need to the folder test/, behind the entry "./test" of the package when another package needs it`,
  commands: [pnpm("knip:product")],
  components: true,
};
/** What each crate and package can import (imports.ts), and the other rules of the structure. */
const boundary: Check[] = hasBoundaryTest
  ? [
      {
        name: "boundary test",
        fix: `the errors above (pnpm exec vitest run ${BOUNDARY_TEST})`,
        commands: [{ command: "pnpm", args: ["exec", "vitest", "run", BOUNDARY_TEST], cwd: root }],
        components: true,
      },
    ]
  : [];
/** The order of the summary. */
const checks: Check[] = [
  format,
  ...rust,
  ...readmes,
  ...methodRuleTable,
  typecheck,
  ...boundary,
  lint,
  diy,
  knip,
  productExports,
];
const rustGroups: Check[][] = [rust, readmes];
const jsGroups: Check[][] = [
  [typecheck, ...boundary],
  [format, ...methodRuleTable, lint],
  [diy, knip, productExports],
];
const part = process.argv[2] ?? "all";
const groups = { all: [...rustGroups, ...jsGroups], rust: rustGroups, js: jsGroups }[part];
if (groups == null) throw new Error("usage: pnpm check:static [rust | js]");

/** The result of `command`: null when it passed, else why it failed. Its output goes to `out`. */
function run({ command, args, cwd, env }: Command, out: Buffer[]): Promise<string | null | undefined> {
  const where = cwd === root ? "" : ` in ${path.relative(root, cwd)}`;
  const failed = (why: string): string => `${command} ${args.join(" ")}${where}: ${why}`;
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => out.push(chunk));
    child.on("error", (error) => resolve(failed(error.message)));
    child.on("close", (status, signal) => resolve(status === 0 ? null : failed(`exit ${String(status ?? signal)}`)));
  });
}

const results = new Map<Check, string>();
const failures = new Map<Check, string>();
const skipped: string[] = [];
await Promise.all(
  groups.map(async (group) => {
    const out: Buffer[] = [];
    for (const check of group) {
      if (skipComponents && check.components === true) {
        results.set(check, `SKIP  ${check.name}`);
        skipped.push(check.name);
        continue;
      }
      out.push(Buffer.from(`\n== ${check.name}\n`));
      const start = performance.now();
      let why: string | null | undefined = null;
      for (const command of check.commands) {
        why = await run(command, out);
        if (why != null) break;
      }
      const seconds = ((performance.now() - start) / 1000).toFixed(1);
      results.set(check, `${why == null ? "pass" : "FAIL"}  ${check.name} (${seconds}s)`);
      if (why != null) failures.set(check, `  ${check.name}: ${why}\n    fix: ${check.fix}`);
    }
    process.stdout.write(Buffer.concat(out));
  }),
);
const inOrder = (map: Map<Check, string>): string[] => checks.flatMap((check) => map.get(check) ?? []);
console.log(`\n== Summary\n${inOrder(results).join("\n")}`);
if (skipped.length > 0) {
  console.error(
    `\nSkipped (${skipped.join(", ")}): the components are not in ${COMPONENTS.join(" and ")}. Run pnpm build:engine, then run pnpm check:static again.`,
  );
}
if (failures.size > 0) console.error(`\nThese checks failed:\n${inOrder(failures).join("\n")}`);
process.exitCode = failures.size > 0 ? 1 : 0;

const MAX_TARGET_GB = 30;
const target = path.join(root, "target");
if (hasCargo && (process.env["CI"] ?? "") === "" && existsSync(target)) {
  const gb = Number.parseInt(spawnSync("du", ["-sk", target], { encoding: "utf8" }).stdout, 10) / 1e6;
  if (gb > MAX_TARGET_GB) {
    // `cargo clean` does not wait for a build. Each compiler, linker and test of this folder has its path in its command.
    // The daemon of aula and its TypeScript stay open between commands: they do not count.
    const running = spawnSync("ps", ["-axww", "-o", "command="], { encoding: "utf8", maxBuffer: 2 ** 28 }).stdout;
    const inUse = running
      .split("\n")
      .filter((line) => !line.startsWith(`${target}/aula daemon `) && !line.startsWith(`${target}/typescript/`))
      .some((line) => line.includes(`${target}/`));
    console.log(`\ntarget/ has ${gb.toFixed(0)} GB of build files.`);
    if (inUse) console.log("A program uses it now: the next check deletes it.");
    else {
      spawnSync("cargo", ["clean"], { cwd: root, stdio: "inherit" });
      console.log("Run pnpm build:aula to make the aula program again.");
    }
  }
}
