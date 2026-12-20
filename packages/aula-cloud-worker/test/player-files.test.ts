// The player store of a build (src/player-files.ts): the Worker computes the player id from the
// bytes of the tar of aula-npm/ and refuses a player whose id is not `npm.id` of the metadata
// file. R2 is immutable (ADR 33), so a second store of the same player writes no object, and each
// player file is kept one time.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { npmId } from "aula-cloud-core";
import { expect, test } from "vitest";

import { readPlayer, storePlayer } from "../src/player-files.ts";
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
  "lite.html": "<!doctype html>",
  "third-party-licenses.md": "MIT",
};

/** The path and the SHA-256 of each of these files. */
const SUMS = Object.entries(FILES).map(([path, text]) => ({
  path,
  sha256: createHash("sha256").update(text).digest("hex"),
}));

/** A new fake R2 bucket. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a player store uses
const emptyR2 = (): R2Bucket => new FakeR2() as unknown as R2Bucket;

/** A stream of the bytes `tar`. */
const streamOf = (tar: Uint8Array): ReadableStream<Uint8Array> =>
  new Response(new Uint8Array(tar)).body ?? new ReadableStream();

/** The tar of aula-npm/ with these files, as the Container sends it. */
async function makeTar(): Promise<Uint8Array> {
  await using folder = await mkdtempDisposable(join(tmpdir(), "aula-player-"));
  await mkdir(join(folder.path, "assets"));
  for (const [path, text] of Object.entries(FILES)) await writeFile(join(folder.path, path), text);
  const tar = spawnSync("tar", ["-C", folder.path, "-c", "."]);
  if (tar.status !== 0) throw new Error(`tar failed: ${String(tar.stderr)}`);
  return tar.stdout;
}

test("the player id is the SHA-256 of the sha256sum lines of the files, sorted by path", async () => {
  const lines = SUMS.toSorted((a, b) => (a.path < b.path ? -1 : 1))
    .map((file) => `${file.sha256}  ${file.path}\n`)
    .join("");
  const id = createHash("sha256").update(lines).digest("hex");
  expect(await npmId(SUMS)).toBe(id);
  expect(await npmId(SUMS.toReversed())).toBe(id);
});

test("a player is stored one time: a second store of it writes no object", async () => {
  const tar = await makeTar();
  const bucket = new FakeR2();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a player store uses
  const r2 = bucket as unknown as R2Bucket;
  const capabilities = bindingsOf({ BUNDLES: r2 });
  const id = await npmId(SUMS);
  expect(await storePlayer(capabilities, streamOf(tar), id)).toEqual({ _tag: "Right", right: null });
  expect(bucket.writes).toBe(4);
  expect([...bucket.objects.keys()].toSorted()).toEqual(
    [`npm/${id}.json`, ...SUMS.map((file) => `npm/blobs/${file.sha256}`)].toSorted(),
  );
  expect(Object.keys((await readPlayer(capabilities, id)) ?? {}).toSorted()).toEqual(Object.keys(FILES).toSorted());
  expect(await storePlayer(capabilities, streamOf(tar), id)).toEqual({ _tag: "Right", right: null });
  expect(bucket.writes).toBe(4);
});

test("a player whose files do not have the id npm.id is refused, and R2 has no player of that id", async () => {
  const other = "0".repeat(64);
  const bucket = new FakeR2();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a player store uses
  const capabilities = bindingsOf({ BUNDLES: bucket as unknown as R2Bucket });
  const stored = await storePlayer(capabilities, streamOf(await makeTar()), other);
  if (stored._tag === "Right") throw new Error("no refusal");
  expect(stored.left.message).toBe(`the files of aula-npm/ have the id ${await npmId(SUMS)}, not npm.id ${other}`);
  expect(bucket.objects.has(`npm/${other}.json`)).toBe(false);
  expect(await readPlayer(bindingsOf({ BUNDLES: emptyR2() }), other)).toBeNull();
});
