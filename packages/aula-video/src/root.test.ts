// The `aula.json` of a root (#1427, #1435, #1433): the lookup (nearest file wins, the `.git`
// stop), its two fields (`entry` and `theme`, paths relative to the file), and the load of a
// root folder through them (`loadIndex`: the entry module by any name, the theme module laid
// under the entry's theme parts). Each test builds its folders in a temporary folder, with the
// file capability of Node; the load of a module is a plain fake `LoadModule` by URL.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { AulaSeries, AulaVideo, seriesVideos, say } from "@beff/aula-core";

import { Problems } from "./diagnostics.ts";
import { declaredRoot, loadIndex, type FsCapability, type LoadModule } from "./node.ts";
import { attempt } from "./pool.ts";

const capabilities = Capabilities.create<FsCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
});

/** A temporary base folder with `dirs` (relative) made and `files` (relative path, text)
 * written. The caller disposes it (`await using`). */
async function base(files: ReadonlyMap<string, string>, dirs: readonly string[] = []) {
  const temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-root-"));
  for (const dir of dirs) await fs.mkdir(path.join(temp.path, dir), { recursive: true });
  for (const [file, text] of files) {
    const at = path.join(temp.path, file);
    await fs.mkdir(path.dirname(at), { recursive: true });
    await fs.writeFile(at, text);
  }
  return temp;
}

/** The `aula.json` of the `{"entry": "./main.ts", "theme": "./theme.ts"}` shape. */
const AULA_JSON = `{"entry": "./main.ts", "theme": "./theme.ts"}`;

test("found at the folder given, and at a parent: the folder is the root, entry and theme resolve from it", async () => {
  await using temp = await base(new Map([["aula.json", AULA_JSON]]));
  const repo = temp.path;
  expect(await declaredRoot(capabilities, repo, repo)).toEqual({
    folder: repo,
    file: path.join(repo, "aula.json"),
    entry: path.join(repo, "main.ts"),
    entryWritten: "./main.ts",
    theme: path.join(repo, "theme.ts"),
    themeWritten: "./theme.ts",
  });
  expect((await declaredRoot(capabilities, repo, path.join(repo, "videos/intro")))?.folder).toBe(repo);
});

test("the nearest aula.json wins", async () => {
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["grp/aula.json", AULA_JSON],
    ]),
  );
  const repo = temp.path;
  expect((await declaredRoot(capabilities, repo, path.join(repo, "grp/v")))?.folder).toBe(path.join(repo, "grp"));
});

test("the walk stops after the first folder with a .git, and at the filesystem root", async () => {
  await using temp = await base(new Map([["aula.json", AULA_JSON]]), ["repo/.git", "repo/sub/deep"]);
  // The aula.json above the .git folder is never consulted.
  expect(await declaredRoot(capabilities, temp.path, path.join(temp.path, "repo/sub/deep"))).toBeNull();
  // Nothing anywhere: the walk ends at the filesystem root.
  await using empty = await base(new Map(), ["x/y"]);
  expect(await declaredRoot(capabilities, empty.path, path.join(empty.path, "x/y"))).toBeNull();
});

test("an aula.json in the folder with the .git is read before the walk stops there", async () => {
  await using temp = await base(new Map([["repo/aula.json", AULA_JSON]]), ["repo/.git"]);
  const repo = path.join(temp.path, "repo");
  expect((await declaredRoot(capabilities, temp.path, repo))?.folder).toBe(repo);
});

test("entry and theme resolve from the folder of the file, in subfolders and above it", async () => {
  await using temp = await base(
    new Map([
      ["aula.json", `{"entry": "src/main.ts", "theme": "./theme.ts"}`],
      ["grp/aula.json", `{"entry": "./index.ts", "theme": "../theme.ts"}`],
    ]),
  );
  const repo = temp.path;
  const atRoot = await declaredRoot(capabilities, repo, path.join(repo, "other"));
  expect(atRoot?.entry).toBe(path.join(repo, "src/main.ts"));
  expect(atRoot?.entryWritten).toBe("src/main.ts");
  const nested = await declaredRoot(capabilities, repo, path.join(repo, "grp/v"));
  expect(nested?.theme).toBe(path.join(repo, "theme.ts"));
  expect(nested?.themeWritten).toBe("../theme.ts");
});

