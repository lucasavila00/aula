// The repository of a command (#1589): the current folder, or `--repository <folder>`. Only the `aula.json`
// of that folder counts: a folder with none is `no-aula-json`, with no search of its parents.
// `fixtures/aula.json` declares its folder.
import { writeFile } from "node:fs/promises";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { Problems, settled, type AssetsCapability, type RunStorageCapability, type TexCapability } from "aula-engine";
import { declaredRepository } from "aula-project/node";

import { parseArgs } from "../src/args.ts";
import type { FsCapability } from "aula-voice/node";
import { testFs } from "./fixtures/capabilities.ts";
import { repositoryOf } from "../src/run.ts";
import { pickVideo } from "../src/workspace-load.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";
import type { RepositoryModulesCapability } from "../src/capabilities.ts";
import { nodeModules } from "./fixtures/node-modules.ts";

/** The root bag of a test. */
const tested = await pageEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: testFs,
  repositoryModules: nodeModules,
});

const pick = (repository: string, folder: string) =>
  pickVideo(capabilities, repository, folder, {
    command: "check",
    includeDrafts: false,
    one: true,
    rules: true,
  });

/** The diagnostics that reading the `aula.json` of `folder` throws. */
async function refused(folder: string) {
  const result = await settled(declaredRepository(capabilities, folder, folder));
  if (result._tag === "Right") throw new Error("declaredRepository did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  return result.left.diagnostics;
}

test("the repository is the current folder, or the folder of --repository from it", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(repositoryOf("/work/fixtures", parseArgs("check", []))).toBe("/work/fixtures");
  expect(repositoryOf("/work", parseArgs("check", ["--repository", "fixtures"]))).toBe("/work/fixtures");
  expect(repositoryOf("/work", parseArgs("preview", ["out", "--repository", "/abs"]))).toBe("/abs");
});

test("a video folder under a repository is no-aula-json: no search of the parent folders", async () => {
  await using _run = await videoRun(await pageEngine());
  await expect(pick(ROOT, path.join(ROOT, "fixtures/first-video"))).rejects.toMatchObject({
    diagnostics: [{ code: "no-aula-json", message: "no aula.json in fixtures/first-video" }],
  });
});

test("a folder with no aula.json is no-aula-json, with the aula.json to create", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-no-repository-"));
  await writeFile(path.join(temp.path, "index.ts"), "export default 1;\n");
  await expect(pick(temp.path, temp.path)).rejects.toMatchObject({
    diagnostics: [
      {
        code: "no-aula-json",
        message: "no aula.json in .",
        hint: 'create ./aula.json: {"entry": "./video.ts", "theme": "./theme.ts", "language": "en"}. "entry" names the module whose default export is AulaVideo(...) or AulaSeries(...).',
      },
    ],
  });
});

test("the pt-BR and es repositories pass, and a language other than en, pt-BR and es is bad-aula-json naming aula.json", async () => {
  await using _run = await videoRun(await pageEngine());
  // The declared pt-BR (#1429) and es (#1418) repositories themselves pass.
  for (const folder of ["fixtures/language-pt-br", "fixtures/language-es"]) {
    expect((await declaredRepository(capabilities, ROOT, path.join(ROOT, folder)))?.folder).toBe(
      path.join(ROOT, folder),
    );
  }
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-repository-lang-"));
  const base = temp.path;
  for (const [language, reason] of [
    [`"fr"`, `expected one of "en", "pt-BR", "es"`],
    [`"en-GB"`, `expected one of "en", "pt-BR", "es"`],
    [`1`, "expected string"],
    [`null`, "expected string"],
  ]) {
    await writeFile(
      path.join(base, "aula.json"),
      `{"entry": "./index.ts", "theme": "./theme.ts", "language": ${language}}`,
    );
    expect(await refused(base)).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "bad-aula-json",
        message: `aula.json: (language) ${reason}, received: ${language}`,
      }),
    ]);
  }
  // And `"pt-BR"` and `"es"` themselves are accepted.
  for (const language of [`"pt-BR"`, `"es"`]) {
    await writeFile(
      path.join(base, "aula.json"),
      `{"entry": "./index.ts", "theme": "./theme.ts", "language": ${language}}`,
    );
    expect((await declaredRepository(capabilities, base, base))?.folder).toBe(base);
  }
});

test("a malformed aula.json stops the command with bad-aula-json", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-repository-"));
  const base = temp.path;
  await writeFile(
    path.join(base, "aula.json"),
    `{"entry": "./index.ts", "theme": "./theme.ts", "language": "en", "extra": 1}`,
  );
  expect(await refused(base)).toEqual([
    expect.objectContaining({
      severity: "error",
      code: "bad-aula-json",
      message: `aula.json: (extra) extra property. Allowed: "bundle", "cloud", "entry", "language", "theme", "warningsAreErrors", received: 1`,
    }),
  ]);
});

test("cloud of aula.json is the URL of an aula-cloud install, with no / at its end", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-repository-"));
  const base = temp.path;
  const write = (cloud: string) =>
    writeFile(
      path.join(base, "aula.json"),
      `{"entry": "./index.ts", "theme": "./theme.ts", "language": "en", "cloud": ${cloud}}`,
    );
  await write(`"https://videos.example.com/"`);
  expect((await declaredRepository(capabilities, base, base))?.cloud).toBe("https://videos.example.com");
  await write(`"videos.example.com"`);
  expect(await refused(base)).toEqual([
    expect.objectContaining({
      code: "bad-aula-json",
      message: `aula.json: (cloud) expected the URL of an aula-cloud install, like "https://videos.example.com", received: "videos.example.com"`,
    }),
  ]);
});

test("a repository names the first declared module that does not exist, entry before theme", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-repository-missing-"));
  const base = temp.path;
  await writeFile(path.join(base, "aula.json"), `{"entry": "./index.ts", "theme": "./theme.ts", "language": "en"}`);
  await expect(pick(base, base)).rejects.toMatchObject({
    diagnostics: [
      expect.objectContaining({
        code: "bad-entry",
        message: 'aula.json declares entry "./index.ts", but index.ts does not exist',
        hint: "create the entry module, or fix the entry field of aula.json",
        location: expect.objectContaining({ file: "aula.json", line: 1 }),
      }),
    ],
  });
  await writeFile(path.join(base, "index.ts"), "export default {};\n");
  await expect(pick(base, base)).rejects.toMatchObject({
    diagnostics: [
      expect.objectContaining({
        code: "bad-entry",
        message: 'aula.json declares theme "./theme.ts", but theme.ts does not exist',
        hint: "create the theme module, or fix the theme field of aula.json",
        location: expect.objectContaining({ file: "aula.json", line: 1 }),
      }),
    ],
  });
  await writeFile(
    path.join(base, "aula.json"),
    `{"entry": "./index.ts", "theme": "missing-kit/theme", "language": "en"}`,
  );
  await expect(pick(base, base)).rejects.toMatchObject({
    diagnostics: [
      expect.objectContaining({
        code: "bad-entry",
        message: 'aula.json declares theme "missing-kit/theme", but it does not exist',
        hint: "create the theme module, or fix the theme field of aula.json",
        location: expect.objectContaining({ file: "aula.json", line: 1 }),
      }),
    ],
  });
});
