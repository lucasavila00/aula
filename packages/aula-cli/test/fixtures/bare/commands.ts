// The commands of aula with no Node (`run(args, host)`) are the commands of the Node CLI: this runs each
// command line on a host and in Node, and compares stdout, stderr, the exit code and the files: the
// pictures by their pixels, and each other file by its bytes. bare.test.ts gives the host in Node
// (host.ts), and the tests of crates/aula-cli give the aula program: `node commands.ts <program>`.
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { assetCache } from "aula-voice/node";

import { type Command, NODE_CLI } from "../../program.ts";
import { compareRan, NO_PROGRAMS, ran, repositoryIn } from "./ways.ts";

const CLI_PACKAGE = new URL("../../../package.json", import.meta.url);

/** Compares the commands on `host` with those of the Node CLI. It throws at the first difference. */
export async function compareCommands(host: Command): Promise<void> {
  await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
  const at = (name: string): string => path.join(work.path, name);
  const good = await repositoryIn(at("good"), "good");
  const broken = await repositoryIn(at("broken"), "broken");
  const undrawable = await repositoryIn(at("undrawable"), "undrawable");
  const out = at("out");

  const inNode = (args: readonly string[], cwd: string, input: string) =>
    ran(NODE_CLI, args, { cwd, out, input, env: {} });
  const inBare = (args: readonly string[], cwd: string, input: string) =>
    ran(host, args, { cwd, out, input, env: { AULA_CACHE: at("cache"), ...NO_PROGRAMS } });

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
    compareRan(name, await inBare(args, cwd, input ?? ""), expected);
  }

  // An install that is out of date: its cache file has a newer version.
  const install = path.join(good, "node_modules");
  const { version }: { version: string } = JSON.parse(await fs.readFile(CLI_PACKAGE, "utf8"));
  await fs.mkdir(path.join(install, "@beff/aula"), { recursive: true });
  await fs.writeFile(path.join(install, "@beff/aula/package.json"), JSON.stringify({ version }));
  await fs.mkdir(path.join(install, ".cache/aula"), { recursive: true });
  await fs.writeFile(
    path.join(install, ".cache/aula/update.json"),
    JSON.stringify({ checked: Date.now(), latest: "999.0.0" }),
  );
  const none = ["check", "--video", "none"];
  const outdated = await inNode(none, good, "");
  assert.match(outdated.stderr, /\naula \S+ is out of date: 999\.0\.0 is the latest\..*\n$/s);
  compareRan("an install that is out of date", await inBare(none, good, ""), outdated);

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
  if (host == null) throw new Error("usage: node commands.ts <program>");
  await compareCommands([host]);
  console.log("each command gives the output, the files and the exit code of the Node CLI");
}
