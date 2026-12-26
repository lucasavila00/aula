// `--isolation sandbox`: what the code of a repository that a person does not trust can use.
// crates/aula-daemon/tests/watch.rs tests the limits of the memory and the time.
import * as fs from "node:fs/promises";
import path from "node:path";

import { ASSET_CACHE, narratorFiles } from "aula-engine/test";
import { expect, test } from "vitest";

import { decodePng, diff } from "../png.ts";
import { aula, NO_PROGRAMS, ROUNDING, repositoryIn, said, temporary } from "./run.ts";
import { startServer } from "./server.ts";

/** Each test starts the program some times. */
const LIMITS = { tags: ["program"], timeout: 10_000 };

const narrator = await narratorFiles("en");

/** A temporary folder with a repository, and an empty folder for the temporary files of the commands. */
async function sandboxFolder() {
  const temp = await temporary();
  const cwd = await repositoryIn(temp.at("repository"), "good");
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
    /** Adds `code` to the entry module. */
    add: (code: string) => fs.appendFile(path.join(cwd, "index.ts"), `\n${code}\n`),
    [Symbol.asyncDispose]: () => temp[Symbol.asyncDispose](),
  };
}

test("a command in the sandbox gives the same answer", LIMITS, async () => {
  await using made = await sandboxFolder();
  for (const args of [["check", "--json"], ["timeline"]]) {
    const own = await made.run("process", args, made.cwd, "");
    expect(own.code).toBe(0);
    expect(await made.run("sandbox", args, made.cwd, "")).toEqual(own);
  }
  const code = 'import { m } from "@beff/aula";\nexport default () => m.Circle();\n';
  const pictures: ReturnType<typeof decodePng>[] = [];
  for (const level of ["process", "sandbox"] as const) {
    const file = path.join(made.cwd, `${level}.png`);
    expect(said(await made.run(level, ["draw", file], made.cwd, code))).toBe(`${file}\nexit 0\n`);
    pictures.push(decodePng(await fs.readFile(file)));
  }
  const [first, second] = pictures;
  if (first == null || second == null) throw new Error("two pictures");
  expect(diff(first, second, ROUNDING).count).toBe(0);
});

test("a site is next to its repository, and two builds run at the same time", LIMITS, async () => {
  await using made = await sandboxFolder();
  const build = (site: string) =>
    aula(["build", site, "--repository", "repository", "--isolation", "sandbox"], {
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
  const code = 'import { m } from "@beff/aula";\nexport default () => m.Circle();\n';
  const drawn = await made.run("sandbox", ["draw", outside], made.cwd, code);
  expect(drawn).toMatchObject({ code: 1, stderr: expect.stringContaining("EACCES") });
  await expect(fs.access(outside)).rejects.toThrow("ENOENT");
});

test("a command reads the asset cache, and only aula itself writes it", LIMITS, async () => {
  await using made = await sandboxFolder();
  const cache = made.at("cache");
  // A link to the cache of this machine leaves the folders of the sandbox.
  for (const name of narrator) await fs.cp(path.join(ASSET_CACHE, name), path.join(cache, name), { recursive: true });
  const hosted = await fs.readdir(cache);
  const run = (args: readonly string[], AULA_CACHE: string) =>
    aula([...args, "--isolation", "sandbox"], {
      cwd: made.cwd,
      out: made.at("out"),
      input: 'import { m } from "@beff/aula";\nexport default () => m.Circle();\n',
      env: { ...NO_PROGRAMS, AULA_CACHE },
    });
  const drawn = await run(["draw", path.join(cache, "new.png")], cache);
  expect(drawn).toMatchObject({ code: 1, stderr: expect.stringContaining("EACCES") });
  expect(await fs.readdir(cache)).toEqual(hosted);
  expect(await run(["timeline"], cache)).toMatchObject({ code: 0, stderr: "" });
  const kept = (await fs.readdir(cache)).filter((name) => !hosted.includes(name));
  expect(kept).toContain("aula-times");
  const inside = await run(["check"], path.join(made.cwd, "cache"));
  expect(inside).toMatchObject({ code: 1, stderr: expect.stringContaining("the two folders must be separate") });
});

test("export needs ffmpeg, which the sandbox does not start", LIMITS, async () => {
  await using made = await sandboxFolder();
  const { code, stderr } = await made.run("sandbox", ["export", path.join(made.cwd, "a.mp4")], made.cwd, "");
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
  const json = { entry: "./index.ts", theme: "./theme.ts", language: "en", cloud: server.url };
  await fs.writeFile(path.join(made.cwd, "aula.json"), JSON.stringify(json));
  const module = path.join(made.cwd, "index.ts");
  const text = await fs.readFile(module, "utf8");
  await fs.writeFile(
    module,
    text.replace('id: "two-columns",', 'id: "two-columns", linkId: "3q2-7wAAECk0NTY3ODkxMg",'),
  );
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
  expect([requests, await fs.readdir(made.at("cache-1"))]).toEqual([0, []]);
  // The request goes: no server listens there.
  const sent = await check(2, "--cloud", "http://127.0.0.1:9");
  expect(sent.code).toBe(1);
  expect(sent.stdout).toContain("ECONNREFUSED");
});

test("the end of the process is the error of the command", LIMITS, async () => {
  await using made = await sandboxFolder();
  // V8 ends its process at an array over its largest size.
  await made.add('console.log("x".repeat(2 ** 28).split("").length);');
  const { code, stderr } = await made.run("sandbox", ["check"], made.cwd, "");
  expect(code).toBe(1);
  expect(stderr).toContain("error: the process that ran this command ended\n  fix: run the command again.");
});

test("a wrong --cloud is an error", LIMITS, async () => {
  await using made = await sandboxFolder();
  const takes = "error: --cloud takes an origin, for example https://videos.example.com";
  for (const [args, error] of [
    [["check", "--cloud"], takes],
    [["check", "--cloud", "https://a.test/path"], `${takes}, and it is https://a.test/path`],
    [
      ["install", "--cloud", "https://a.test"],
      "error: --cloud is for narrate and for the commands that run the code of a video",
    ],
  ] as const)
    expect(said(await aula(args, { cwd: made.cwd, out: made.at("out"), input: "", env: NO_PROGRAMS }))).toBe(
      `${error}\nexit 1\n`,
    );
});
