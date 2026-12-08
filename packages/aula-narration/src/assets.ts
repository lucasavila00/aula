// The files that aula loads from a host, not from the site (#956): the narrator's weight file
// and the stems of the music. Each family of files has one host (a base URL), and each host
// serves a file at `<host><sha256>/<file>`. The URL holds the SHA-256, so it never changes, and a
// copy that is kept by its URL cannot be old. The CLI keeps the files in its cache with the same
// layout (`<cache>/<sha256>/<file>`, node.ts), and `aula web` serves them at `LOCAL_ASSETS`.

/** A pinned file: its name on the host, its size and its SHA-256. */
export interface AssetFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** The path of `file` from its host or its cache folder: `<sha256>/<file>`. */
export const assetPath = (file: AssetFile): string => `${file.sha256}/${file.path}`;

/** The URL of `file` on `host` (a base URL that ends with `/`). */
export const assetUrl = (host: string, file: AssetFile): string => `${host}${assetPath(file)}`;

/** The host of `aula web`: the server serves each file from the CLI's cache at this path. */
export const LOCAL_ASSETS = "/aula-assets/";
