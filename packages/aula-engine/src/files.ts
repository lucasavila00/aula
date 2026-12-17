// The storage of aula's own files (`assets`): the files that an aula package ships, their compiled
// wasm modules, and the pinned files of aula's asset host. Each entry gives it: Node reads the
// packages and keeps the hosted files in its asset cache, the page fetches them and keeps them in
// Cache Storage, and a worker gets them from its parent.
//
// The asset host serves each pinned file at `<host><sha256>/<file>`. The URL holds the SHA-256, so
// it never changes, and a copy that is kept by its URL cannot be old. The CLI keeps the files in
// its cache with the same layout (`<cache>/<sha256>/<file>`).

import type { Capability } from "@beff/diy";

import type { CoreModule } from "./load.ts";

/** The URL of a file of an aula package (a `URL` of `import.meta.url`). Only its `href` is named:
 * the published types of @beff/aula name no type of the platform. */
export interface FileUrl {
  readonly href: string;
}

/** A pinned file: its name on the host, its size and its SHA-256. */
export interface AssetFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** A pinned file of the asset host: its path in the asset cache (`<sha256>/<file>`), its URL on
 * its host (`assetUrl`), its size and its SHA-256. */
export interface PinnedFile {
  path: string;
  url: string;
  bytes: number;
  sha256: string;
}

/** The path of `file` from its host or its cache folder: `<sha256>/<file>`. */
export const assetPath = (file: AssetFile): string => `${file.sha256}/${file.path}`;

/** The URL of `file` on `host` (a base URL that ends with `/`). */
export const assetUrl = (host: string, file: AssetFile): string => `${host}${assetPath(file)}`;

/** aula's own files. `packaged(url)`: the bytes of a file that an aula package ships. `wasm(url)`:
 * its compiled module. `hosted(file)`: the bytes of a pinned file of the asset host, with its
 * SHA-256 checked. */
export interface Assets {
  packaged(url: FileUrl): Promise<Uint8Array>;
  wasm(url: FileUrl): Promise<CoreModule>;
  hosted(file: PinnedFile): Promise<Uint8Array>;
}
export type AssetsCapability = Capability<"assets", Assets>;
