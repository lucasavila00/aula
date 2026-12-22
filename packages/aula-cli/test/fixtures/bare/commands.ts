// The two ways to run a command of aula, for the tests that compare them: `run(args, host)` in a bare
// V8 context (host.ts), and the Node CLI.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import * as consumers from "node:stream/consumers";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const CLI = fileURLToPath(new URL("../../../src/cli.ts", import.meta.url));
const HOST = fileURLToPath(new URL("host.ts", import.meta.url));

/** The result of a command. */
export interface Ran {
  code: number | null | undefined;
  stdout: string;
  stderr: string;
  /** The SHA-256 of each file that it wrote, by its path. */
  files: Record<string, string>;
}

/** Makes the repository of two-columns in `folder`; `broken` has one say with no text. */
export async function repositoryIn(folder: string, broken: boolean): Promise<string> {
  await fs.cp(path.join(ROOT, "fixtures/two-columns"), folder, { recursive: true });
  await fs.mkdir(path.join(folder, "node_modules"));
  await fs.symlink(path.join(ROOT, "examples/example-kit"), path.join(folder, "node_modules/example-kit"));
  await fs.writeFile(
    path.join(folder, "aula.json"),
    JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
  );
  await fs.writeFile(path.join(folder, "theme.ts"), "export default {};\n");
  if (broken) {
    const chapter = path.join(folder, "a-bank-in-two-columns.ts");
    const text = await fs.readFile(chapter, "utf8");
    await fs.writeFile(chapter, text.replace("say`it owes deposits.`", "say``"));
  }
  return folder;
}

/** The files under `folder`. The times of the metadata of a build are not compared. */
async function filesOf(folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for await (const file of fs.glob("**/*", { cwd: folder, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const at = path.join(file.parentPath, file.name);
    let bytes: Uint8Array | string = await fs.readFile(at);
    if (file.name === "aula-build.json") bytes = String(bytes).replace(/"times":\{[^}]*\}/, "");
    found[path.relative(folder, at)] = createHash("sha256").update(bytes).digest("hex");
  }
  return found;
}

/** Runs `node <args>` in `cwd` with `input` on its stdin. It writes its files in `out`, which is not kept. */
async function ran(
  args: readonly string[],
  cwd: string,
  out: string,
  input: string,
  env: Record<string, string>,
): Promise<Ran> {
  await fs.mkdir(out);
  const child = spawn("node", args, { cwd, env: { ...process.env, ...env } });
  child.stdin.end(input);
  const closed = Promise.withResolvers<number | null | undefined>();
  child.on("close", closed.resolve);
  const [stdout, stderr, code] = await Promise.all([
    consumers.text(child.stdout),
    consumers.text(child.stderr),
    closed.promise,
  ]);
  const files = await filesOf(out);
  await fs.rm(out, { recursive: true });
  return { code, stdout, stderr, files };
}

/** The arguments of `node` that run `aula <args>` with the Node CLI. */
export const nodeCommand = (args: readonly string[]): string[] => [CLI, ...args];

/** The arguments of `node` that run `aula <args>` in a bare V8 context with the package `release`. */
export const bareCommand = (release: string, args: readonly string[]): string[] => [
  "--no-warnings",
  "--experimental-vm-modules",
  HOST,
  release,
  ...args,
];

/** Runs `aula <args>` with the Node CLI. */
export const inNode = (
  args: readonly string[],
  cwd: string,
  out: string,
  input: string,
  env: Record<string, string>,
): Promise<Ran> => ran(nodeCommand(args), cwd, out, input, env);

/** Runs `aula <args>` in a bare V8 context with the package `release` (scripts/build-bare.ts). */
export const inBare = (
  release: string,
  args: readonly string[],
  cwd: string,
  out: string,
  input: string,
  env: Record<string, string>,
): Promise<Ran> => ran(bareCommand(release, args), cwd, out, input, env);
