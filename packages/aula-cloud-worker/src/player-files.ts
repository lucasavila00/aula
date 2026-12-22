// The players of the sites in R2, one copy of each file. The player of a site is its `aula-npm/`
// folder, and its id is `npm.id` of the metadata file (contract 1): the SHA-256 of the lines
// `<sha256>  <path>` of its files, sorted by path (`npmId` of aula-cloud-core). When R2 does not
// have the player, the Container lists its files with the SHA-256 of each one, and the Worker refuses a
// player whose id is not `npm.id`. The Container then sends only the files that R2 does not have, and the
// Worker checks the SHA-256 of each one. It keeps each file at
// npm/blobs/<sha256>, and the player at npm/<id>.json last: the path of each of its files, with the
// SHA-256, the size and the content type. The same player bytes give the same id, so 100 builds
// with the same aula share one engine. A site record names its player.

import type { Capabilities } from "@beff/diy";
import { npmId } from "aula-cloud-core";
import { type Either, settled } from "aula-engine/errors";

import type { BindingsCapability, WallClockCapability } from "./capabilities.ts";

import type { CommandContainer } from "./container.ts";
import { contentType } from "./mime.ts";
import { concat } from "./pkt.ts";
import { ifAbsent } from "./r2.ts";
import { hex } from "./hosted.ts";
import { cleanPath, readTar, Refusal, type TarMessages } from "./tar.ts";

/** A file of a player: the key of its bytes (npm/blobs/<sha256>), its size and its content type. */
interface PlayerFile {
  readonly sha256: string;
  readonly size: number;
  readonly type: string;
}

/** npm/<id>.json: each path of the player in `aula-npm/`, with its file. */
export type Player = Readonly<Record<string, PlayerFile>>;

/** The id of a player: 64 hex digits. */
const PLAYER_ID = /^[0-9a-f]{64}$/;
/** The most bytes of player files in memory at one time, and so the largest file: the engine is about
 * 10 MB. A Durable Object has 128 MB. */
const MEMORY = 32_000_000;
/** The most files of a player (it has about 60), and the most bytes of their list. */
const FILES_LIMIT = 1000;
const LIST_LIMIT = 1024 * 1024;
/** The largest tar of a player. */
const PLAYER_LIMIT = 200 * 1024 * 1024;

const playerKey = (id: string): string => `npm/${id}.json`;
/** The key of the bytes of a player file. */
export const blobKey = (sha256: string): string => `npm/blobs/${sha256}`;

/** The players read so far: a player never changes. */
const players = new Map<string, Player>();

/** The player `id`, or null when R2 does not have it. */
export async function readPlayer(
  capabilities: Capabilities<BindingsCapability>,
  id: string,
): Promise<Player | null | undefined> {
  const cached = players.get(id);
  if (cached != null) return cached;
  if (!PLAYER_ID.test(id)) return null;
  const object = await capabilities.bindings.BUNDLES.get(playerKey(id));
  if (object == null) return null;
  // The app wrote it.
  const player = await object.json<Player>();
  players.set(id, player);
  return player;
}

const PLAYER_TAR: TarMessages = {
  notTar: (why) => new Refusal(400, `the aula-npm/ folder of the site is not a tar (${why})`),
  outOfFolder: (name) => new Refusal(400, `aula-npm/ has the path ${name}, which is out of the folder`),
};

/** One file of the list: its path in `aula-npm/`, and the SHA-256 that the Container gives for it. */
interface ListedFile {
  readonly path: string;
  readonly sha256: string;
}

const refused = (message: string): Either<Refusal, never> => ({ _tag: "Left", left: new Refusal(400, message) });

/** The files that `find` and `sha256sum` list on `body`, or why the list is refused. The list is user
 * input: a player file that R2 does not have must have the SHA-256 of its line. */
async function readList(body: ReadableStream<Uint8Array>): Promise<Either<Refusal, readonly ListedFile[]>> {
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > LIST_LIMIT) {
      await reader.cancel();
      return refused("the list of the files of aula-npm/ is too long");
    }
    parts.push(value);
  }
  const files: ListedFile[] = [];
  for (const line of new TextDecoder().decode(concat(parts)).split("\n")) {
    if (line === "") continue;
    const [, sha256, name] = /^([0-9a-f]{64}) {2}(.+)$/.exec(line) ?? [];
    if (sha256 == null || name == null) return refused(`aula-npm/ has a file with the line ${line} in its list`);
    const path = cleanPath(name, PLAYER_TAR);
    if (path._tag === "Left") return path;
    if (path.right != null) files.push({ path: path.right, sha256 });
  }
  if (files.length > FILES_LIMIT) return refused(`aula-npm/ has more than ${String(FILES_LIMIT)} files`);
  return { _tag: "Right", right: files };
}

/** Puts files in R2 at the same time, with no more than MEMORY bytes in the memory of the Durable Object.
 * The runtime sends six requests at a time, and keeps the others waiting. */
class Puts {
  private readonly running = new Set<Promise<void>>();
  private held = 0;
  private readonly failed: unknown[] = [];

  /** Waits until `size` more bytes fit, and holds them. It throws the error of an earlier put. */
  async hold(size: number): Promise<void> {
    while (this.running.size > 0 && this.held + size > MEMORY) await Promise.race(this.running);
    if (this.failed.length > 0) throw this.failed[0];
    this.held += size;
  }

  /** Starts `put`, which has `size` held bytes. */
  start(put: Promise<unknown>, size: number): void {
    const running = settled(put).then((done) => {
      this.held -= size;
      this.running.delete(running);
      if (done._tag === "Left") this.failed.push(done.left);
    });
    this.running.add(running);
  }