test("a trailing slash or a . segment of the folder given resolves the same", async () => {
  await using temp = await base(new Map([["aula.json", AULA_JSON]]));
  const repo = temp.path;
  expect((await declaredRoot(capabilities, repo, `${repo}/./videos/`))?.folder).toBe(repo);
  expect((await declaredRoot(capabilities, repo, path.join(repo, "videos/../intro")))?.folder).toBe(repo);
});

/** The `bad-aula-json` diagnostics of the `aula.json` of `text` in a temporary base. */
async function badOf(text: string) {
  await using temp = await base(new Map([["aula.json", text]]));
  const result = await attempt(declaredRoot(capabilities, temp.path, path.join(temp.path, "v")));
  if (result._tag === "Right") throw new Error("declaredRoot did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  return result.left.diagnostics;
}

test("a malformed aula.json is bad-aula-json, before anything runs", async () => {
  expect(await badOf("not json")).toEqual([
    expect.objectContaining({ severity: "error", code: "bad-aula-json", message: "aula.json: invalid JSON" }),
  ]);
  expect(await badOf(`["."]`)).toEqual([
    expect.objectContaining({ message: `aula.json: expected {"entry": "<module>", "theme": "<module>"}` }),
  ]);
  expect(await badOf(`{}`)).toEqual([expect.objectContaining({ message: `aula.json: missing "entry"` })]);
  expect(await badOf(`{"entry": 3, "theme": "./theme.ts"}`)).toEqual([
    expect.objectContaining({ message: `aula.json: "entry" must be a string` }),
  ]);
  expect(await badOf(`{"entry": "./main.ts"}`)).toEqual([
    expect.objectContaining({ message: `aula.json: missing "theme"` }),
  ]);
  expect(await badOf(`{"entry": "./main.ts", "theme": 3}`)).toEqual([
    expect.objectContaining({ message: `aula.json: "theme" must be a string` }),
  ]);
  expect(await badOf(`{"entry": "./main.ts", "theme": "./theme.ts", "extra": 1}`)).toEqual([
    expect.objectContaining({ message: `aula.json: unexpected field "extra"` }),
  ]);
  // The field of #1427 is gone: `root` is an unexpected field now.
  expect(await badOf(`{"root": "."}`)).toEqual([
    expect.objectContaining({ message: `aula.json: unexpected field "root"` }),
  ]);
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
const aVideo = (id = "v") => AulaVideo({ id, title: say`V`, music: false, chapters: [] });

test("loadIndex loads the entry by its declared name (not index.ts) and applies the root theme under the series part", async () => {
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["main.ts", ""],
      ["theme.ts", ""],
    ]),
  );
  const repo = temp.path;
  const series = AulaSeries({
    id: "s",
    title: "S",
    theme: { picture: { background: "#202020", accent: "#FF0000" } },
    videos: [aVideo()],
  });
  const loaded = await loadIndex(
    capabilities,
    loaderOf(
      new Map<string, unknown>([
        ["main.ts", series],
        ["theme.ts", { picture: { background: "#101010", ink: "#111111" } }],
      ]),
    ),
    repo,
    repo,
  );
  const [first] = seriesVideos(loaded).videos;
  // The root theme gives ink; the series part wins background per field; accent is the series'.
  expect(first?.video.theme.picture).toMatchObject({ background: "#202020", ink: "#111111", accent: "#FF0000" });
});

