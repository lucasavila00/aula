// The build of aula with no Node (`build(files)`) gives the bytes of `aula build`: the test runs the
// entry in a bare V8 context (fixtures/build-files/host.ts) and the CLI in Node, on one repository.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { writeBuildFiles } from "../scripts/build-files.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const HOST = fileURLToPath(new URL("fixtures/build-files/host.ts", import.meta.url));

/** Runs Node in `cwd` and gives its two outputs. It fails when the exit code is not 0. */
function node(cwd: string, args: readonly string[]): string {
  const ran = spawnSync("node", ["--no-warnings", ...args], { cwd, encoding: "utf8" });
  if (ran.status !== 0) throw new Error(`${ran.stdout}${ran.stderr}`);
  return ran.stdout + ran.stderr;
}

/** The SHA-256 of each file under `folder`, by its path. None when the folder is not there. */
async function hashes(folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for await (const file of fs.glob("**/*", { cwd: folder, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const at = path.join(file.parentPath, file.name);
    const digest = await crypto.subtle.digest("SHA-256", await fs.readFile(at));
    found[path.relative(folder, at)] = Buffer.from(digest).toString("hex");
  }
  return found;
}

/** The metadata in `file`, without its times and the folder of the thumbnails. */
async function metadataOf(file: string, thumbnails: string): Promise<{ result: string }> {
  return JSON.parse(await fs.readFile(file, "utf8"), (key, value: unknown) => {
    if (key === "times") return undefined;
    return key === "thumbnail" && typeof value === "string" ? path.relative(thumbnails, value) : value;
  });
}

test.for([
  { name: "a site", broken: false, result: "built", files: 80 },
  { name: "a check with an error", broken: true, result: "failed", files: 0 },
])("build(files) gives the bytes of aula build: $name", { timeout: 120_000 }, async ({ broken, result, files }) => {
  await using work = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-build-files-"));
  const at = (name: string): string => path.join(work.path, name);
  const repository = at("repository");
  await fs.cp(path.join(ROOT, "fixtures/two-columns"), repository, { recursive: true });
  await fs.cp(path.join(ROOT, "examples/example-kit"), path.join(repository, "node_modules/example-kit"), {
    recursive: true,
    filter: (from) => path.basename(from) !== "node_modules",
  });
  await fs.writeFile(
    path.join(repository, "aula.json"),
    JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
  );
  await fs.writeFile(path.join(repository, "theme.ts"), "export default {};\n");
  if (broken) {
    const chapter = path.join(repository, "a-bank-in-two-columns.ts");
    const text = await fs.readFile(chapter, "utf8");
    await fs.writeFile(chapter, text.replace("say`it owes deposits.`", "say``"));
  }
  await writeBuildFiles(at("package"));

  // The CLI is first: it puts the CDN files in the asset cache.
  const metadata = ["--json-metadata", at("node/aula-build.json"), "--thumbnails", at("node/thumbnails")];
  await fs.mkdir(at("node"));
  node(repository, [CLI, "build", at("node/site"), ...metadata]);
  node(repository, ["--experimental-vm-modules", HOST, at("package"), repository, at("bare")]);

  const expected = await metadataOf(at("node/aula-build.json"), at("node/thumbnails"));
  expect(expected.result).toBe(result);
  expect(await metadataOf(at("bare/aula-build.json"), "")).toEqual(expected);
  const site = await hashes(at("node/site"));
  expect(Object.keys(site).length).toBeGreaterThanOrEqual(files);
  expect(await hashes(at("bare/site"))).toEqual(site);
  const thumbnails = await hashes(at("node/thumbnails"));
  expect(Object.keys(thumbnails)).toEqual(broken ? [] : ["two-columns.png"]);
  expect(await hashes(at("bare/thumbnails"))).toEqual(thumbnails);
});
