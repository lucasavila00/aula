// The `aula.json` of a repository (#1427, #1435, #1433): the lookup (the folder given only, #1589), its
// two fields (`entry` and `theme`, paths relative to the file), and the theme package specifier
// (#1444), which stays as written for the bundler. Each test builds its folders in a temporary
// folder, with the file capability of Node.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { videoRun } from "@beff/aula";

import { getCatalogMemoized, Problems, settled, type AssetsCapability, type RunStorageCapability } from "aula-engine";
import { declaredRepository } from "../src/node.ts";
import type { FsCapability } from "aula-voice/node";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** A temporary base folder with `dirs` (relative) made and `files` (relative path, text)
 * written. The caller disposes it (`await using`). */
async function base(files: ReadonlyMap<string, string>, dirs: readonly string[]) {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-repository-"));
  for (const dir of dirs) await fs.mkdir(path.join(temp.path, dir), { recursive: true });
  for (const [file, text] of files) {
    const at = path.join(temp.path, file);
    await fs.mkdir(path.dirname(at), { recursive: true });
    await fs.writeFile(at, text);
  }
  return temp;
}

/** The `aula.json` of the `{"entry": "./main.ts", "theme": "./theme.ts", "language": "en"}` shape. */
const AULA_JSON = `{"entry": "./main.ts", "theme": "./theme.ts", "language": "en"}`;

test("entry and theme resolve from the folder of the file, in subfolders and above it", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await base(
    new Map([
      ["aula.json", `{"entry": "src/main.ts", "theme": "./theme.ts", "language": "en"}`],
      ["grp/aula.json", `{"entry": "./index.ts", "theme": "../theme.ts", "language": "en"}`],
    ]),
    [],
  );
  const repo = temp.path;
  const atRepository = await declaredRepository(capabilities, repo, repo);
  expect(atRepository?.entry).toBe(path.join(repo, "src/main.ts"));
  expect(atRepository?.entryWritten).toBe("src/main.ts");
  const nested = await declaredRepository(capabilities, repo, path.join(repo, "grp"));
  expect(nested?.theme).toBe(path.join(repo, "theme.ts"));
  expect(nested?.themeWritten).toBe("../theme.ts");
});

test("a trailing slash or a . segment of the folder given resolves the same", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await base(new Map([["aula.json", AULA_JSON]]), []);
  const repo = temp.path;
  expect((await declaredRepository(capabilities, repo, `${repo}/./`))?.folder).toBe(repo);
  expect((await declaredRepository(capabilities, repo, `${repo}/videos/..`))?.folder).toBe(repo);
});

test("a theme package specifier stays as written for the bundler (#1444)", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await base(
    new Map([["aula.json", `{"entry": "./main.ts", "theme": "my-kit/theme", "language": "en"}`]]),
    [],
  );
  const repo = temp.path;
  const declared = await declaredRepository(capabilities, repo, repo);
  expect(declared).toEqual({
    folder: repo,
    file: path.join(repo, "aula.json"),
    entry: path.join(repo, "main.ts"),
    entryWritten: "./main.ts",
    theme: null,
    themeWritten: "my-kit/theme",
    themeSpecifier: "my-kit/theme",
    language: "en",
    warningsAreErrors: false,
  });
});

test("relative theme values are paths from the folder of aula.json (#1444)", async () => {
  await using _run = await videoRun(await pageEngine());
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["grp/aula.json", `{"entry": "./index.ts", "theme": "../theme.ts", "language": "en"}`],
    ]),
    [],
  );
  const repo = temp.path;
  expect((await declaredRepository(capabilities, repo, repo))?.theme).toBe(path.join(repo, "theme.ts"));
  expect((await declaredRepository(capabilities, repo, path.join(repo, "grp")))?.theme).toBe(
    path.join(repo, "theme.ts"),
  );
});

/** The `bad-aula-json` diagnostics of the `aula.json` of `text` in a temporary base. */
async function badOf(text: string) {
  await using temp = await base(new Map([["aula.json", text]]), []);
  const result = await settled(declaredRepository(capabilities, temp.path, temp.path));
  if (result._tag === "Right") throw new Error("declaredRepository did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  return result.left.diagnostics;
}

/** The declared repository of an `aula.json` with the `bundle` field `bundle` (JSON text). */
const declared = async (bundle: string) => {
  await using temp = await base(
    new Map([["aula.json", `{"entry": "./main.ts", "theme": "./theme.ts", "language": "en", "bundle": ${bundle}}`]]),
    [],
  );
  return await declaredRepository(capabilities, temp.path, temp.path);
};

test('bundle.voices of aula.json is "all" or a list of voice ids; a wrong id lists every known id (#1560)', async () => {
  await using _run = await videoRun(await pageEngine());
  expect((await declared(`{"voices": "all"}`))?.bundle).toEqual({ voices: "all" });
  expect((await declared(`{"voices": ["phonon/hugh"]}`))?.bundle).toEqual({ voices: ["phonon/hugh"] });
  const wrong = await settled(declared(`{"voices": ["phonon/nope"]}`));
  if (wrong._tag === "Right" || !(wrong.left instanceof Problems)) throw new Error("expected Problems");
  const message = wrong.left.diagnostics[0]?.message ?? "";
  const voices = (await getCatalogMemoized(capabilities)).voices.map((voice) => voice.id);
  expect(message).toContain('(bundle.voices[0]) expected a voice id, received: "phonon/nope"');
  expect(message).toContain(`bundle.voices is "all" or a list of these voice ids: ${voices.join(", ")}`);
  expect(wrong.left.diagnostics[0]?.code).toBe("bad-aula-json");
  // `bundle` is an object.
  await expect(declared(`["phonon/hugh"]`)).rejects.toThrow(
    /\(bundle\) Failed to decode one of \(expected nullish value \| expected object\)/,
  );
});

/** The declared repository of an `aula.json` with the extra text `field` after its language. */
const declaredWith = async (field: string) => {
  await using temp = await base(
    new Map([["aula.json", `{"entry": "./main.ts", "theme": "./theme.ts", "language": "en"${field}}`]]),
    [],
  );
  return await declaredRepository(capabilities, temp.path, temp.path);
};

test("warningsAreErrors of aula.json is true or false, and false when it is not set (#1652)", async () => {
  await using _run = await videoRun(await pageEngine());
  expect((await declaredWith(""))?.warningsAreErrors).toBe(false);
  expect((await declaredWith(`, "warningsAreErrors": true`))?.warningsAreErrors).toBe(true);
  expect((await declaredWith(`, "warningsAreErrors": false`))?.warningsAreErrors).toBe(false);
  expect(
    (await badOf(`{"entry": "./main.ts", "theme": "./theme.ts", "language": "en", "warningsAreErrors": "yes"}`))[0],
  ).toEqual(
    expect.objectContaining({ code: "bad-aula-json", message: expect.stringContaining("(warningsAreErrors)") }),
  );
});
