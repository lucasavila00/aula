// The names of the shared values of the page (`BrowserPoolOptions.shared`): the URL of the site
// root, and aula's own files: the files of its packages, their compiled modules, and the hosted
// files of the voices that are not aula-voice, of the text models and of the music. The page reads a
// file when a worker asks for it.

import { fault, type FileUrl, type PinnedFile } from "aula-engine";
import { CORE, G2P_DATA, SAMPLER } from "aula-engine/capability";

/** The name of the shared value that holds the URL of the site root (`FilesLike.root`): a worker
 * reads the code of a video bundle and the cues of the voice of aula-cloud from it, not from its own URL (the
 * worker of a card is a `blob:` URL, and its player files are not in the site). */
export const SITE_ROOT = "site-root";

/** The name of the shared value that holds the host data of the page (`PageHost` of
 * src/host-data.ts, or null): a worker reads the cues of the voice of aula-cloud from it. */
export const HOST_DATA = "host-data";

/** The file name of each file of aula's packages, by its URL in this bundle. A bundler gives a file
 * another URL in each build, so a page and a worker of two builds name the file by its file name. */
const FILE_NAMES = new Map(
  [...Object.entries(CORE), ["sampler.wasm", SAMPLER] as const, ...Object.entries(G2P_DATA)].map(([name, url]) => [
    url.href,
    name,
  ]),
);

/** The file name of the file of aula's packages at `url`. */
const fileName = (url: FileUrl): string =>
  FILE_NAMES.get(url.href) ?? fault(`${url.href} is no file of aula's packages`, "report it");

/** The name of the shared value that holds the bytes of the file of aula's packages at `url`. */
export const packagedName = (url: FileUrl): string => `packaged:${fileName(url)}`;

/** The name of the shared value that holds the compiled module of the wasm file at `url`. */
export const wasmName = (url: FileUrl): string => `wasm:${fileName(url)}`;

/** The name of the shared value that holds the bytes of the hosted file `file`, by its SHA-256. */
export const hostedFileName = (file: Pick<PinnedFile, "sha256">): string => `hosted-file:${file.sha256}`;

/** The SHA-256 of the hosted file of the shared value `name` (`hostedFileName`), or undefined for
 * another value. */
export const hostedSha256 = (name: string): string | undefined | null =>
  name.startsWith("hosted-file:") ? name.slice("hosted-file:".length) : undefined;

/** A hosted file as the page shares it: its bytes, or the message of a download that failed (a
 * stem of the music: the build shows it as an error of the music). */
export type SharedFile = ArrayBuffer | SharedArrayBuffer | { failed: string };
