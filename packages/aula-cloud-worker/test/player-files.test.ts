// The player store of a build (src/player-files.ts): the Container lists the files of aula-npm/ with their
// SHA-256, and sends only the files that R2 does not have. The Worker refuses a list whose id is not
// `npm.id` of the metadata file, and a sent file that does not have the SHA-256 of the list. R2 is
// immutable (ADR 33), so each player file is kept one time.

import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import { npmId } from "aula-cloud-core";
import { expect, test } from "vitest";

import type { CommandContainer } from "../src/container.ts";
import { readPlayer, storePlayer } from "../src/player-files.ts";
import { bindingsOf, clockAt, NOW } from "./capabilities.ts";

/** A plain fake R2 that keeps its objects and honours `If-None-Match: *`: a put of a key that it
 * has gives null and changes nothing. A put takes some time, and holds its bytes for that time. */
class FakeR2 {
  readonly objects = new Map<string, Uint8Array>();
  /** The time of a put, in milliseconds. */
  delay = 10;
  writes = 0;
  held = 0;
  mostHeld = 0;

  async head(key: string): Promise<unknown> {
    const bytes = this.objects.get(key);
    return bytes == null ? null : { size: bytes.length };
  }

  async get(key: string): Promise<unknown> {
    const bytes = this.objects.get(key);
    return bytes == null ? null : { json: () => new Response(bytes).json() };
  }

  async put(key: string, value: string | Uint8Array, options: { readonly onlyIf: Headers }): Promise<unknown> {
    this.held += value.length;
    this.mostHeld = Math.max(this.mostHeld, this.held);
    await new Promise((resolve) => setTimeout(resolve, this.delay));
    this.held -= value.length;
    if (options.onlyIf.get("If-None-Match") === "*" && this.objects.has(key)) return null;
    this.objects.set(key, typeof value === "string" ? new TextEncoder().encode(value) : value);
    this.writes += 1;
    return {};
  }
}

const capabilitiesOf = (bucket: FakeR2) => ({
  ...clockAt(() => NOW),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake R2 bucket with the calls that a player store uses
  ...bindingsOf({ BUNDLES: bucket as unknown as R2Bucket }),
});

/** A Container whose commands are processes of this machine. `sent` has the paths of each tar. `before` runs
 * before a tar, as code of the repository can. */
function machine(before?: (() => Promise<void>) | null | undefined) {
  const sent: string[][] = [];
  const container: Pick<CommandContainer, "exec"> = {
    async exec([command = "", ...args], options) {
      if (command === "tar") {
        sent.push(args.slice(1).toSorted());
        await before?.();
      }
      const child = spawn(command, args, { cwd: options?.cwd, stdio: ["ignore", "pipe", "ignore"] });
      const exitCode = new Promise<number>((resolve) => {
        child.on("close", (code) => {
          resolve(code ?? 137);
        });
      });
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the part of ExecProcess that a player store uses
      return { stdout: Readable.toWeb(child.stdout), exitCode } as unknown as ExecProcess;
    },
  };
  return { container, sent };
}

/** A Container that gives `text` for each command. */
const saying = (text: string): Pick<CommandContainer, "exec"> => ({
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the part of ExecProcess that a player store uses
  exec: async () => ({ stdout: new Response(text).body, exitCode: Promise.resolve(0) }) as unknown as ExecProcess,
});

const FILES: Readonly<Record<string, string>> = {
  "assets/app.js": "console.log(1);",
  "lite.html": "<!doctype html>",
  "third-party-licenses.md": "MIT",
};

const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");

/** The line of sha256sum of a file `path`. */
const line = (path: string) => `${sha256(path)}  ${path}\n`;

/** The path and the SHA-256 of each of `files`. */
const sumsOf = (files: Readonly<Record<string, string | Uint8Array>>) =>
  Object.entries(files).map(([path, data]) => ({ path, sha256: sha256(data) }));

/** Writes `files` as aula-npm/ in `folder`, and gives its path. */
async function playerIn(folder: string, files: Readonly<Record<string, string | Uint8Array>>): Promise<string> {
  const player = join(folder, "aula-npm");
  await mkdir(join(player, "assets"), { recursive: true });
  for (const [path, data] of Object.entries(files)) await writeFile(join(player, path), data);
  return player;
}

const STORED = { _tag: "Right", right: null };

test("the player id is the SHA-256 of the sha256sum lines of the files, sorted by path", async () => {
  const sums = sumsOf(FILES);
  const lines = sums
    .toSorted((a, b) => (a.path < b.path ? -1 : 1))
    .map((file) => `${file.sha256}  ${file.path}\n`)
    .join("");
  const id = sha256(lines);
  expect(await npmId(sums)).toBe(id);
  expect(await npmId(sums.toReversed())).toBe(id);
});

