// The check of the files that the page loads from a host (#956): the narrator's weight file and
// the stems of the music. The page checks the SHA-256 of each download here, before it keeps it
// (asset-cache.ts). A page that is not a secure context (for
// example `aula web` on a LAN address over http) has no SubtleCrypto: it does not check.

import type { Either } from "@beff/aula-core/errors";

const hex = (digest: ArrayBuffer): string =>
  [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** Checks that `bytes`, the file at `url`, has the SHA-256 `sha256`: a Left says why not. */
export async function checkAsset(
  subtle: Pick<SubtleCrypto, "digest"> | undefined | null,
  url: string,
  bytes: Uint8Array<ArrayBuffer>,
  sha256: string,
): Promise<Either<string, null>> {
  if (!subtle) return { _tag: "Right", right: null };
  const got = hex(await subtle.digest("SHA-256", bytes));
  if (got !== sha256) return { _tag: "Left", left: `${url}: the file has the SHA-256 ${got}, not ${sha256}` };
  return { _tag: "Right", right: null };
}
