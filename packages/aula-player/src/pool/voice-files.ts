// The names of the shared values of the page (`BrowserPoolOptions.shared`): the URL of the site
// root, and aula's own files: the compiled modules of its packages, and the hosted
// files of the voices that are not aula-voice, of the text models and of the music. The page reads a
// file when a worker asks for it.

import type { FileUrl, PinnedFile } from "aula-engine";

/** The name of the shared value that holds the URL of the site root (`FilesLike.root`): a worker
 * reads the code of a video bundle from it, not from its own URL (the
 * worker of a card is a `blob:` URL, and its player files are not in the site). */
export const SITE_ROOT = "site-root";

/** The name of the shared value that holds the compiled module of the wasm file of aula's packages at `url`: the name of
 * the file with no hash. A bundler gives a file another URL in each build, so a page and a worker of two builds have one
 * name for it. */
export const wasmName = (url: FileUrl): string =>
  `wasm:${(url.href.split("/").at(-1) ?? "").replace(/-[\w-]{8}(?=\.wasm$)/, "")}`;

/** The name of the shared value that holds the bytes of the hosted file `file`, by its SHA-256. */
export const hostedFileName = (file: Pick<PinnedFile, "sha256">): string => `hosted-file:${file.sha256}`;

/** The SHA-256 of the hosted file of the shared value `name` (`hostedFileName`), or undefined for
 * another value. */
export const hostedSha256 = (name: string): string | undefined | null =>
  name.startsWith("hosted-file:") ? name.slice("hosted-file:".length) : undefined;

/** A hosted file as the page shares it: its bytes, or the message of a download that failed (a
 * stem of the music: the build shows it as an error of the music). */
export type SharedFile = ArrayBuffer | SharedArrayBuffer | { failed: string };
