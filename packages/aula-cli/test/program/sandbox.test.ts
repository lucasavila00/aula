// `--isolation sandbox`: what the code of a project that a person does not trust can use.
// crates/aula-runtime/tests/daemon/watch.rs tests the limits of the memory and the time.
import * as fs from "node:fs/promises";
import path from "node:path";

import { ASSET_CACHE, narratorFiles } from "aula-engine/test";
import { expect, test } from "vitest";

import { fixtureJson, GOOD, aula, NO_PROGRAMS, projectIn, said, temporary } from "../support/run.ts";
import { startServer } from "../support/server.ts";

/** Each test starts the program some times. */
const LIMITS = { tags: ["program"], timeout: 10_000 };

const narrator = await narratorFiles("en");

/** A temporary folder with a project, and an empty folder for the temporary files of the commands. */
async function sandboxFolder() {
  const temp = await temporary();
  const cwd = await projectIn(temp.at("project"), "good");
  await fs.mkdir(temp.at("tmp"));
  const env = { ...NO_PROGRAMS, TMPDIR: temp.at("tmp") };
  /** Runs `aula <args>` in `folder` on this level. No temporary file stays. */
  const run = async (level: "process" | "sandbox", args: readonly string[], folder: string, input: string) => {
    const ran = await aula([...args, "--isolation", level], { cwd: folder, out: temp.at("out"), input, env });
    expect(await fs.readdir(temp.at("tmp"))).toEqual([]);
    return ran;
  };
  return {
    at: temp.at,
    cwd,
    run,
    /** Adds `code` to the theme of the project. */
    add: (code: string) => fs.appendFile(path.join(cwd, "theme.ts"), `\n${code}\n`),
    [Symbol.asyncDispose]: () => temp[Symbol.asyncDispose](),
  };
}

// The timeline has the times of each word and each move. `draw gets its stdin` (daemon.test.ts) compares the pictures.
test("a command in the sandbox gives the same answer", LIMITS, async () => {
  await using made = await sandboxFolder();
  const [own, sandbox] = await Promise.all(
    ["process", "sandbox"].map((level) =>
      aula(["timeline", "--video", GOOD, "--isolation", level], {
        cwd: made.cwd,
        out: made.at(`out-${level}`),
        input: "",
        env: NO_PROGRAMS,
      }),
    ),
  );
  expect(own?.code).toBe(0);
  expect(sandbox).toEqual(own);
});

test("a site is next to its project, and two builds run at the same time", LIMITS, async () => {
  await using made = await sandboxFolder();
  const build = (site: string) =>
    aula(["build", site, "--project", "project", "--isolation", "sandbox"], {
      cwd: made.at("."),
      out: made.at(`out-${site}`),
      input: "",
      env: NO_PROGRAMS,
    });
  const built = await Promise.all(["one", "two"].map(build));
  expect(built.map(({ code, stderr }) => [code, stderr])).toEqual([
    [0, ""],
    [0, ""],
  ]);
  expect(await fs.readdir(made.at("one"))).toEqual(await fs.readdir(made.at("two")));
});

test("the command writes only in its folders", LIMITS, async () => {
  await using made = await sandboxFolder();
  const outside = made.at("outside.png");
  const code = 'import { AulaDrawing, m } from "@beff/aula";\nexport default AulaDrawing(() => m.Circle());\n';
  const drawn = await made.run("sandbox", ["draw", outside], made.cwd, code);
  expect(drawn).toMatchObject({
    code: 1,
    stderr: expect.stringContaining("the path is outside the folders of the run"),
  });
  await expect(fs.access(outside)).rejects.toThrow("ENOENT");
});

test("speak writes only into the current folder, and says so before it speaks", LIMITS, async () => {
  await using made = await sandboxFolder();
  const speak = (cwd: string, ...args: string[]) =>
    made.run("sandbox", ["speak", ...args, "--video", GOOD, "1:22"], cwd, "");
  const outside = await speak(made.cwd, "../speech");
  expect(said(outside).replaceAll(made.at("."), "<temp>")).toMatchInlineSnapshot(`
    "error[thrown]: cannot write into <temp>/speech: the path is outside the folders of the run: with --isolation sandbox, a command uses only the files in <temp>/project
      fix: run it in a folder that has both the project and the output, for example with <out> = out and --project videos
    exit 1
    "
  `);
  const inside = await speak(made.at("."), "speech", "--project", "project");
  expect([inside.code, inside.stderr]).toEqual([0, ""]);
  expect(await fs.readdir(made.at("speech"))).toContain("index.html");
});

