// The commands of aula with no Node (`run(args, host)`) are the commands of the Node CLI: this runs each
// command line on a host and in Node, and compares stdout, stderr, the exit code and the files: the
// pictures by their pixels, and each other file by its bytes. The host
// is a program: `<host> <package> <arg> …` is `aula <arg> …`. bare.test.ts gives the host in Node
// (host.ts), and the tests of crates/aula-build give theirs: `node commands.ts <host>`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { assetCache } from "aula-voice/node";

import { writeBare } from "../../../scripts/build-bare.ts";
import { decodePng, diff } from "../../png.ts";

/** A program and its first arguments. */
type Command = readonly [string, ...string[]];

const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const CLI = fileURLToPath(new URL("../../../src/cli.ts", import.meta.url));

/** The largest difference of a channel of a pixel (of 255) between two renderers that draw the same. The
 * native one uses the vector instructions of the CPU, which can round in another way than WebAssembly.
 * The largest that we measured is 1, on x86-64. */
const ROUNDING = 2;

/** The result of a command. */
interface Ran {
  code: number | null | undefined;
  stdout: string;
  stderr: string;
  /** Each file that it wrote, by its path. */
  files: Map<string, Buffer>;
}

/** Makes the repository of two-columns in `folder`. The chapter of `broken` has one say with no text, and
 * the chapter of `undrawable` has a picture file that ends too early. */
async function repositoryIn(folder: string, kind: "good" | "broken" | "undrawable"): Promise<string> {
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
function compareFiles(name: string, actual: Map<string, Buffer>, expected: Map<string, Buffer>): void {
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

/** Compares the commands on `host` with those of the Node CLI. It throws at the first difference. */
export async function compareCommands(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const at = (name: string): string => path.join(work.path, name);
  const good = await repositoryIn(at("good"), "good");
  const broken = await repositoryIn(at("broken"), "broken");
  const undrawable = await repositoryIn(at("undrawable"), "undrawable");
  await writeBare(at("package"));
  const out = at("out");

  const ran = async (
    [program, ...given]: Command,
    cwd: string,
    input: string,
    env: Record<string, string>,
  ): Promise<Ran> => {
    await fs.mkdir(out);
    const { status, stdout, stderr } = spawnSync(program, given, {
      cwd,
      input,
      encoding: "utf8",
      env: { ...process.env, ...env },
    });
    const files = await filesOf(out);
    await fs.rm(out, { recursive: true });
    return { code: status, stdout, stderr, files };
  };
  const inNode = (args: readonly string[], cwd: string, input: string) =>
    ran([process.execPath, CLI, ...args], cwd, input, {});
  const inBare = (args: readonly string[], cwd: string, input: string) =>
    ran([...host, at("package"), ...args], cwd, input, {
      AULA_CACHE: at("cache"),
    });

  // The first command of the CLI puts the files of the voice in the asset cache.
  await inNode(["check"], good, "");
  // The isolate has the same files, and no kept cue times: it times the cues itself.
  const cache = assetCache(process.env, os.homedir());
  await fs.mkdir(at("cache"));
  for (const name of await fs.readdir(cache)) {
    if (name !== "cues") await fs.symlink(path.join(cache, name), path.join(at("cache"), name));
  }
  const snapshot = at("snapshot.json");
  await inNode(["check", "--snapshot", snapshot], good, "");

  const site = ["--json-metadata", path.join(out, "aula-build.json"), "--thumbnails", path.join(out, "thumbnails")];
  const cases: { args: string[]; cwd: string; input?: string | null | undefined; code: number; files: number }[] = [
    { args: [], cwd: good, code: 1, files: 0 },
    { args: ["--version"], cwd: good, code: 0, files: 0 },
    { args: ["check", "--help"], cwd: good, code: 0, files: 0 },
    { args: ["check", "--snapshot", path.join(out, "snapshot.json")], cwd: good, code: 0, files: 1 },
    { args: ["check"], cwd: broken, code: 1, files: 0 },
    { args: ["check", "--video", "none", "--json"], cwd: good, code: 1, files: 0 },
    { args: ["timeline"], cwd: good, code: 0, files: 0 },
    { args: ["preview", out], cwd: good, code: 0, files: 40 },
    { args: ["preview", out, "1"], cwd: undrawable, code: 1, files: 0 },
    { args: ["diff", snapshot], cwd: good, code: 0, files: 0 },
    { args: ["diff", at("none.json")], cwd: good, code: 1, files: 0 },
    { args: ["build", path.join(out, "site"), ...site], cwd: good, code: 0, files: 80 },
    { args: ["build", path.join(out, "site"), ...site], cwd: broken, code: 0, files: 1 },
    {
      args: ["tokens", "--language", "en"],
      cwd: good,
      input: '{"id":"a","text":"It costs $3.50."}\n',
      code: 0,
      files: 0,
    },
  ];
  for (const { args, cwd, input, code, files } of cases) {
    const name = `aula ${args.join(" ")}`;
    const expected = await inNode(args, cwd, input ?? "");
    assert.equal(expected.code, code, `the exit code of ${name}`);
    assert.ok(expected.files.size >= files, `the number of files of ${name}`);
    const actual = await inBare(args, cwd, input ?? "");
    assert.deepEqual({ name, ...actual, files: null }, { name, ...expected, files: null });
    compareFiles(name, actual.files, expected.files);
  }

  assert.deepEqual(await inBare(["check", "--nope"], good, ""), {
    code: 1,
    stdout: "",
    stderr: "error[wrong-argument]: unknown option --nope\nfix: run `aula check --help`\n",
    files: new Map(),
  });
  const exported = await inBare(["export", path.join(out, "a.mp4")], good, "");
  assert.equal(exported.code, 1);
  assert.match(exported.stderr, /aula export does not run in this aula yet/);
  assert.equal(exported.files.size, 0);
}

if (import.meta.main) {
  const [host] = process.argv.slice(2);
  if (host == null) throw new Error("usage: node commands.ts <host>");
  await compareCommands([host]);
  console.log("each command gives the output, the files and the exit code of the Node CLI");
}
