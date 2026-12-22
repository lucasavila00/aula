// The players in R2, one for each version of aula. The version fixes the player: its files, their
// names and the page of the lite player. npm/<version>.json is the record of a player, and
// npm/<version>/<path> is its file at `aula-npm/<path>`. The Worker writes the record last, so one read
// of it says that R2 has the complete player.
//
// The Worker gets a player from npm, and nothing of it from the Container: the code of a repository
// cannot change it. The answer of the registry for a version has the `aulaPlayer` of its package.json
// (contract 1): the place in the package of each file, and its SHA-256. R2 checks the SHA-256 of each file
// before it keeps the file, so R2 never has a file with other bytes, also when a copy stops.

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";
import type { AulaPlayer } from "aula-cloud-core";
import { type Either, settled } from "aula-engine/errors";

import type { BindingsCapability, FetchCapability, WallClockCapability } from "./capabilities.ts";
import { contentType } from "./mime.ts";
import { Parsers } from "./parsers.ts";
import { ifAbsent } from "./r2.ts";
import { readTar, Refusal, type TarMessages } from "./tar.ts";

/** The host of npm's registry. */
export const REGISTRY = "registry.npmjs.org";
/** The package that has the player. */
const PACKAGE = "@beff/aula-cli";

/** The most bytes of player files in memory at one time, and so the largest file: the engine is
 * about 11 MB, and a Durable Object has 128 MB. */
const MEMORY = 32_000_000;
/** The largest package, with no compression. */
const PACKAGE_LIMIT = 200_000_000;
/** The longest a copy from npm may take. */
const COPY_TIMEOUT_MS = 300_000;

/** npm/<version>.json: what the Worker reads of a player that R2 has. */
type Player = Pick<AulaPlayer, "lite">;

const recordKey = (version: string): string => `npm/${version}.json`;
const fileKey = (version: string, path: string): string => `npm/${version}/${path}`;

/** npm does not give the player: `why`. */
const refused = (why: string): Either<Refusal, null> => ({ _tag: "Left", left: new Refusal(502, why) });

/** The player of aula `version`, or null when R2 does not have all of it. */
export async function readPlayer(
  capabilities: Capabilities<BindingsCapability>,
  version: string,
): Promise<Player | null | undefined> {
  const object = await capabilities.bindings.BUNDLES.get(recordKey(version));
  // The app wrote it.
  return object == null ? null : object.json<Player>();
}

/** The file at `path` of the player of aula `version`, or null when R2 does not have it. */
export const playerObject = (
  capabilities: Capabilities<BindingsCapability>,
  version: string,
  path: string,
): Promise<R2ObjectBody | null | undefined> => capabilities.bindings.BUNDLES.get(fileKey(version, path));

/** Makes sure that R2 has the player of aula `version` (an `x.y.z`): when it does not, copies it from
 * npm. `Left` with why npm does not give it. */
export async function storePlayer(
  capabilities: Capabilities<BindingsCapability | FetchCapability | WallClockCapability>,
  version: string,
): Promise<Either<Refusal, null>> {
  if ((await readPlayer(capabilities, version)) != null) return { _tag: "Right", right: null };
  const started = capabilities.clock.wall();
  const name = `${PACKAGE}@${version}`;
  const signal = AbortSignal.timeout(COPY_TIMEOUT_MS);
  const url = `https://${REGISTRY}/${PACKAGE}/${version}`;
  const answer = await capabilities.http(url, { signal });
  if (answer.status === 404) return refused(`npm has no ${name}: use a version of aula that is on npm`);
  if (!answer.ok) throw new Error(`${url} gave ${String(answer.status)}`);
  const parsed = Parsers.AulaPackage.safeParse(await answer.json());
  if (!parsed.success) return refused(`${name} does not list its player: ${printErrors(parsed.errors.slice(0, 1))}`);
  const { version: published, dist, aulaPlayer } = parsed.data;
  if (published !== version) return refused(`npm gave aula ${published} for ${name}`);
  const archive = await capabilities.http(dist.tarball, { signal });
  if (!archive.ok || archive.body == null) throw new Error(`${dist.tarball} gave ${String(archive.status)}`);

  // Each file of the archive that the player has, with its paths in the player.
  const wanted = Map.groupBy(Object.entries(aulaPlayer.files), ([, { file }]) => `package/${file}`);
  let puts: Promise<Either<unknown, unknown>>[] = [];
  let held = 0;
  const written = async (): Promise<void> => {
    for (const put of await Promise.all(puts)) if (put._tag === "Left") throw put.left;
    puts = [];
    held = 0;
  };
  const messages: TarMessages = {
    notTar: (why) => new Refusal(502, `the archive of ${name} is not a tar (${why})`),
    outOfFolder: (path) => new Refusal(502, `the archive of ${name} has the path ${path}`),
  };
  const read = await readTar(
    archive.body.pipeThrough(new DecompressionStream("gzip")),
    PACKAGE_LIMIT,
    new Refusal(502, `${name} is larger than ${String(PACKAGE_LIMIT / 1_000_000)} MB`),
    async (path, size, _offset, data) => {
      const places = wanted.get(path);
      if (places == null) return null;
      if (size > MEMORY) return new Refusal(502, `${path} of ${name} is larger than ${String(MEMORY / 1_000_000)} MB`);
      if (held + size > MEMORY) await written();
      held += size;
      const bytes = new Uint8Array(size);
      let at = 0;
      for await (const part of data) {
        bytes.set(part, at);
        at += part.length;
      }
      // A cut file: readTar gives the refusal.
      if (at < size) return null;
      for (const [place, { sha256 }] of places) {
        const put = capabilities.bindings.BUNDLES.put(fileKey(version, place), bytes, {
          sha256,
          httpMetadata: { contentType: contentType(place) },
          ...ifAbsent(),
        });
        puts.push(settled(put));
      }
      wanted.delete(path);
      return null;
    },
    messages,
  );
  await written();
  if (read._tag === "Left") return read;
  const [missing] = wanted.keys();
  if (missing != null) return refused(`the archive of ${name} has no ${missing}`);
  // Last: the record says that R2 has each file. Two first builds at the same time write the same bytes.
  const player: Player = { lite: aulaPlayer.lite };
  await capabilities.bindings.BUNDLES.put(recordKey(version), JSON.stringify(player), ifAbsent());
  console.log(
    JSON.stringify({
      message: "aula-cloud store player",
      aula: version,
      files: Object.keys(aulaPlayer.files).length,
      ms: capabilities.clock.wall() - started,
    }),
  );
  return { _tag: "Right", right: null };
}
