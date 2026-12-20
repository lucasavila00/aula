// The player store of a build (src/player-files.ts): R2 is immutable (ADR 33), so a second store
// of the same player writes no object, and each player file is kept one time.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vitest";

import { readPlayer, storePlayer } from "../src/player-files.ts";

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

/** The tar of the player files and their player id: the SHA-256 of the `sha256sum` lines. */
async function playerTar(): Promise<{ readonly body: ReadableStream<Uint8Array>; readonly id: string }> {
  await using folder = await mkdtempDisposable(join(tmpdir(), "aula-player-"));
  await mkdir(join(folder.path, "assets"));
  for (const [path, text] of Object.entries(FILES)) await writeFile(join(folder.path, path), text);
  const tar = spawnSync("tar", ["-C", folder.path, "-c", "./assets", "./isolation.js", "./lite.html"]);
  if (tar.status !== 0) throw new Error(`tar failed: ${String(tar.stderr)}`);
  const lines = Object.keys(FILES)
    .toSorted()
    .map(
      (path) =>
        `${createHash("sha256")
          .update(FILES[path] ?? "")
          .digest("hex")}  ${path}\n`,
    )
    .join("");
  const id = createHash("sha256").update(lines).digest("hex");
  return { body: new Response(new Uint8Array(tar.stdout)).body ?? new ReadableStream(), id };
}

test("a player is stored one time: a second store of it writes no object", async () => {
  const bucket = new FakeR2();
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a player store uses
  const r2 = bucket as unknown as R2Bucket;
  const isPlayerFile = (path: string): boolean => Object.hasOwn(FILES, path);
  const first = await playerTar();
  expect(await storePlayer(r2, first.body, first.id, isPlayerFile)).toEqual({ _tag: "Right", right: null });
  expect(bucket.writes).toBe(4);
  expect(Object.keys((await readPlayer(r2, first.id)) ?? {}).toSorted()).toEqual(Object.keys(FILES).toSorted());

  const second = await playerTar();
  expect(await storePlayer(r2, second.body, second.id, isPlayerFile)).toEqual({ _tag: "Right", right: null });
  expect(bucket.writes).toBe(4);
});
