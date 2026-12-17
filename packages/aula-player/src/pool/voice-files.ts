// The names of the shared values of the page (`BrowserPoolOptions.shared`) that hold aula's own
// files: the files of its packages, their compiled modules, and the hosted files of the voices that
// are not aula-voice and of the taggers. The page reads a file when a worker asks for it.

import type { FileUrl, PinnedFile } from "aula-engine";

/** The name of the shared value that holds the bytes of the file of aula's packages at `url`. */
export const packagedName = (url: FileUrl): string => `packaged:${url.href}`;

/** The name of the shared value that holds the compiled module of the wasm file at `url`. */
export const wasmName = (url: FileUrl): string => `wasm:${url.href}`;

/** The name of the shared value that holds the bytes of the hosted file `file`, by its SHA-256. */
export const hostedFileName = (file: PinnedFile): string => `hosted-file:${file.sha256}`;
