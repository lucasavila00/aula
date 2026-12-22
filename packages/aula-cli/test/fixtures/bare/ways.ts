// The two ways to run a command of aula, for the tests that compare them: a host of `run(args, host)`, and
// the Node CLI. The host is a command: `<host> <arg> …` is `aula <arg> …`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as consumers from "node:stream/consumers";
import { fileURLToPath } from "node:url";

import { assetCache } from "aula-voice/node";

import { decodePng, diff } from "../../png.ts";

/** A program and its first arguments. */
export type Command = readonly [string, ...string[]];

export const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const HOST = fileURLToPath(new URL("host.ts", import.meta.url));

/** The Node CLI. */
export const NODE_CLI: Command = [process.execPath, fileURLToPath(new URL("../../../src/cli.ts", import.meta.url))];

/** The host in Node, with the package in the folder `release` (scripts/build-bare.ts). */
export const nodeHost = (release: string): Command => [
  process.execPath,
  "--no-warnings",
  "--experimental-vm-modules",
  HOST,
  release,
];

/** The environment of a host: `PATH` is a folder that is not there, so the host finds no Node. */
export const NO_PROGRAMS = { PATH: "/nonexistent" };

/** The largest difference of a channel of a pixel (of 255) between two renderers that draw the same. The
 * native one uses the vector instructions of the CPU, which can round in another way than WebAssembly.
 * The largest that we measured is 1, on x86-64. */
export const ROUNDING = 2;

/** The result of a command. */
export interface Ran {
  code: number | null | undefined;
  stdout: string;
  stderr: string;
  /** Each file that it wrote, by its path. */
  files: Map<string, Buffer>;
}

/** Makes the repository of two-columns in `folder`. The chapter of `broken` has one say with no text, and
 * the chapter of `undrawable` has a picture file that ends too early. */
export async function repositoryIn(folder: string, kind: "good" | "broken" | "undrawable"): Promise<string> {
  await fs.cp(path.join(ROOT, "fixtures/two-columns"), folder, { recursive: true });
  await fs.mkdir(path.join(folder, "node_modules"));
  await fs.symlink(path.join(ROOT, "examples/example-kit"), path.join(folder, "node_modules/example-kit"));
  await fs.writeFile(
    path.join(folder, "aula.json"),
    JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
  );
  await fs.writeFile(path.join(folder, "theme.ts"), "export default {};\n");
  const chapter = path.join(folder, "a-bank-in-two-columns.ts");
  const text = await fs.readFile(chapter, "utf8");
  if (kind === "broken") await fs.writeFile(chapter, text.replace("say`it owes deposits.`", "say``"));
  if (kind === "undrawable") {
    const photo = await fs.readFile(path.join(ROOT, "fixtures/image-scene/pictures/photo.png"));
    await fs.writeFile(path.join(folder, "photo.png"), photo.subarray(0, photo.length / 2));
    const drawn = text.replace("s.add(sheet);", "s.add(sheet, m.Image(photo, { height: 1 }));");
    await fs.writeFile(chapter, `import photo from "./photo.png";\n${drawn}`);
  }
  return folder;
}

/** The files under `folder`. The times of the metadata of a build are not compared. */
async function filesOf(folder: string): Promise<Map<string, Buffer>> {
  const found = new Map<string, Buffer>();
  for await (const file of fs.glob("**/*", { cwd: folder, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const at = path.join(file.parentPath, file.name);
    let bytes = await fs.readFile(at);
    if (file.name === "aula-build.json") bytes = Buffer.from(String(bytes).replace(/"times":\{[^}]*\}/, ""));
    found.set(path.relative(folder, at), bytes);
  }
  return found;
}

/** Compares the files `actual` of the command `name` with the files `expected` of the Node CLI. */
export function compareFiles(name: string, actual: Map<string, Buffer>, expected: Map<string, Buffer>): void {
  assert.deepEqual([...actual.keys()].toSorted(), [...expected.keys()].toSorted(), `the files of ${name}`);
  for (const [file, bytes] of expected) {
    const own = actual.get(file);
    if (own == null || own.equals(bytes)) continue;
    assert.ok(file.endsWith(".png"), `${file} of ${name} has other bytes`);
    const [drawn, wanted] = [decodePng(own), decodePng(bytes)];
    assert.deepEqual([drawn.width, drawn.height], [wanted.width, wanted.height], `the size of ${file} of ${name}`);
    assert.equal(diff(drawn, wanted, ROUNDING).count, 0, `the other pixels of ${file} of ${name}`);
  }
}

/** Makes the asset cache `folder` for a host: the files that the Node CLI put in its own cache, and no kept
 * cue times, so the host times the cues itself. */
export async function linkCache(folder: string): Promise<void> {
  const cache = assetCache(process.env, os.homedir());
  await fs.mkdir(folder);
  for (const name of await fs.readdir(cache)) {
    if (name !== "cues") await fs.symlink(path.join(cache, name), path.join(folder, name));
  }
}

/** Runs `<command> <args>` in `cwd` with `input` on its stdin. It writes its files in `out`, which is not
 * there before the call and after it. */
export async function ran(
  [program, ...given]: Command,
  args: readonly string[],
  { cwd, out, input, env }: { cwd: string; out: string; input: string; env: Readonly<Record<string, string>> },
): Promise<Ran> {
  await fs.mkdir(out);
  const child = spawn(program, [...given, ...args], { cwd, env: { ...process.env, ...env } });
  child.stdin.on("error", () => undefined);
  child.stdin.end(input);
  const [stdout, stderr, [code]] = await Promise.all([
    consumers.text(child.stdout),
    consumers.text(child.stderr),
    once(child, "close"),
  ]);
  const files = await filesOf(out);
  await fs.rm(out, { recursive: true });
  return { code, stdout, stderr, files };
}

/** Compares what the command `name` gave on a host with what it gave in the Node CLI. */
export function compareRan(name: string, actual: Ran, expected: Ran): void {
  assert.deepEqual({ name, ...actual, files: null }, { name, ...expected, files: null });
  compareFiles(name, actual.files, expected.files);
}
