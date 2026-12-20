// The player files of the sites (`PLAYER_FILES` of upload.ts: `assets/`, `isolation.js`, `lite.html`) in R2,
// one copy of each file. A build sends the player files that its `aula site` wrote. The Worker
// keeps each file at blobs/<sha256> (the SHA-256 of its bytes, which the Worker computes), and
// each player at players/<player id>.json: the path of each of its files, with the SHA-256, the
// size and the content type. The player id is the SHA-256 of the lines `<sha256>  <path>`, sorted
// by path (the output of `sha256sum`): the same player bytes give the same id, so 100 builds with
// the same aula share one engine. A site keeps its paths: its record names its player id.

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
export const PLAYER_ID = /^[0-9a-f]{64}$/;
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
export async function readPlayer(bucket: R2Bucket, id: string): Promise<Player | null | undefined> {
  const cached = players.get(id);
  if (cached != null) return cached;
  if (!PLAYER_ID.test(id)) return null;
  const object = await bucket.get(playerKey(id));
  if (object == null) return null;
  // The app wrote it.
  const player = await object.json<Player>();
  players.set(id, player);
  return player;
}

/** Whether R2 has the player `id`: then a build sends none of its files. */
export async function hasPlayer(bucket: R2Bucket, id: string): Promise<boolean> {
  return PLAYER_ID.test(id) && (await bucket.head(playerKey(id))) != null;
}

/** The id of a player with `files` (path to SHA-256): the SHA-256 of the output of `sha256sum`
 * of the files, sorted by path. */
async function playerId(files: ReadonlyMap<string, string>): Promise<string> {
  const lines = [...files.keys()]
    .toSorted()
    .map((path) => `${files.get(path) ?? ""}  ${path}\n`)
    .join("");
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lines)));
}

const PLAYER_TAR: TarMessages = {
  notTar: (why) => new Refusal(400, `the player files of the site are not a tar (${why})`),
  outOfFolder: (name) => new Refusal(400, `the player files have the path ${name}, which is out of the site`),
};

/** Stores the player files of the tar `body`: each file at blobs/<sha256>, then
 * players/<id>.json last. `id` is the player id that the Container gave: the Worker refuses the
 * build when its own hashes give another id. `isPlayerFile` tells a player file from another file
 * of the site. Null when it stored the player, else why it refused it. */
export async function storePlayer(
  bucket: R2Bucket,
  body: ReadableStream<Uint8Array>,
  id: string,
  isPlayerFile: (path: string) => boolean,
): Promise<{ readonly refused: Refusal } | null | undefined> {
  try {
    await store(bucket, body, id, isPlayerFile);
    return null;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { refused: error };
  }
}

async function store(
  bucket: R2Bucket,
  body: ReadableStream<Uint8Array>,
  id: string,
  isPlayerFile: (path: string) => boolean,
): Promise<void> {
  const player: Record<string, PlayerFile> = {};
  const hashes = new Map<string, string>();
  let blobs = 0;
  const tooLarge = new Refusal(413, `the player files are larger than ${String(PLAYER_LIMIT / 1_000_000)} MB`);
  await readTar(
    body,
    PLAYER_LIMIT,
    tooLarge,
    async (path, size, _offset, data) => {
      if (!isPlayerFile(path)) throw new Refusal(400, `${path} is not a player file`);
      if (size > FILE_LIMIT) {
        throw new Refusal(413, `the player file ${path} is larger than ${String(FILE_LIMIT / 1_000_000)} MB`);
      }
      const parts: Uint8Array[] = [];
      for await (const part of data) parts.push(part);
      const bytes = concat(parts);
      const sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));
      // A blob never changes: its key is the hash of its bytes.
      const put = await bucket.put(blobKey(sha256), bytes, { sha256, ...once() });
      if (put != null) blobs += 1;
      hashes.set(path, sha256);
      player[path] = { sha256, size, type: contentType(path) };
    },
    PLAYER_TAR,
  );
  const own = await playerId(hashes);
  if (own !== id) {
    throw new Refusal(400, `the player files have the id ${own}, not the id ${id} that the build gave`);
  }
  // Last: a player with no players/<id>.json is never served. Written one time (ADR 33): a key that
  // R2 has is the same player, as its id is the hash of its files.
  await bucket.put(playerKey(id), JSON.stringify(player), once());
  // A new player, and how many of its files R2 did not have (`wrangler tail`, the Workers logs).
  console.log(JSON.stringify({ message: "aula-cloud store player", player: id, files: hashes.size, blobs }));
}
