// The `aula` command of the npm package (src/proxy.ts) becomes the program `aula-<version>` of PATH, or
// says where to get it. Each test makes the package folder and the link of node_modules/.bin, as npm does.
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const PROXY = fileURLToPath(new URL("../src/proxy.ts", import.meta.url));
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

/** A folder with the package at version 1.2.3, and a folder of PATH with `programs`: the script of each
 * one, by its name. */
async function installed(programs: Readonly<Record<string, string>>) {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-proxy-"));
  const at = (...parts: string[]): string => path.join(temp.path, ...parts);
  await fs.mkdir(at("package/dist"), { recursive: true });
  await fs.copyFile(PROXY, at("package/dist/proxy.ts"));
  await fs.chmod(at("package/dist/proxy.ts"), 0o755);
  const manifest = { type: "module", version: "1.2.3", aulaProgram: { commit: COMMIT } };
  await fs.writeFile(at("package/package.json"), JSON.stringify(manifest));
  await fs.symlink(at("package/dist/proxy.ts"), at("aula"));
  await fs.mkdir(at("path"));
  for (const [name, script] of Object.entries(programs)) {
    await fs.writeFile(at("path", name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }
  const PATH = [at("path"), path.dirname(process.execPath), "/usr/bin", "/bin"].join(path.delimiter);
  const start = (...args: string[]) => spawn(at("aula"), args, { cwd: temp.path, env: { PATH, ANSWER: "42" } });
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

const isCommit = `[ "$*" = --commit ] && echo ${COMMIT} && exit 0`;
const system = `${process.platform === "darwin" ? "macos" : process.platform}-${process.arch}`;
const text = `aula is a native program. Download it for your system from
https://github.com/lucasavila00/aula/releases/tag/v1.2.3
check its SHA-256, put it on PATH as \`aula-1.2.3\`, then run your command again.
The file for this system is aula-1.2.3-${system}.tar.gz. Its SHA-256 is in SHA256SUMS.
`;

test("the program gets the arguments, the environment and stdin, and gives the output and the exit code", async () => {
  await using aula = await installed({
    "aula-1.2.3": `${isCommit}\nfor one in "$@"; do echo "<$one>"; done\necho "$ANSWER" >&2\ncat\nexit 7`,
    "aula-1.2.4": "echo another version",
  });
  expect(await aula.run(["check", "a b", "", "--json"], "the input")).toEqual({
    code: 7,
    stdout: "<check>\n<a b>\n<>\n<--json>\nthe input",
    stderr: "42\n",
  });
});

test("the program is the process of the command: it gets each signal", async () => {
  await using aula = await installed({
    "aula-1.2.3": `${isCommit}\ntrap 'echo stopped; exit 5' TERM\necho $$\nwhile :; do sleep 0.05; done`,
  });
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

test("with no program of its version, the package says where it is and exits with 1", async () => {
  await using aula = await installed({ "aula-1.2.4": "echo another version" });
  expect(await aula.run(["install"], "")).toEqual({ code: 1, stdout: "", stderr: text });
});

test("a program of another commit is refused", async () => {
  await using aula = await installed({ "aula-1.2.3": "echo another" });
  expect(await aula.run(["check"], "")).toEqual({
    code: 1,
    stdout: "",
    stderr: `The aula-1.2.3 on PATH is the build of commit another, not of ${COMMIT}.\n${text}`,
  });
});
