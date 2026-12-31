// The paths of the environment variables. A path in one can be from the current folder of the person, and the background
// process has another current folder.
import * as fs from "node:fs/promises";

import { expect, test } from "vitest";

import { SHORT, aula, cachesWith, projectIn, temporaryIn } from "../support/run.ts";

const newCache = await cachesWith("en");

/** An export of a video of ten seconds. */
const LIMITS = { tags: ["program"], timeout: 30_000 };

test.for(["none", "process"])(
  "with --isolation %s, a path of a variable is from the current folder",
  LIMITS,
  async (level) => {
    // The path of a socket is short.
    await using temp = await temporaryIn("/tmp");
    const { at } = temp;
    const cwd = await projectIn(at("project"), "short");
    await newCache(at("cache"));
    await fs.mkdir(at("temp"));
    const before = await fs.readdir(cwd);
    // A path of XDG that is not absolute does not count: the socket is in the temporary folder.
    const env = { AULA_CACHE: "../cache", TMPDIR: "../temp", XDG_RUNTIME_DIR: "run" };
    const run = (...args: string[]) => aula(args, { cwd, out: at("out"), input: "", env });
    await using _ = {
      [Symbol.asyncDispose]: async () => {
        await run("daemon", "stop");
      },
    };
    const options = ["--video", SHORT, "--resolution", "720", "--fps", "30", "--isolation", level];
    expect(await run("export", at("a.mp4"), ...options)).toMatchObject({ code: 0, stderr: "" });
    expect((await fs.stat(at("a.mp4"))).size).toBeGreaterThan(0);
    expect(await fs.readdir(at("cache"))).toEqual(expect.arrayContaining(["aula-check", "aula-speech"]));
    const sockets = level === "none" ? [`aula-${String(process.getuid?.())}`] : [];
    expect(await fs.readdir(at("temp"))).toEqual(sockets);
    expect(await fs.readdir(cwd)).toEqual(before);
  },
);

test("a variable with an empty value is as one that is not there", LIMITS, async () => {
  await using temp = await temporaryIn("/tmp");
  const { at } = temp;
  const cwd = await projectIn(at("project"), "short");
  await fs.mkdir(at("home/.cache/aula"), { recursive: true });
  await newCache(at("home/.cache/aula/assets"));
  const before = await fs.readdir(cwd);
  const env = { HOME: at("home"), AULA_CACHE: "", TMPDIR: "", XDG_CONFIG_HOME: "", NODE_EXTRA_CA_CERTS: "" };
  const args = ["check", "--isolation", "process"];
  expect(await aula(args, { cwd, out: at("out"), input: "", env })).toMatchObject({ code: 0, stderr: "" });
  expect(await fs.readdir(at("home/.cache/aula/assets"))).toContain("aula-check");
  expect(await fs.readdir(cwd)).toEqual(before);
});