test("loadIndex with no aula.json keeps the index.ts convention and no root theme", async () => {
  await using temp = await base(new Map([["index.ts", ""]]));
  const repo = temp.path;
  const loaded = await loadIndex(
    capabilities,
    loaderOf(new Map<string, unknown>([["index.ts", aVideo()]])),
    repo,
    repo,
  );
  if (!("ownTheme" in loaded)) throw new Error("not a video");
  expect(loaded.theme.picture.background).not.toBe("#101010");
});

test("a missing entry file is bad-entry, naming aula.json", async () => {
  await using temp = await base(new Map([["aula.json", `{"entry": "./gone.ts", "theme": "./theme.ts"}`]]));
  const repo = temp.path;
  const result = await attempt(loadIndex(capabilities, loaderOf(new Map<string, unknown>()), repo, repo));
  if (result._tag === "Right") throw new Error("loadIndex did not throw");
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
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["main.ts", ""],
    ]),
  );
  const repo = temp.path;
  const result = await attempt(
    loadIndex(capabilities, loaderOf(new Map<string, unknown>([["main.ts", aVideo()]])), repo, repo),
  );
  if (result._tag === "Right") throw new Error("loadIndex did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  expect(result.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: `aula.json declares theme "./theme.ts", but theme.ts does not exist`,
    }),
  ]);
});

test("an entry whose default export is not a video or series is not-entry, naming aula.json", async () => {
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["main.ts", ""],
      ["theme.ts", ""],
    ]),
  );
  const repo = temp.path;
  const result = await attempt(
    loadIndex(capabilities, loaderOf(new Map<string, unknown>([["main.ts", 42]])), repo, repo),
  );
  if (result._tag === "Right") throw new Error("loadIndex did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  expect(result.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "not-entry",
      message: `the default export of main.ts is not an AulaVideo or an AulaSeries, as aula.json declares it as entry`,
    }),
  ]);
});

test("a theme module that is not a theme part is bad-entry, naming aula.json", async () => {
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["main.ts", ""],
      ["theme.ts", ""],
    ]),
  );
  const repo = temp.path;
  const notAPart = await attempt(
    loadIndex(
      capabilities,
      loaderOf(
        new Map<string, unknown>([
          ["main.ts", aVideo()],
          ["theme.ts", 42],
        ]),
      ),
      repo,
      repo,
    ),
  );
  if (notAPart._tag === "Right") throw new Error("loadIndex did not throw");
  if (!(notAPart.left instanceof Problems)) throw notAPart.left;
  expect(notAPart.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: `aula.json declares theme "./theme.ts": the theme must be an object of groups`,
    }),
  ]);

  const badField = await attempt(
    loadIndex(
      capabilities,
      loaderOf(
        new Map<string, unknown>([
          ["main.ts", aVideo()],
          ["theme.ts", { picture: { ink: 0 } }],
        ]),
      ),
      repo,
      repo,
    ),
  );
  if (badField._tag === "Right") throw new Error("loadIndex did not throw");
  if (!(badField.left instanceof Problems)) throw badField.left;
  expect(badField.left.diagnostics).toEqual([
    expect.objectContaining({
      code: "bad-entry",
      message: expect.stringContaining(`aula.json declares theme "./theme.ts": theme.picture.ink must be a colour`),
    }),
  ]);
});

test("an entry module that fails to load names aula.json on its first diagnostic", async () => {
  await using temp = await base(
    new Map([
      ["aula.json", AULA_JSON],
      ["main.ts", ""],
      ["theme.ts", ""],
    ]),
  );
  const repo = temp.path;
  const result = await attempt(
    loadIndex(capabilities, loaderOf(new Map<string, unknown>([["main.ts", new Error("kaboom")]])), repo, repo),
  );
  if (result._tag === "Right") throw new Error("loadIndex did not throw");
  if (!(result.left instanceof Problems)) throw result.left;
  expect(result.left.diagnostics[0]?.message).toContain(`aula.json declares entry "./main.ts": `);
  expect(result.left.diagnostics[0]?.message).toContain("kaboom");
});
