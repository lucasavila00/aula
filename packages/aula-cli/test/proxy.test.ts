// The `aula` command of the npm package (src/proxy.ts) becomes the program of the package of this
// system, or says that this package is not there. Each test makes node_modules as npm does.
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const PROXY = fileURLToPath(new URL("../src/proxy.ts", import.meta.url));
const PROGRAM = `@beff/aula-cli-${process.platform}-${process.arch}`;

/** Writes a file that can be started, and its folder. */
async function write(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text, { mode: 0o755 });
}

/** A folder with the installed package, and with the package of this system when there is a `script` for its
 * program. PATH has another `aula`. */
async function installed(script: string | null | undefined) {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-proxy-"));
  const at = (...parts: string[]): string => path.join(temp.path, "node_modules", ...parts);
  const cli = at("@beff/aula-cli");
  await write(path.join(cli, "dist/proxy.js"), stripTypeScriptTypes(await fs.readFile(PROXY, "utf8")));
  const manifest = { type: "module", optionalDependencies: { [PROGRAM]: "1.2.3" } };
  await write(path.join(cli, "package.json"), JSON.stringify(manifest));
  await fs.mkdir(at(".bin"));
  await fs.symlink("../@beff/aula-cli/dist/proxy.js", at(".bin/aula"));
  if (script != null) {
    await write(at(PROGRAM, "package.json"), JSON.stringify({ name: PROGRAM, version: "1.2.3" }));
    await write(at(PROGRAM, "aula"), `#!/bin/sh\n${script}\n`);
  }
  await write(path.join(temp.path, "path/aula"), "#!/bin/sh\necho another aula\n");
  const PATH = [path.join(temp.path, "path"), path.dirname(process.execPath), "/usr/bin", "/bin"].join(path.delimiter);
  const start = (...args: string[]) => spawn(at(".bin/aula"), args, { cwd: temp.path, env: { PATH, ANSWER: "42" } });
  const run = async (args: string[], input: string) => {
    const child = start(...args);
    child.stdin.end(input);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    await once(child, "close");
    return { code: child.exitCode, stdout, stderr };
  };
  return { start, run, [Symbol.asyncDispose]: () => temp[Symbol.asyncDispose]() };
}

test("the program gets the arguments, the environment and stdin, and gives the output and the exit code", async () => {
  await using aula = await installed('for one in "$@"; do echo "<$one>"; done\necho "$ANSWER" >&2\ncat\nexit 7');
  expect(await aula.run(["check", "a b", "", "--json"], "the input")).toEqual({
    code: 7,
    stdout: "<check>\n<a b>\n<>\n<--json>\nthe input",
    stderr: "42\n",
  });
});

test("the program is the process of the command: it gets each signal", async () => {
  await using aula = await installed("trap 'echo stopped; exit 5' TERM\necho $$\nwhile :; do sleep 0.05; done");
  const child = aula.start("export");
  let stdout = "";
  child.stdout.on("data", (chunk: Buffer) => {
    if (stdout === "") child.kill("SIGTERM");
    stdout += chunk.toString();
  });
  await once(child, "close");
  expect(child.exitCode).toBe(5);
  expect(stdout).toBe(`${String(child.pid)}\nstopped\n`);
});

test("with no package of this system, the command says what to run and exits with 1", async () => {
  await using aula = await installed(null);
  expect(await aula.run(["install"], "")).toEqual({
    code: 1,
    stdout: "",
    stderr: `The program of aula is not installed: there is no package ${PROGRAM}.
It is an optional package of @beff/aula-cli. Run \`npm install --include=optional\`, then run your command again.
`,
  });
});
