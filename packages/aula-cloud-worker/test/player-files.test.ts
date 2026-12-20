// The player store of a build (src/player-files.ts): the player id comes from `player.files` of
// the metadata file, each file of the tar is checked against that list, R2 is immutable (ADR 33),
// so a second store of the same player writes no object, and each player file is kept one time.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vitest";

import { playerId, readPlayer, storePlayer } from "../src/player-files.ts";
import { bindingsOf } from "./capabilities.ts";

/** A plain fake R2 that keeps its objects and honours `If-None-Match: *`: a put of a key that it
 * has gives null and changes nothing. */
class FakeR2 {
  readonly objects = new Map<string, Uint8Array>();
  writes = 0;

  async get(key: string): Promise<unknown> {
    const bytes = this.objects.get(key);
    return bytes == null ? null : { json: () => new Response(bytes).json() };
  }

  async put(key: string, value: string | Uint8Array, options: { readonly onlyIf: Headers }): Promise<unknown> {
    if (options.onlyIf.get("If-None-Match") === "*" && this.objects.has(key)) return null;
    this.objects.set(key, typeof value === "string" ? new TextEncoder().encode(value) : value);
    this.writes += 1;
    return {};
  }
}

const FILES: Readonly<Record<string, string>> = {
  "assets/app.js": "console.log(1);",
  "isolation.js": "self;",
  "lite.html": "<!doctype html>",
};

/** `player.files` of the metadata file of these files. */
const LISTED = Object.entries(FILES).map(([path, text]) => ({
  path,
  sha256: createHash("sha256").update(text).digest("hex"),
  bytes: new TextEncoder().encode(text).length,
}));

/** A new fake R2 bucket. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a player store uses
const emptyR2 = (): R2Bucket => new FakeR2() as unknown as R2Bucket;

/** A stream of the bytes `tar`. */
const streamOf = (tar: Uint8Array): ReadableStream<Uint8Array> =>
  new Response(new Uint8Array(tar)).body ?? new ReadableStream();

/** The tar of the player files. */
async function makeTar(): Promise<Uint8Array> {
  await using folder = await mkdtempDisposable(join(tmpdir(), "aula-player-"));
  await mkdir(join(folder.path, "assets"));
  for (const [path, text] of Object.entries(FILES)) await writeFile(join(folder.path, path), text);
  const tar = spawnSync("tar", ["-C", folder.path, "-c", "./assets/app.js", "./isolation.js", "./lite.html"]);
  if (tar.status !== 0) throw new Error(`tar failed: ${String(tar.stderr)}`);
  return tar.stdout;
}

test("the player id is the SHA-256 of the sha256sum lines of player.files, sorted by path", async () => {
  const lines = LISTED.map((file) => `${file.sha256}  ${file.path}\n`)
    .toSorted()
    .join("");
  const id = createHash("sha256").update(lines).digest("hex");
  expect(await playerId(LISTED)).toBe(id);
  expect(await playerId(LISTED.toReversed())).toBe(id);
});

test("a player is stored one time: a second store of it writes no object", async () => {
  const tar = await makeTar();
  const bucket = new FakeR2();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a player store uses
  const r2 = bucket as unknown as R2Bucket;
  const capabilities = bindingsOf({ BUNDLES: r2 });
  const id = await playerId(LISTED);
  expect(await storePlayer(capabilities, streamOf(tar), LISTED, id)).toEqual({ _tag: "Right", right: null });
  expect(bucket.writes).toBe(4);
  expect(Object.keys((await readPlayer(capabilities, id)) ?? {}).toSorted()).toEqual(Object.keys(FILES).toSorted());
  expect(await storePlayer(capabilities, streamOf(tar), LISTED, id)).toEqual({ _tag: "Right", right: null });
  expect(bucket.writes).toBe(4);
});

test("a player file that is not in player.files, or has other bytes, or is absent is refused", async () => {
  const tar = await makeTar();
  const refusal = async (files: typeof LISTED): Promise<string> => {
    const stored = await storePlayer(bindingsOf({ BUNDLES: emptyR2() }), streamOf(tar), files, await playerId(files));
    if (stored._tag === "Right") throw new Error("no refusal");
    return stored.left.message;
  };
  expect(await refusal(LISTED.filter((file) => file.path !== "isolation.js"))).toBe(
    "isolation.js is not a player file of the metadata file",
  );
  expect(
    await refusal(LISTED.map((file) => (file.path === "lite.html" ? { ...file, sha256: "0".repeat(64) } : file))),
  ).toBe("the player file lite.html does not have the SHA-256 and the size of the metadata file");
  expect(await refusal([...LISTED, { path: "more.js", sha256: "0".repeat(64), bytes: 1 }])).toBe(
    "the site has no player file more.js",
  );
});
