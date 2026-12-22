// The functions of `node:url` for the commands with no Node: scripts/build-bare.ts puts this module in
// its place. The paths are POSIX paths, and `URL` is the host's.

/** The path of the file at the `file:` URL `url`. */
export function fileURLToPath(url: string | URL): string {
  const { protocol, pathname } = new URL(url);
  if (protocol !== "file:") throw new TypeError(`not a file: URL: ${String(url)}`);
  return decodeURIComponent(pathname);
}

/** The URL of the file at the absolute path `at`. */
export function pathToFileURL(at: string): URL {
  return new URL(`file://${encodeURI(at).replaceAll("#", "%23").replaceAll("?", "%3F")}`);
}
