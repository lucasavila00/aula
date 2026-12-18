// The `aula.json` of a root (#1427, #1435, #1433): the lookup (the folder given only, #1589), its two fields (`entry` and `theme`, paths relative to the file), and the load of a
// root folder through them (`loadEntry`: the entry module by its declared name, the theme
// module laid under the entry's theme parts). The `theme` field also takes a package
// specifier (#1444), resolved through the resolver the test injects. Each test builds its
// folders in a temporary folder, with the file capability of Node; the load of a module is a
// plain fake `LoadModule` by URL.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { AulaThumbnail, AulaVideo, m, say, videoRun } from "@beff/aula";

import { getCatalogMemoized, Problems, type AssetsCapability, type RunStorageCapability } from "aula-engine";
import { declaredRoot, loadEntry, type LoadModule } from "../src/node.ts";
import type { FsCapability } from "aula-voice/node";
import { attempt } from "../src/pool.ts";
import { nodeEngine } from "@beff/aula/node";

/** The root bag of a test. */
const tested = await nodeEngine();

const capabilities = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** A temporary base folder with `dirs` (relative) made and `files` (relative path, text)
 * written. The caller disposes it (`await using`). */
async function base(files: ReadonlyMap<string, string>, dirs: readonly string[]) {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-root-"));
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
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map([
      ["aula.json", `{"entry": "src/main.ts", "theme": "./theme.ts", "language": "en"}`],
      ["grp/aula.json", `{"entry": "./index.ts", "theme": "../theme.ts", "language": "en"}`],
    ]),
    [],
  );
  const repo = temp.path;
  const atRoot = await declaredRoot(capabilities, repo, repo);
  expect(atRoot?.entry).toBe(path.join(repo, "src/main.ts"));
  expect(atRoot?.entryWritten).toBe("src/main.ts");
  const nested = await declaredRoot(capabilities, repo, path.join(repo, "grp"));
  expect(nested?.theme).toBe(path.join(repo, "theme.ts"));
  expect(nested?.themeWritten).toBe("../theme.ts");
});

test("a trailing slash or a . segment of the folder given resolves the same", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(new Map([["aula.json", AULA_JSON]]), []);
  const repo = temp.path;
  expect((await declaredRoot(capabilities, repo, `${repo}/./`))?.folder).toBe(repo);
  expect((await declaredRoot(capabilities, repo, `${repo}/videos/..`))?.folder).toBe(repo);
});

test("a theme specifier resolves through the injected resolver, from the folder of aula.json (#1444)", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map([["aula.json", `{"entry": "./main.ts", "theme": "my-kit/theme", "language": "en"}`]]),
    [],
  );
  const repo = temp.path;
  const calls: [string, string][] = [];
  const declared = await declaredRoot(capabilities, repo, repo, async (folder, specifier) => {
    calls.push([folder, specifier]);
    return { _tag: "Right" as const, right: path.join(folder, "node_modules/my-kit/theme.ts") };
  });
  expect(calls).toEqual([[repo, "my-kit/theme"]]);
  expect(declared).toEqual({
    folder: repo,
    file: path.join(repo, "aula.json"),
    entry: path.join(repo, "main.ts"),
    entryWritten: "./main.ts",
    theme: path.join(repo, "node_modules/my-kit/theme.ts"),
    themeWritten: "my-kit/theme",
    themeSpecifier: "my-kit/theme",
    language: "en",
    warningsAreErrors: false,
  });
});

test("relative theme values are never treated as specifiers (#1444)", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["grp/aula.json", `{"entry": "./index.ts", "theme": "../theme.ts", "language": "en"}`],
    ]),
    [],
  );
  const repo = temp.path;
  const calls: string[] = [];
  const resolver = async (_folder: string, specifier: string) => {
    calls.push(specifier);
    throw new Error("a relative theme must not be resolved as a specifier");
  };
  expect((await declaredRoot(capabilities, repo, repo, resolver))?.theme).toBe(path.join(repo, "theme.ts"));
  expect((await declaredRoot(capabilities, repo, path.join(repo, "grp"), resolver))?.theme).toBe(
    path.join(repo, "theme.ts"),
  );
  expect(calls).toEqual([]);
});

