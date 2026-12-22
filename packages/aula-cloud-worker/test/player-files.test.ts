// The copy of a player from npm (src/player-files.ts): what npm can give that is not the player of the
// version. R2 then has no record of the player, and no file with other bytes. A copy that stopped leaves
// its files, and the next one completes the player. The cloud tests of the web tests check a copy from
// the packed CLI.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Capabilities } from "@beff/diy";
import type { AulaPlayer } from "aula-cloud-core";
import { expect, test } from "vitest";

import type { FetchCapability } from "../src/capabilities.ts";
import { storePlayer } from "../src/player-files.ts";
import { bindingsOf, clockAt, NOW } from "./capabilities.ts";

const sha256 = (text: string | Uint8Array): string => createHash("sha256").update(text).digest("hex");

/** A plain fake R2 that keeps its objects, honours `If-None-Match: *` and refuses bytes with another
 * SHA-256 than the put names. */
class FakeR2 {
  readonly objects = new Map<string, string>();

  async get(key: string): Promise<unknown> {
    const text = this.objects.get(key);
    return text == null ? null : { json: () => new Response(text).json() };
  }

  async put(
    key: string,
    value: string | Uint8Array,
    options: { readonly onlyIf: Headers; readonly sha256?: string | null | undefined },
  ): Promise<unknown> {
    if (options.sha256 != null && options.sha256 !== sha256(value)) throw new Error("the SHA-256 did not match");
    if (options.onlyIf.get("If-None-Match") === "*" && this.objects.has(key)) return null;
    this.objects.set(key, typeof value === "string" ? value : new TextDecoder().decode(value));
    return {};
  }
}

/** The files of the package: the player has the engine at two paths, and not the CLI. */
const FILES: Readonly<Record<string, string>> = {
  "dist/src/cli.js": "the CLI",
  "dist/src/engine.wasm": "the engine",
  "dist/web/lite.html": "<!doctype html>",
};
const listed = (file: string) => ({ file, sha256: sha256(FILES[file] ?? "") });
const PLAYER: AulaPlayer = {
  lite: "lite-1.html",
  files: {
    "assets/engine-1.wasm": listed("dist/src/engine.wasm"),
    "assets/engine-2.wasm": listed("dist/src/engine.wasm"),
    "lite-1.html": listed("dist/web/lite.html"),
  },
};

/** A fake npm whose answer for aula 1.2.3 is `answer`, with the archive of `files`, and the URLs asked. */
async function npm(answer: object, files: Readonly<Record<string, string>>) {
  await using folder = await mkdtempDisposable(join(tmpdir(), "aula-npm-"));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(folder.path, "package", path, ".."), { recursive: true });
    await writeFile(join(folder.path, "package", path), text);
  }
  const tar = spawnSync("tar", ["-C", folder.path, "-cz", "package"]);
  if (tar.status !== 0) throw new Error(`tar failed: ${String(tar.stderr)}`);
  const asked: string[] = [];
  const http: Capabilities<FetchCapability> = Capabilities.create<FetchCapability>({
    http: async (input) => {
      const url = input instanceof Request ? input.url : input.toString();
      asked.push(url);
      if (url === "https://registry.npmjs.org/@beff/aula-cli/1.2.3") return Response.json(answer);
      if (url === "https://npm.example/aula-cli.tgz") return new Response(new Uint8Array(tar.stdout));
      return new Response("not found", { status: 404 });
    },
  });
  return { asked, http };
}

const ANSWER = { version: "1.2.3", dist: { tarball: "https://npm.example/aula-cli.tgz" }, aulaPlayer: PLAYER };

/** Copies the player of aula 1.2.3 from `fake` to `bucket`. */
const copy = (bucket: FakeR2, fake: { readonly http: Capabilities<FetchCapability> }) =>
  storePlayer(
    Capabilities.merge(
      Capabilities.merge(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a copy uses
        bindingsOf({ BUNDLES: bucket as unknown as R2Bucket }),
        clockAt(() => NOW),
      ),
      fake.http,
    ),
    "1.2.3",
  );

test("a copy that stopped has no record; the next one completes the player, and then R2 is enough", async () => {
  const bucket = new FakeR2();
  const wrong = await npm(ANSWER, { ...FILES, "dist/web/lite.html": "other bytes" });
  await expect(copy(bucket, wrong)).rejects.toThrow("the SHA-256 did not match");
  expect([...bucket.objects.keys()].toSorted()).toEqual([
    "npm/1.2.3/assets/engine-1.wasm",
    "npm/1.2.3/assets/engine-2.wasm",
  ]);

  const fake = await npm(ANSWER, FILES);
  expect(await copy(bucket, fake)).toEqual({ _tag: "Right", right: null });
  expect(Object.fromEntries(bucket.objects)).toEqual({
    "npm/1.2.3/assets/engine-1.wasm": "the engine",
    "npm/1.2.3/assets/engine-2.wasm": "the engine",
    "npm/1.2.3/lite-1.html": "<!doctype html>",
    "npm/1.2.3.json": '{"lite":"lite-1.html"}',
  });
  expect(fake.asked).toHaveLength(2);
  expect(await copy(bucket, fake)).toEqual({ _tag: "Right", right: null });
  expect(fake.asked).toHaveLength(2);
});

test("a version that npm does not have is refused with no record", async () => {
  const bucket = new FakeR2();
  const http = Capabilities.create<FetchCapability>({ http: async () => new Response("not found", { status: 404 }) });
  const stored = await copy(bucket, { http });
  expect(stored).toMatchObject({
    _tag: "Left",
    left: { message: "npm has no @beff/aula-cli@1.2.3: use a version of aula that is on npm" },
  });
  expect(bucket.objects.size).toBe(0);
});

test("a package that is not the version, or that does not have its player, is refused with no record", async () => {
  const { "dist/web/lite.html": _lite, ...noLite } = FILES;
  for (const [answer, files, why] of [
    [{ ...ANSWER, version: "1.2.4" }, FILES, "npm gave aula 1.2.4 for @beff/aula-cli@1.2.3"],
    [{ ...ANSWER, aulaPlayer: undefined }, FILES, "@beff/aula-cli@1.2.3 does not list its player: "],
    [ANSWER, noLite, "the archive of @beff/aula-cli@1.2.3 has no package/dist/web/lite.html"],
  ] as const) {
    const bucket = new FakeR2();
    const stored = await copy(bucket, await npm(answer, files));
    if (stored._tag === "Right") throw new Error(`no refusal: ${why}`);
    expect(stored.left.message).toContain(why);
    expect(bucket.objects.has("npm/1.2.3.json")).toBe(false);
  }
});
