// The `not-root` refusal (#1427): a folder that an `aula.json` does not declare as its root
// is refused before anything runs, with the command that selects its video on the declared
// root (`--video <id>`); the root itself runs, and a folder with no `aula.json` above it is
// `no-aula-json`. `fixtures/aula.json` and `fixtures/pages/aula.json` declare their folders.
import { mkdir, writeFile } from "node:fs/promises";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { Problems } from "aula-engine";
import { attempt } from "aula-project";

import { parseArgs, type CommandName } from "../src/args.ts";
import type { FsCapability } from "aula-voice/node";
import { testFs } from "./fixtures/capabilities.ts";
import { refuseNotRoot } from "../src/run.ts";
import { loadEntry } from "../src/video.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const capabilities = Capabilities.create<FsCapability>({ fs: testFs });

/** The diagnostic `refuseNotRoot` throws for `command` on `folder` (from `cwd`), parsed from
 * `argv`. */
async function refused(cwd: string, command: CommandName, folder: string, argv: readonly string[]) {
  const result = await attempt(
    refuseNotRoot(capabilities, cwd, command, path.resolve(cwd, folder), parseArgs(command, [...argv])),
  );
  if (result._tag === "Right") throw new Error("refuseNotRoot did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  return result.left.diagnostics;
}

test("a video folder under a declared root is refused with the plan's message, before anything runs", async () => {
  expect(await refused(ROOT, "check", "fixtures/first-video", ["fixtures/first-video"])).toEqual([
    expect.objectContaining({
      severity: "error",
      code: "not-root",
      message:
        "fixtures/first-video is not the root that fixtures/aula.json declares: run aula check fixtures --video first-video",
    }),
  ]);
});

test("the command line's --video is kept, and chapters stay after it", async () => {
  const [diagnostic] = await refused(ROOT, "timeline", "fixtures/first-video", [
    "fixtures/first-video",
    "double-the-side",
    "--video",
    "first-video",
  ]);
  expect(diagnostic?.message).toBe(
    "fixtures/first-video is not the root that fixtures/aula.json declares: run aula timeline fixtures --video first-video double-the-side",
  );
});

test("preview keeps its output folder before --video, and its chapters after", async () => {
  const [diagnostic] = await refused(ROOT, "preview", "fixtures/first-video", [
    "fixtures/first-video",
    "out",
    "double-the-side",
  ]);
  expect(diagnostic?.message).toBe(
    "fixtures/first-video is not the root that fixtures/aula.json declares: run aula preview fixtures out --video first-video double-the-side",
  );
});

test("a series that is not the root gives no --video: its videos are not one", async () => {
  const [diagnostic] = await refused(ROOT, "check", "fixtures/short", ["fixtures/short"]);
  expect(diagnostic?.message).toBe(
    "fixtures/short is not the root that fixtures/aula.json declares: run aula check fixtures",
  );
});

test("the declared roots themselves pass, each one", async () => {
  await expect(
    refuseNotRoot(capabilities, ROOT, "check", path.join(ROOT, "fixtures"), parseArgs("check", ["fixtures"])),
  ).resolves.toBeUndefined();
  await expect(
    refuseNotRoot(
      capabilities,
      ROOT,
      "check",
      path.join(ROOT, "fixtures/pages"),
      parseArgs("check", ["fixtures/pages"]),
    ),
  ).resolves.toBeUndefined();
  // The nested series with its own aula.json is its own root (the nearest file wins).
  await expect(
    refuseNotRoot(capabilities, ROOT, "check", path.join(ROOT, "fixtures/kit-logo"), parseArgs("check", ["x"])),
  ).resolves.toBeUndefined();
  // fixtures/series is its own root too (the web tests build its site by spawning `aula site`).
  await expect(
    refuseNotRoot(capabilities, ROOT, "check", path.join(ROOT, "fixtures/series"), parseArgs("check", ["x"])),
  ).resolves.toBeUndefined();
});

test("a video folder under fixtures/series is refused toward fixtures/series, its nearest root", async () => {
  const [diagnostic] = await refused(ROOT, "check", "fixtures/series/01-start-here", ["fixtures/series/01-start-here"]);
  expect(diagnostic?.message).toBe(
    "fixtures/series/01-start-here is not the root that fixtures/series/aula.json declares: run aula check fixtures/series --video start-here",
  );
});

test("a folder under fixtures/kit-logo is refused toward kit-logo, its nearest root", async () => {
  const [diagnostic] = await refused(ROOT, "check", "fixtures/kit-logo/talk", ["fixtures/kit-logo/talk"]);
  expect(diagnostic?.message).toBe(
    "fixtures/kit-logo/talk is not the root that fixtures/kit-logo/aula.json declares: run aula check fixtures/kit-logo --video talk",
  );
});

test("a folder with no aula.json above it is no-aula-json, with the aula.json to create", async () => {
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-no-root-"));
  await writeFile(path.join(temp.path, "index.ts"), "export default 1;\n");
  await expect(
    refuseNotRoot(capabilities, temp.path, "check", temp.path, parseArgs("check", ["."])),
  ).resolves.toBeUndefined();
  await expect(loadEntry(capabilities, temp.path, temp.path)).rejects.toMatchObject({
    diagnostics: [
      {
        code: "no-aula-json",
        message: "no aula.json in .",
        hint: 'create ./aula.json: {"entry": "./video.ts", "theme": "./theme.ts", "language": "en"}. "entry" names the module whose default export is AulaVideo(...) or AulaSeries(...). Refer to https://github.com/lucasavila00/aula/blob/main/docs/agents/cli.md#arguments',
      },
    ],
  });
});

test("the pt-BR and es-419 roots pass, and a language other than en, pt-BR and es-419 is bad-aula-json naming aula.json", async () => {
  // The declared pt-BR (#1429) and es-419 (#1418) roots themselves pass.
  for (const folder of ["fixtures/language-pt-br", "fixtures/language-es"]) {
    await expect(
      refuseNotRoot(capabilities, ROOT, "check", path.join(ROOT, folder), parseArgs("check", [folder])),
    ).resolves.toBeUndefined();
  }
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-root-lang-"));
  const base = temp.path;
  await mkdir(path.join(base, "vid"));
  // A bare `"es"` is not a language of aula: Spanish is `"es-419"`, with no alias.
  for (const language of [`"es"`, `"en-GB"`, `1`, `null`]) {
    await writeFile(
      path.join(base, "aula.json"),
      `{"entry": "./index.ts", "theme": "./theme.ts", "language": ${language}}`,
    );
    expect(await refused(base, "check", "vid", ["vid"])).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "bad-aula-json",
        message: `aula.json: (language) expected one of "en", "es-419", "pt-BR"..., received: ${language}`,
      }),
    ]);
  }
  // And `"pt-BR"` and `"es-419"` themselves are accepted.
  for (const language of [`"pt-BR"`, `"es-419"`]) {
    await writeFile(
      path.join(base, "aula.json"),
      `{"entry": "./index.ts", "theme": "./theme.ts", "language": ${language}}`,
    );
    await expect(refuseNotRoot(capabilities, base, "check", base, parseArgs("check", ["."]))).resolves.toBeUndefined();
  }
});

test("a malformed aula.json stops the command with bad-aula-json", async () => {
  await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-root-"));
  const base = temp.path;
  await writeFile(
    path.join(base, "aula.json"),
    `{"entry": "./index.ts", "theme": "./theme.ts", "language": "en", "extra": 1}`,
  );
  await mkdir(path.join(base, "vid"));
  expect(await refused(base, "check", "vid", ["vid"])).toEqual([
    expect.objectContaining({
      severity: "error",
      code: "bad-aula-json",
      message: `aula.json: (extra) extra property. Allowed: "bundle", "entry", "language", "theme", received: 1`,
    }),
  ]);
});