test("an unresolvable theme specifier is bad-entry, naming the specifier (#1444)", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map([["aula.json", `{"entry": "./main.ts", "theme": "my-kit/theme", "language": "en"}`]]),
    [],
  );
  const repo = temp.path;
  const expected = [
    expect.objectContaining({
      severity: "error",
      code: "bad-entry",
      message: `aula.json declares theme "my-kit/theme", but it cannot be resolved from .`,
    }),
  ];
  const unresolved = await attempt(
    declaredRoot(capabilities, repo, repo, async () => ({ _tag: "Left" as const, left: "no such package" })),
  );
  if (unresolved._tag === "Right") throw new Error("declaredRoot did not throw");
  if (!(unresolved.left instanceof Problems)) throw unresolved.left;
  expect(unresolved.left.diagnostics).toEqual(expected);
  // A resolver that gives a Left resolves nothing, with the same error.
  const throwing = await attempt(
    declaredRoot(capabilities, repo, repo, async () => ({ _tag: "Left" as const, left: "no such package" })),
  );
  if (throwing._tag === "Right") throw new Error("declaredRoot did not throw");
  if (!(throwing.left instanceof Problems)) throw throwing.left;
  expect(throwing.left.diagnostics).toEqual(expected);
});

test("the host resolver resolves a specifier by its exports, an import-only exports included (#1444)", async () => {
  await using run = await videoRun(await nodeEngine());
  // A plain exports target, by Node resolution anchored at the folder of aula.json.
  await using plain = await base(
    new Map<string, string>([
      ["aula.json", `{"entry": "./main.ts", "theme": "kit-plain/theme", "language": "en"}`],
      ["node_modules/kit-plain/package.json", `{"name": "kit-plain", "exports": {"./theme": "./theme.ts"}}`],
      ["node_modules/kit-plain/theme.ts", ""],
    ]),
    [],
  );
  const plainDeclared = await declaredRoot(capabilities, plain.path, plain.path);
  expect(plainDeclared?.theme).toBe(path.join(plain.path, "node_modules/kit-plain/theme.ts"));
  expect(plainDeclared?.themeSpecifier).toBe("kit-plain/theme");

  // An exports with only an `import` condition, which `require.resolve` refuses: the host
  // resolver falls back to the bundler's reading, so both paths load the same module.
  await using imported = await base(
    new Map<string, string>([
      ["aula.json", `{"entry": "./main.ts", "theme": "kit-import/theme", "language": "en"}`],
      [
        "node_modules/kit-import/package.json",
        `{"name": "kit-import", "exports": {"./theme": {"import": "./theme.mjs"}}}`,
      ],
      ["node_modules/kit-import/theme.mjs", ""],
    ]),
    [],
  );
  expect((await declaredRoot(capabilities, imported.path, imported.path))?.theme).toBe(
    path.join(imported.path, "node_modules/kit-import/theme.mjs"),
  );

  // An `exports` target that is a list: the bundler's reading takes its target.
  await using listed = await base(
    new Map<string, string>([
      ["aula.json", `{"entry": "./main.ts", "theme": "kit-list/theme", "language": "en"}`],
      [
        "node_modules/kit-list/package.json",
        `{"name": "kit-list", "exports": {"./theme": {"import": ["./theme.mjs"]}}}`,
      ],
      ["node_modules/kit-list/theme.mjs", ""],
    ]),
    [],
  );
  expect((await declaredRoot(capabilities, listed.path, listed.path))?.theme).toBe(
    path.join(listed.path, "node_modules/kit-list/theme.mjs"),
  );
});

test("a theme package that gives no target is bad-entry, naming the specifier", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map<string, string>([
      ["aula.json", `{"entry": "./main.ts", "theme": "kit-empty", "language": "en"}`],
      ["node_modules/kit-empty/package.json", `{"name": "kit-empty", "exports": {"./other": "./other.ts"}}`],
      ["node_modules/kit-empty/other.ts", ""],
    ]),
    [],
  );
  const repo = temp.path;
  const result = await attempt(declaredRoot(capabilities, repo, repo));
  if (result._tag === "Right") throw new Error("declaredRoot did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  expect(result.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: `aula.json declares theme "kit-empty", but it cannot be resolved from .`,
    }),
  ]);
});

