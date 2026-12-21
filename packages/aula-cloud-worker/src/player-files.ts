// The players of the sites in R2, one copy of each file. The player of a site is its `aula-npm/`
// folder, and its id is `npm.id` of the metadata file (contract 1): the SHA-256 of the lines
// `<sha256>  <path>` of its files, sorted by path (`npmId` of aula-cloud-core). When R2 does not
// have the player, the build sends the tar of `aula-npm/`. The Worker computes the SHA-256 of each
// file and the id, and refuses a player whose id is not `npm.id`. It keeps each file at
// npm/blobs/<sha256>, and the player at npm/<id>.json last: the path of each of its files, with the
// SHA-256, the size and the content type. The same player bytes give the same id, so 100 builds
// with the same aula share one engine. A site record names its player.

import type { Capabilities } from "@beff/diy";
import { npmId } from "aula-cloud-core";
import type { Either } from "aula-engine/errors";

import type { BindingsCapability } from "./capabilities.ts";

import { contentType } from "./mime.ts";
import { concat } from "./pkt.ts";
import { ifAbsent } from "./r2.ts";
import { hex } from "./hosted.ts";
import { readTar, Refusal, type TarMessages } from "./tar.ts";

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
/** The largest player file that the Worker reads: the engine is about 10 MB. */
const FILE_LIMIT = 64 * 1024 * 1024;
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

/** Stores the player of the tar `body` (the files of `aula-npm/`, by their paths in that folder):
 * each file at npm/blobs/<sha256>, then npm/<id>.json last. The Worker computes the id from the
 * bytes and refuses the player when it is not `id` (`npm.id` of the metadata file). `Left` with why
 * it refused the player. */
export async function storePlayer(
  capabilities: Capabilities<BindingsCapability>,
  body: ReadableStream<Uint8Array>,
  id: string,
): Promise<Either<Refusal, null>> {
  const player: Record<string, PlayerFile> = {};
  let blobs = 0;
  const tooLarge = new Refusal(413, `aula-npm/ is larger than ${String(PLAYER_LIMIT / 1_000_000)} MB`);
  const read = await readTar(
    body,
    PLAYER_LIMIT,
    tooLarge,
    async (path, size, _offset, data) => {
      if (size > FILE_LIMIT) {
        return new Refusal(413, `the player file ${path} is larger than ${String(FILE_LIMIT / 1_000_000)} MB`);
      }
      const parts: Uint8Array[] = [];
      for await (const part of data) parts.push(part);
      const bytes = concat(parts);
      // A cut file: readTar gives the refusal.
      if (bytes.length !== size) return null;
      const sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));
      // A blob never changes: its key is the hash of its bytes.
      const put = await capabilities.bindings.BUNDLES.put(blobKey(sha256), bytes, { sha256, ...ifAbsent() });
      if (put != null) blobs += 1;
      player[path] = { sha256, size, type: contentType(path) };
      return null;
    },
    PLAYER_TAR,
  );
  if (read._tag === "Left") return read;
  const computed = await npmId(Object.entries(player).map(([path, { sha256 }]) => ({ path, sha256 })));
  if (computed !== id) {
    return { _tag: "Left", left: new Refusal(400, `the files of aula-npm/ have the id ${computed}, not npm.id ${id}`) };
  }
  // Last: a player with no npm/<id>.json is never served. Written one time (ADR 33): a key that R2
  // has is the same player, as its id is the hash of its files.
  await capabilities.bindings.BUNDLES.put(playerKey(id), JSON.stringify(player), ifAbsent());
  // A new player, and how many of its files R2 did not have (`wrangler tail`, the Workers logs).
  console.log(
    JSON.stringify({ message: "aula-cloud store player", player: id, files: Object.keys(player).length, blobs }),
  );
  return { _tag: "Right", right: null };
}