test("a command reads the asset cache, and only aula itself writes it", LIMITS, async () => {
  await using made = await sandboxFolder();
  await using outside = await temporary();
  const cache = outside.at("cache");
  // A link to the cache of this machine leaves the folders of the sandbox.
  for (const name of narrator)
    await fs.cp(path.join(ASSET_CACHE, "cdn", name), path.join(cache, "cdn", name), { recursive: true });
  const hosted = await fs.readdir(cache);
  const files = await fs.readdir(cache, { recursive: true });
  const run = (args: readonly string[], cwd: string, AULA_CACHE: string) =>
    aula([...args, "--isolation", "sandbox"], {
      cwd,
      out: made.at("out"),
      input: 'import { AulaDrawing, m } from "@beff/aula";\nexport default AulaDrawing(() => m.Circle());\n',
      env: { ...NO_PROGRAMS, AULA_CACHE },
    });
  const drawn = await run(["draw", path.join(cache, "cdn/new.png")], made.cwd, cache);
  expect(drawn).toMatchObject({ code: 1, stderr: expect.stringContaining("the run only reads this folder") });
  expect(await fs.readdir(cache, { recursive: true })).toEqual(files);
  // The code reads only the hosted files of the cache.
  const other = await run(["draw", path.join(cache, "new.png")], made.cwd, cache);
  expect(other).toMatchObject({
    code: 1,
    stderr: expect.stringContaining("the path is outside the folders of the run"),
  });
  const built = await run(["build", "site", "--project", "project"], made.at("."), cache);
  expect(built).toMatchObject({ code: 0, stderr: "" });
  const kept = (await fs.readdir(cache)).filter((name) => !hosted.includes(name));
  expect(kept).toEqual(expect.arrayContaining(["aula-measured", "aula-check", "aula-draw"]));
  const inside = await run(["check"], made.cwd, path.join(made.cwd, "cache"));
  expect(inside).toMatchObject({ code: 1, stderr: expect.stringContaining("the two folders must be separate") });
});

// The error is one of the sandbox: another level takes such a cache.
test("build-cloud is in the sandbox with no option", LIMITS, async () => {
  await using made = await sandboxFolder();
  const args = ["build-cloud", made.at("site"), "--language", "en", "--cloud", "http://127.0.0.1:9"];
  const env = { ...NO_PROGRAMS, AULA_CACHE: path.join(made.cwd, "cache") };
  const { code, stderr } = await aula(args, { cwd: made.cwd, out: made.at("out"), input: "", env });
  expect({ code, stderr }).toEqual({ code: 1, stderr: expect.stringContaining("the two folders must be separate") });
});

test("export needs ffmpeg, which the sandbox does not start", LIMITS, async () => {
  await using made = await sandboxFolder();
  const { code, stderr } = await made.run(
    "sandbox",
    ["export", path.join(made.cwd, "a.mp4"), "--video", GOOD],
    made.cwd,
    "",
  );
  expect(code).toBe(1);
  expect(stderr).toContain("a command with --isolation sandbox starts no other program (ffmpeg)");
});

test("the command reaches the address of --cloud, and not that of aula.json", LIMITS, async () => {
  await using made = await sandboxFolder();
  let requests = 0;
  await using server = await startServer(async (_request, response) => {
    requests += 1;
    response.end();
  });
  await fs.writeFile(path.join(made.cwd, "aula.json"), fixtureJson(GOOD, { cloud: server.url }));
  const check = (n: number, ...more: string[]) =>
    aula(["check", "--isolation", "sandbox", ...more], {
      cwd: made.cwd,
      out: made.at("out"),
      input: "",
      env: { ...NO_PROGRAMS, AULA_CACHE: made.at(`cache-${String(n)}`) },
    });
  const refused = await check(1);
  expect(refused.code).toBe(1);
  expect(refused.stdout).toContain("sends requests only to https://");
  expect(refused.stdout).toContain("give --cloud <its origin>");
  const kept = await fs.readdir(made.at("cache-1", "cdn"), { recursive: true, withFileTypes: true });
  expect([requests, kept.filter((one) => one.isFile())]).toEqual([0, []]);
  // The request goes: no server listens there.
  const sent = await check(2, "--cloud", "http://127.0.0.1:9");
  expect(sent.code).toBe(1);
  expect(sent.stdout).toContain("Connection refused");
});

test("the end of the process is the error of the command", LIMITS, async () => {
  await using made = await sandboxFolder();
  // V8 ends its process at an array over its largest size.
  await made.add('console.log("x".repeat(2 ** 28).split("").length);');
  const { code, stderr } = await made.run("sandbox", ["check"], made.cwd, "");
  expect(code).toBe(1);
  expect(stderr).toContain("error: the process that ran this command ended\n  fix: run the command again.");
});
