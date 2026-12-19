// The root of a command (#1589): the current folder, or `--root <folder>`. Only the `aula.json`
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
import { declaredRoot } from "aula-project/node";

import { parseArgs } from "../src/args.ts";
import type { FsCapability } from "aula-voice/node";
import { testFs } from "./fixtures/capabilities.ts";
import { rootOf } from "../src/run.ts";
import { pickVideo } from "../src/workspace-load.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
  ...tested,
  fs: testFs,
});

const pick = (root: string, folder: string) =>
  pickVideo(capabilities, root, folder, {
    command: "check",
    includeDrafts: false,
    one: true,
    rules: true,
  });

/** The diagnostics that reading the `aula.json` of `folder` throws. */
async function refused(folder: string) {
  const result = await settled(declaredRoot(capabilities, folder, folder));
  if (result._tag === "Right") throw new Error("declaredRoot did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  return result.left.diagnostics;
}

test("the root is the current folder, or the folder of --root from it", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(rootOf("/work/fixtures", parseArgs("check", []))).toBe("/work/fixtures");
  expect(rootOf("/work", parseArgs("check", ["--root", "fixtures"]))).toBe("/work/fixtures");
  expect(rootOf("/work", parseArgs("preview", ["out", "--root", "/abs"]))).toBe("/abs");
});

test("a video folder under a root is no-aula-json: no search of the parent folders", async () => {
  await using run = await videoRun(await nodeEngine());
  await expect(pick(ROOT, path.join(ROOT, "fixtures/first-video"))).rejects.toMatchObject({
    diagnostics: [{ code: "no-aula-json", message: "no aula.json in fixtures/first-video" }],
  });
});

test("a folder with no aula.json is no-aula-json, with the aula.json to create", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-no-root-"));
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

test("the pt-BR and es roots pass, and a language other than en, pt-BR and es is bad-aula-json naming aula.json", async () => {
  await using run = await videoRun(await nodeEngine());
  // The declared pt-BR (#1429) and es (#1418) roots themselves pass.
  for (const folder of ["fixtures/language-pt-br", "fixtures/language-es"]) {
    expect((await declaredRoot(capabilities, ROOT, path.join(ROOT, folder)))?.folder).toBe(path.join(ROOT, folder));
  }
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-root-lang-"));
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
    expect((await declaredRoot(capabilities, base, base))?.folder).toBe(base);
  }
});

test("a malformed aula.json stops the command with bad-aula-json", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-root-"));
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
  await using run = await videoRun(await nodeEngine());
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-root-"));
  const base = temp.path;
  const write = (cloud: string) =>
    writeFile(
      path.join(base, "aula.json"),
      `{"entry": "./index.ts", "theme": "./theme.ts", "language": "en", "cloud": ${cloud}}`,
    );
  await write(`"https://videos.example.com/"`);
  expect((await declaredRoot(capabilities, base, base))?.cloud).toBe("https://videos.example.com");
  await write(`"videos.example.com"`);
  expect(await refused(base)).toEqual([
    expect.objectContaining({
      code: "bad-aula-json",
      message: `aula.json: (cloud) expected the URL of an aula-cloud install, like "https://videos.example.com", received: "videos.example.com"`,
    }),
  ]);
});