/** The `bad-aula-json` diagnostics of the `aula.json` of `text` in a temporary base. */
async function badOf(text: string) {
  await using temp = await base(new Map([["aula.json", text]]), []);
  const result = await attempt(declaredRoot(capabilities, temp.path, temp.path));
  if (result._tag === "Right") throw new Error("declaredRoot did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  return result.left.diagnostics;
}

/** The declared root of an `aula.json` with the `bundle` field `bundle` (JSON text). */
const declared = async (bundle: string) => {
  await using temp = await base(
    new Map([["aula.json", `{"entry": "./main.ts", "theme": "./theme.ts", "language": "en", "bundle": ${bundle}}`]]),
    [],
  );
  return await declaredRoot(capabilities, temp.path, temp.path);
};

test('bundle.voices of aula.json is "all" or a list of voice ids; a wrong id lists every known id (#1560)', async () => {
  await using run = await videoRun(await nodeEngine());
  expect((await declared(`{"voices": "all"}`))?.bundle).toEqual({ voices: "all" });
  expect((await declared(`{"voices": ["phonon/hugh"]}`))?.bundle).toEqual({ voices: ["phonon/hugh"] });
  const wrong = await attempt(declared(`{"voices": ["phonon/nope"]}`));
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

/** The declared root of an `aula.json` with the extra text `field` after its language. */
const declaredWith = async (field: string) => {
  await using temp = await base(
    new Map([["aula.json", `{"entry": "./main.ts", "theme": "./theme.ts", "language": "en"${field}}`]]),
    [],
  );
  return await declaredRoot(capabilities, temp.path, temp.path);
};

test("warningsAreErrors of aula.json is true or false, and false when it is not set (#1652)", async () => {
  await using run = await videoRun(await nodeEngine());
  expect((await declaredWith(""))?.warningsAreErrors).toBe(false);
  expect((await declaredWith(`, "warningsAreErrors": true`))?.warningsAreErrors).toBe(true);
  expect((await declaredWith(`, "warningsAreErrors": false`))?.warningsAreErrors).toBe(false);
  expect(
    (await badOf(`{"entry": "./main.ts", "theme": "./theme.ts", "language": "en", "warningsAreErrors": "yes"}`))[0],
  ).toEqual(
    expect.objectContaining({ code: "bad-aula-json", message: expect.stringContaining("(warningsAreErrors)") }),
  );
});

/** A fake `LoadModule`: the module of each URL suffix in `bySuffix` (a thrown error fails). */
const loaderOf =
  (bySuffix: ReadonlyMap<string, unknown>): LoadModule =>
  (url) => {
    for (const [suffix, value] of bySuffix) {
      if (url.endsWith(suffix)) {
        return value instanceof Error ? Promise.reject(value) : Promise.resolve({ default: value });
      }
    }
    return Promise.reject(new Error(`unexpected load: ${url}`));
  };

/** A minimal video module export. */
const aVideo = (id: string) =>
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id,
    title: say`V`,
    music: false,
    chapters: [],
  });

/** The fake resolver of the specifier tests (#1444): `my-kit/theme` from its folder. */
const kitThemeFile = async (folder: string) => ({
  _tag: "Right" as const,
  right: path.join(folder, "node_modules/my-kit/theme.ts"),
});

test("a missing entry file is bad-entry, naming aula.json", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map([["aula.json", `{"entry": "./gone.ts", "theme": "./theme.ts", "language": "en"}`]]),
    [],
  );
  const repo = temp.path;
  const result = await attempt(
    loadEntry(capabilities, loaderOf(new Map<string, unknown>()), repo, repo, [], undefined),
  );
  if (result._tag === "Right") throw new Error("loadEntry did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  expect(result.left.diagnostics).toEqual([
    expect.objectContaining({
      severity: "error",
      code: "bad-entry",
      message: `aula.json declares entry "./gone.ts", but gone.ts does not exist`,
    }),
  ]);
});