  /** Waits for each put. It throws the error of the first one that failed. */
  async end(): Promise<void> {
    await Promise.all(this.running);
    if (this.failed.length > 0) throw this.failed[0];
  }
}

/** Puts each file of the tar `body` at npm/blobs/<sha256>, and gives the size of each, by its SHA-256. `wanted`
 * has the SHA-256 of each path that the Container must send. */
async function storeBlobs(
  capabilities: Capabilities<BindingsCapability>,
  body: ReadableStream<Uint8Array>,
  wanted: ReadonlyMap<string, string>,
): Promise<Either<Refusal, ReadonlyMap<string, number>>> {
  const sizes = new Map<string, number>();
  const puts = new Puts();
  const tooLarge = new Refusal(413, `aula-npm/ is larger than ${String(PLAYER_LIMIT / 1_000_000)} MB`);
  const read = await readTar(
    body,
    PLAYER_LIMIT,
    tooLarge,
    async (path, size, _offset, data) => {
      if (size > MEMORY) {
        return new Refusal(413, `the player file ${path} is larger than ${String(MEMORY / 1_000_000)} MB`);
      }
      const sha256 = wanted.get(path);
      if (sha256 == null)
        return new Refusal(400, `the Container sent the player file ${path}, which is not a missing file`);
      await puts.hold(size);
      const bytes = new Uint8Array(size);
      let at = 0;
      for await (const part of data) {
        bytes.set(part, at);
        at += part.length;
      }
      // A cut file: readTar gives the refusal.
      if (at !== size) return null;
      if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== sha256) {
        return new Refusal(400, `the player file ${path} does not have its SHA-256 ${sha256}`);
      }
      // A blob never changes: its key is the hash of its bytes. Another build can put it first.
      puts.start(capabilities.bindings.BUNDLES.put(blobKey(sha256), bytes, { sha256, ...ifAbsent() }), size);
      sizes.set(sha256, size);
      return null;
    },
    PLAYER_TAR,
  );
  await puts.end();
  return read._tag === "Left" ? read : { _tag: "Right", right: sizes };
}

/** Stores the player `id` (`npm.id` of the metadata file), whose files are in `folder` of the Container.
 * The Container lists the files, and the id must be the id of the list. It then sends the files that R2
 * does not have, and each must have the SHA-256 of the list. npm/<id>.json is last. `Left` with why it refused
 * the player. */
export async function storePlayer(
  capabilities: Capabilities<BindingsCapability | WallClockCapability>,
  container: CommandContainer,
  folder: string,
  id: string,
): Promise<Either<Refusal, null>> {
  const started = capabilities.clock.wall();
  /** Runs a command in the folder, and gives its output to `read`. */
  const run = async <T>(
    cmd: string[],
    read: (body: ReadableStream<Uint8Array>) => Promise<Either<Refusal, T>>,
  ): Promise<Either<Refusal, T>> => {
    const process = await container.exec(cmd, { cwd: folder, stderr: "ignore" });
    if (process.stdout == null) throw new Error(`the Container gave no output for ${String(cmd[0])} of aula-npm/`);
    const result = await read(process.stdout);
    // A refusal can stop reading early: the command then goes with the Container.
    if (result._tag === "Left" || (await process.exitCode) === 0) return result;
    return { _tag: "Left", left: new Refusal(400, `${String(cmd[0])} of aula-npm/ failed in the Container`) };
  };
  const list = await run(["find", ".", "-type", "f", "-exec", "sha256sum", "{}", "+"], readList);
  if (list._tag === "Left") return list;
  const files = list.right;
  const computed = await npmId(files);
  if (computed !== id) {
    return { _tag: "Left", left: new Refusal(400, `the files of aula-npm/ have the id ${computed}, not npm.id ${id}`) };
  }
  // One path of each content.
  const paths = new Map(files.map(({ path, sha256 }) => [sha256, path]));
  // The size of each blob, from R2 or from the sent bytes: the player is the same for each repository, so its
  // record has nothing that the Container only says.
  const sizes = new Map<string, number>();
  await Promise.all(
    Array.from(paths.keys(), async (sha256) => {
      const head = await capabilities.bindings.BUNDLES.head(blobKey(sha256));
      if (head != null) sizes.set(sha256, head.size);
    }),
  );
  const missing = new Map([...paths].flatMap(([sha256, path]) => (sizes.has(sha256) ? [] : [[path, sha256]])));
  if (missing.size > 0) {
    const cmd = ["tar", "-c", ...Array.from(missing.keys(), (path) => `./${path}`)];
    const sent = await run(cmd, (body) => storeBlobs(capabilities, body, missing));
    if (sent._tag === "Left") return sent;
    for (const [sha256, size] of sent.right) sizes.set(sha256, size);
  }
  const player: [string, PlayerFile][] = [];
  for (const { path, sha256 } of files) {
    const size = sizes.get(sha256);
    if (size == null) return { _tag: "Left", left: new Refusal(400, `the Container did not send the file ${path}`) };
    player.push([path, { sha256, size, type: contentType(path) }]);
  }
  // Last: a player with no npm/<id>.json is never served. Written one time (ADR 33): a key that R2
  // has is the same player, as its id is the hash of its files.
  await capabilities.bindings.BUNDLES.put(playerKey(id), JSON.stringify(Object.fromEntries(player)), ifAbsent());
  // A new player, and how many files the Container sent (`wrangler tail`, the Workers logs).
  console.log(
    JSON.stringify({
      message: "aula-cloud store player",
      player: id,
      files: files.length,
      sent: missing.size,
      bytes: [...missing.values()].reduce((sum, sha256) => sum + (sizes.get(sha256) ?? 0), 0),
      ms: capabilities.clock.wall() - started,
    }),
  );
  return { _tag: "Right", right: null };
}
