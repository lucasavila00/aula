// The player files of the sites in R2, one copy of each file. The metadata file of a build lists
// the files of its player (`player.files`, contract 1): each path with its SHA-256 and its size.
// The Worker makes the player id from that list: the SHA-256 of the lines `<sha256>  <path>`,
// sorted by path (`playerId`). When R2 does not have the player, the build sends its files, and
// the Worker keeps each file at blobs/<sha256> (the SHA-256 of its bytes, which the Worker
// computes and checks against the list), and the player at players/<player id>.json: the path of
// each of its files, with the SHA-256, the size and the content type. The same player bytes give
// the same id, so 100 builds with the same aula share one engine. A site record names its player.

import type { Capabilities } from "@beff/diy";
import type { BuildPlayerFile } from "aula-cloud-core";
import type { Either } from "aula-engine/errors";

import type { BindingsCapability } from "./capabilities.ts";

import { contentType } from "./mime.ts";
import { concat } from "./pkt.ts";
import { once } from "./r2.ts";
import { hex } from "./hosted.ts";
import { readTar, Refusal, type TarMessages } from "./tar.ts";

/** A file of a player: the key of its bytes (blobs/<sha256>), its size and its content type. */
interface PlayerFile {
  readonly sha256: string;
  readonly size: number;
  readonly type: string;
}

/** players/<player id>.json: each path of the player, with its file. */
export type Player = Readonly<Record<string, PlayerFile>>;

/** The id of a player: 64 hex digits. */
const PLAYER_ID = /^[0-9a-f]{64}$/;
/** The largest player file that the Worker reads: the engine is about 10 MB. */
const FILE_LIMIT = 64 * 1024 * 1024;
/** The largest tar of the player files. */
const PLAYER_LIMIT = 200 * 1024 * 1024;

const playerKey = (id: string): string => `players/${id}.json`;
/** The key of the bytes of a player file. */
export const blobKey = (sha256: string): string => `blobs/${sha256}`;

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

/** Whether R2 has the player `id`: then a build sends none of its files. */
export async function hasPlayer(capabilities: Capabilities<BindingsCapability>, id: string): Promise<boolean> {
  return PLAYER_ID.test(id) && (await capabilities.bindings.BUNDLES.head(playerKey(id))) != null;
}

/** The id of the player of `files` (`player.files` of a metadata file): the SHA-256 of the lines
 * `<sha256>  <path>` of the files, sorted by path (the output of `sha256sum`). */
export async function playerId(files: readonly BuildPlayerFile[]): Promise<string> {
  const lines = files
    .toSorted((a, b) => (a.path < b.path ? -1 : 1))
    .map(({ path, sha256 }) => `${sha256}  ${path}\n`)
    .join("");
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lines)));
}

const PLAYER_TAR: TarMessages = {
  notTar: (why) => new Refusal(400, `the player files of the site are not a tar (${why})`),
  outOfFolder: (name) => new Refusal(400, `the player files have the path ${name}, which is out of the site`),
};

/** Stores the player files of the tar `body`: each file at blobs/<sha256>, then
 * players/<id>.json last. `files` is `player.files` of the metadata file and `id` its player id:
 * the Worker refuses the build when a file of the tar is not in the list, has other bytes, or a
 * file of the list is not in the tar. `Left` with why it refused the player. */
export async function storePlayer(
  capabilities: Capabilities<BindingsCapability>,
  body: ReadableStream<Uint8Array>,
  files: readonly BuildPlayerFile[],
  id: string,
): Promise<Either<Refusal, null>> {
  const player: Record<string, PlayerFile> = {};
  const listed = new Map(files.map((file) => [file.path, file]));
  const hashes = new Map<string, string>();
  let blobs = 0;
  const tooLarge = new Refusal(413, `the player files are larger than ${String(PLAYER_LIMIT / 1_000_000)} MB`);
  const read = await readTar(
    body,
    PLAYER_LIMIT,
    tooLarge,
    async (path, size, _offset, data) => {
      const file = listed.get(path);
      if (file == null) return new Refusal(400, `${path} is not a player file of the metadata file`);
      if (size > FILE_LIMIT) {
        return new Refusal(413, `the player file ${path} is larger than ${String(FILE_LIMIT / 1_000_000)} MB`);
      }
      const parts: Uint8Array[] = [];
      for await (const part of data) parts.push(part);
      const bytes = concat(parts);
      // A cut file: readTar gives the refusal.
      if (bytes.length !== size) return null;
      const sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));
      if (sha256 !== file.sha256 || size !== file.bytes) {
        return new Refusal(400, `the player file ${path} does not have the SHA-256 and the size of the metadata file`);
      }
      // A blob never changes: its key is the hash of its bytes.
      const put = await capabilities.bindings.BUNDLES.put(blobKey(sha256), bytes, { sha256, ...once() });
      if (put != null) blobs += 1;
      hashes.set(path, sha256);
      player[path] = { sha256, size, type: contentType(path) };
      return null;
    },
    PLAYER_TAR,
  );
  if (read._tag === "Left") return read;
  const absent = files.find((file) => !hashes.has(file.path));
  if (absent != null) return { _tag: "Left", left: new Refusal(400, `the site has no player file ${absent.path}`) };
  // Last: a player with no players/<id>.json is never served. Written one time (ADR 33): a key that
  // R2 has is the same player, as its id is the hash of its files.
  await capabilities.bindings.BUNDLES.put(playerKey(id), JSON.stringify(player), once());
  // A new player, and how many of its files R2 did not have (`wrangler tail`, the Workers logs).
  console.log(JSON.stringify({ message: "aula-cloud store player", player: id, files: hashes.size, blobs }));
  return { _tag: "Right", right: null };
}