test("a missing theme file is bad-entry, naming aula.json", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["main.ts", ""],
    ]),
    [],
  );
  const repo = temp.path;
  const result = await attempt(
    loadEntry(capabilities, loaderOf(new Map<string, unknown>([["main.ts", aVideo("v")]])), repo, repo, [], undefined),
  );
  if (result._tag === "Right") throw new Error("loadEntry did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  expect(result.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: `aula.json declares theme "./theme.ts", but theme.ts does not exist`,
    }),
  ]);
});

test("a theme specifier module that is not a theme part is bad-entry, naming the specifier (#1444)", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map<string, string>([
      ["aula.json", `{"entry": "./main.ts", "theme": "my-kit/theme", "language": "en"}`],
      ["main.ts", ""],
      ["node_modules/my-kit/theme.ts", ""],
    ]),
    [],
  );
  const repo = temp.path;
  const attemptLoad = (theme: unknown) =>
    attempt(
      loadEntry(
        capabilities,
        loaderOf(
          new Map<string, unknown>([
            ["main.ts", aVideo("v")],
            ["theme.ts", theme],
          ]),
        ),
        repo,
        repo,
        [],
        kitThemeFile,
      ),
    );
  const notAPart = await attemptLoad(42);
  if (notAPart._tag === "Right") throw new Error("loadEntry did not throw");
  if (!(notAPart.left instanceof Problems)) throw notAPart.left;
  expect(notAPart.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: `aula.json declares theme "my-kit/theme": the theme must be an object of groups`,
    }),
  ]);
  const badField = await attemptLoad({ picture: { ink: 0 } });
  if (badField._tag === "Right") throw new Error("loadEntry did not throw");
  if (!(badField.left instanceof Problems)) throw badField.left;
  expect(badField.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: expect.stringContaining(`aula.json declares theme "my-kit/theme": theme.picture.ink must be a colour`),
    }),
  ]);
});

test("a theme module that is not a theme part is bad-entry, naming aula.json", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["main.ts", ""],
      ["theme.ts", ""],
    ]),
    [],
  );
  const repo = temp.path;
  const notAPart = await attempt(
    loadEntry(
      capabilities,
      loaderOf(
        new Map<string, unknown>([
          ["main.ts", aVideo("v")],
          ["theme.ts", 42],
        ]),
      ),
      repo,
      repo,
      [],
      undefined,
    ),
  );
  if (notAPart._tag === "Right") throw new Error("loadEntry did not throw");
  if (!(notAPart.left instanceof Problems)) throw notAPart.left;
  expect(notAPart.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: `aula.json declares theme "./theme.ts": the theme must be an object of groups`,
    }),
  ]);

  const badField = await attempt(
    loadEntry(
      capabilities,
      loaderOf(
        new Map<string, unknown>([
          ["main.ts", aVideo("v")],
          ["theme.ts", { picture: { ink: 0 } }],
        ]),
      ),
      repo,
      repo,
      [],
      undefined,
    ),
  );
  if (badField._tag === "Right") throw new Error("loadEntry did not throw");
  if (!(badField.left instanceof Problems)) throw badField.left;
  expect(badField.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: expect.stringContaining(`aula.json declares theme "./theme.ts": theme.picture.ink must be a colour`),
    }),
  ]);
});

test("an entry module that fails to load throws its error as it is", async () => {
  await using run = await videoRun(await nodeEngine());
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["main.ts", ""],
      ["theme.ts", ""],
    ]),
    [],
  );
  const repo = temp.path;
  const result = await attempt(
    loadEntry(
      capabilities,
      loaderOf(new Map<string, unknown>([["main.ts", new Error("kaboom")]])),
      repo,
      repo,
      [],
      undefined,
    ),
  );
  if (result._tag === "Right") throw new Error("loadEntry did not throw");
  expect(result.left).toBeInstanceOf(Error);
  expect(result.left).not.toBeInstanceOf(Problems);
  expect(result.left instanceof Error ? result.left.message : "").toBe("kaboom");
});
