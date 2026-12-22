// The commands of aula with no Node (`run(args, host)`) are the commands of the Node CLI: the test
// runs each one in a bare V8 context (fixtures/bare/host.ts) and in Node, and compares stdout, stderr,
// the exit code and the files.
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { assetCache } from "aula-voice/node";
import { expect, test } from "vitest";

import { writeBare } from "../scripts/build-bare.ts";
import * as commands from "./fixtures/bare/commands.ts";

test(
  "run(args, host) gives the output, the files and the exit code of the Node CLI",
  { timeout: 300_000 },
  async () => {
    await using work = await fs.mkdtempDisposable(path.join(await fs.realpath(os.tmpdir()), "aula-bare-"));
    const at = (name: string): string => path.join(work.path, name);
    const good = await commands.repositoryIn(at("good"), false);
    const broken = await commands.repositoryIn(at("broken"), true);
    await writeBare(at("package"));
    const out = at("out");
    const inNode = (args: readonly string[], cwd: string, input: string) => commands.inNode(args, cwd, out, input, {});
    const inBare = (args: readonly string[], cwd: string, input: string) =>
      commands.inBare(at("package"), args, cwd, out, input, { AULA_CACHE: at("cache") });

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
      expect({ name, code: expected.code }).toEqual({ name, code });
      expect(Object.keys(expected.files).length).toBeGreaterThanOrEqual(files);
      expect({ name, ...(await inBare(args, cwd, input ?? "")) }).toEqual({ name, ...expected });
    }

    expect(await inBare(["check", "--nope"], good, "")).toEqual({
      code: 1,
      stdout: "",
      stderr: "error[wrong-argument]: unknown option --nope\nfix: run `aula check --help`\n",
      files: {},
    });
    expect(await inBare(["export", path.join(out, "a.mp4")], good, "")).toMatchObject({
      code: 1,
      stderr: expect.stringContaining("aula export does not run in this aula yet"),
      files: {},
    });
  },
);
