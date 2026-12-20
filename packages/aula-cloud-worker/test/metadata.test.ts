// What the Worker reads of a build (src/metadata.ts, contract 1): the version of the installed aula
// CLI says whether it writes contract 1, the metadata file is read with the contract-1 types of
// aula-cloud-core, and each refusal is one line.

import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { CONTRACT_AULA } from "aula-cloud-core";

import { buildSteps, errorsText, NO_CLI, parseMetadata, tooOldAula } from "../src/metadata.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI = fileURLToPath(new URL("../../aula-cli/src/cli.ts", import.meta.url));

const failed = {
  contract: 1,
  aula: "0.44.0",
  result: "failed",
  errors: [{ video: "video", chapter: 1, message: "a broken chapter", fix: "fix it" }],
  times: { check: 10 },
} as const;

test("a failed metadata file parses, and its steps are the check only", () => {
  const read = parseMetadata(JSON.stringify(failed), "0.44.0");
  expect(read).toEqual({ value: failed });
  if (!("value" in read)) throw new Error("refused");
  expect(buildSteps(read.value)).toEqual([{ step: "aula check", ms: 10 }]);
});

test("a metadata file that is not JSON, of another contract or not of its type is refused in one line", () => {
  expect(parseMetadata("not json", "0.44.0")).toEqual({
    refused: expect.stringMatching(
      /^aula site wrote no metadata file of contract 1 \(aula-build\.json\): it is not JSON/,
    ),
  });
  expect(parseMetadata(JSON.stringify({ ...failed, contract: 2, aula: "0.50.0" }), "0.50.0")).toEqual({
    refused: "aula 0.50.0 writes contract 2: this install reads contract 1: update aula-cloud",
  });
  const bad = parseMetadata(JSON.stringify({ ...failed, times: {} }), "0.44.0");
  expect(bad).toEqual({
    refused: expect.stringMatching(/^aula site wrote no metadata file of contract 1 \(aula-build\.json\): /),
  });
  if (!("refused" in bad)) throw new Error("not refused");
  expect(bad.refused).not.toContain("\n");
});

test("an aula older than the first of contract 1 is refused with one line, and no CLI with its own", () => {
  // The first release of contract 1, or, before a release writes it, the aula of the install.
  const first = CONTRACT_AULA[1]?.first ?? "0.44.0";
  expect(tooOldAula("0.0.1", "0.44.0")).toBe(
    `aula 0.0.1 does not write contract 1: use @beff/aula-cli ${first} or later`,
  );
  expect(tooOldAula(first, "0.44.0")).toBeNull();
  expect(tooOldAula("99.0.0", "0.44.0")).toBeNull();
  expect(NO_CLI).toBe("the repository has no @beff/aula-cli: add it to package.json");
});

test("the errors of the check become one line for each error, with its fix", () => {
  expect(
    errorsText([
      { video: null, chapter: null, message: "no aula.json", fix: null },
      { video: "video", chapter: null, message: "the video failed", fix: null },
      { video: "video", chapter: 2, message: "bad say", fix: "fix the say" },
    ]),
  ).toBe("the repository: no aula.json\nvideo: the video failed\nvideo chapter 2: bad say\n  fix the say");
});

test(
  "the Worker accepts a real metadata file of aula site, and refuses a file of another contract",
  { timeout: 120_000 },
  async () => {
    await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-metadata-"));
    const repository = path.join(folder.path, "repository");
    await fs.cp(path.join(ROOT, "fixtures/two-columns"), repository, { recursive: true });
    await fs.mkdir(path.join(repository, "node_modules/@beff"), { recursive: true });
    await fs.symlink(path.join(ROOT, "packages/aula"), path.join(repository, "node_modules/@beff/aula"));
    await fs.symlink(path.join(ROOT, "examples/example-kit"), path.join(repository, "node_modules/example-kit"));
    await fs.writeFile(
      path.join(repository, "aula.json"),
      JSON.stringify({ entry: "./index.ts", theme: "./theme.ts", language: "en" }),
    );
    await fs.writeFile(path.join(repository, "theme.ts"), "export default {};\n");
    const metadataFile = path.join(folder.path, "aula-build.json");
    const ran = spawnSync(
      "node",
      [
        CLI,
        "site",
        path.join(folder.path, "dist"),
        "--json-metadata",
        metadataFile,
        "--thumbnails",
        path.join(folder.path, "thumbs"),
      ],
      { cwd: repository, encoding: "utf8" },
    );
    expect(ran.status, `${ran.stdout}${ran.stderr}`).toBe(0);
    const text = await fs.readFile(metadataFile, "utf8");
    const version: unknown = Reflect.get(
      Object(JSON.parse(await fs.readFile(path.join(ROOT, "packages/aula-cli/package.json"), "utf8"))),
      "version",
    );
    if (typeof version !== "string") throw new Error("the CLI package has no version");
    const read = parseMetadata(text, version);
    if (!("value" in read) || read.value.result !== "built")
      throw new Error(`the Worker refused a real metadata file: ${JSON.stringify(read)}\n${ran.stdout}${ran.stderr}`);
    expect(read.value.contract).toBe(1);
    expect(read.value.aula).toBe(version);
    expect(read.value.videos[0]?.id).toBe("two-columns");
    const other: unknown = JSON.parse(text);
    if (other == null || typeof other !== "object") throw new Error("the metadata file is not an object");
    expect(parseMetadata(JSON.stringify({ ...other, contract: 2 }), version)).toEqual({
      refused: `aula ${version} writes contract 2: this install reads contract 1: update aula-cloud`,
    });
  },
);