test("the Container sends only the files that R2 does not have", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-player-"));
  const bucket = new FakeR2();
  const capabilities = capabilitiesOf(bucket);
  const { container, sent } = machine();
  const folder = await playerIn(temp.path, FILES);
  const sums = sumsOf(FILES);
  const id = await npmId(sums);
  expect(await storePlayer(capabilities, container, folder, id)).toEqual(STORED);
  expect(sent).toEqual([Object.keys(FILES).map((path) => `./${path}`)]);
  expect([...bucket.objects.keys()].toSorted()).toEqual(
    [`npm/${id}.json`, ...sums.map((file) => `npm/blobs/${file.sha256}`)].toSorted(),
  );
  // The same player again: no file, and no new object.
  expect(await storePlayer(capabilities, container, folder, id)).toEqual(STORED);
  expect(sent).toHaveLength(1);
  expect(bucket.writes).toBe(4);
  // The next version has one new file: the build sends that file, and the record has all of them.
  const next = { ...FILES, "assets/app.js": "console.log(2);" };
  await playerIn(temp.path, next);
  const nextId = await npmId(sumsOf(next));
  expect(await storePlayer(capabilities, container, folder, nextId)).toEqual(STORED);
  expect(sent.slice(1)).toEqual([["./assets/app.js"]]);
  expect(bucket.writes).toBe(6);
  const player = (await readPlayer(capabilities, nextId)) ?? {};
  expect(Object.entries(player).map(([path, file]) => [path, file.sha256, file.size])).toEqual(
    expect.arrayContaining(Object.entries(next).map(([path, text]) => [path, sha256(text), text.length])),
  );
});

test("two builds store the same player at the same time", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-player-"));
  const bucket = new FakeR2();
  const folder = await playerIn(temp.path, FILES);
  const id = await npmId(sumsOf(FILES));
  const store = () => storePlayer(capabilitiesOf(bucket), machine().container, folder, id);
  expect(await Promise.all([store(), store()])).toEqual([STORED, STORED]);
  expect(bucket.writes).toBe(4);
});

test("a build writes some files at the same time, with a limit of bytes in memory", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-player-"));
  const bucket = new FakeR2();
  bucket.delay = 300;
  const files = Object.fromEntries(
    Array.from({ length: 6 }, (_, n) => [`file-${String(n)}`, new Uint8Array(10_000_000).fill(n)]),
  );
  const folder = await playerIn(temp.path, files);
  const stored = await storePlayer(capabilitiesOf(bucket), machine().container, folder, await npmId(sumsOf(files)));
  expect(stored).toEqual(STORED);
  expect(bucket.writes).toBe(7);
  expect(bucket.mostHeld).toBeGreaterThan(10_000_000);
  expect(bucket.mostHeld).toBeLessThanOrEqual(32_000_000);
});

test("a player whose files do not have the id npm.id is refused before the Container sends a file", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-player-"));
  const other = "0".repeat(64);
  const bucket = new FakeR2();
  const { container, sent } = machine();
  const folder = await playerIn(temp.path, FILES);
  const stored = await storePlayer(capabilitiesOf(bucket), container, folder, other);
  if (stored._tag === "Right") throw new Error("no refusal");
  const id = await npmId(sumsOf(FILES));
  expect(stored.left.message).toBe(`the files of aula-npm/ have the id ${id}, not npm.id ${other}`);
  expect(sent).toEqual([]);
  expect(bucket.writes).toBe(0);
  expect(await readPlayer(capabilitiesOf(bucket), other)).toBeNull();
});

test("a sent file with another SHA-256 than the list is refused, and R2 has no player", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-player-"));
  const bucket = new FakeR2();
  const folder = await playerIn(temp.path, FILES);
  const { container } = machine(() => writeFile(join(folder, "lite.html"), "<script>"));
  const id = await npmId(sumsOf(FILES));
  const stored = await storePlayer(capabilitiesOf(bucket), container, folder, id);
  if (stored._tag === "Right") throw new Error("no refusal");
  const listed = sha256(FILES["lite.html"] ?? "");
  expect(stored.left.message).toBe(`the player file lite.html does not have its SHA-256 ${listed}`);
  expect(bucket.objects.has(`npm/blobs/${listed}`)).toBe(false);
  expect(bucket.objects.has(`npm/${id}.json`)).toBe(false);
});

test("a list with a path out of the folder, a line of another form or too many files is refused", async () => {
  for (const [list, message] of [
    [line("../secret"), "aula-npm/ has the path ../secret, which is out of the folder"],
    ["not a hash  lite.html\n", "aula-npm/ has a file with the line not a hash  lite.html in its list"],
    [Array.from({ length: 1001 }, (_, n) => line(`f${String(n)}`)).join(""), "aula-npm/ has more than 1000 files"],
    [line("a".repeat(1024 * 1024)), "the list of the files of aula-npm/ is too long"],
  ] as const) {
    const stored = await storePlayer(capabilitiesOf(new FakeR2()), saying(list), "/", "0".repeat(64));
    if (stored._tag === "Right") throw new Error("no refusal");
    expect(stored.left.message).toBe(message);
  }
});
