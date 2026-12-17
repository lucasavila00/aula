// The names of the shared values of the page (`BrowserPoolOptions.shared`) that hold hosted files:
// the files of the voices that are not aula-voice (#934) and of the pt-BR tagger. The page
// downloads a file when a worker asks for it.

import type { PinnedFile } from "aula-voice";

/** The name of the shared value that holds the bytes of the G2P data file `name` of the engine. */
export const g2pFileName = (name: string): string => `g2p-file:${name}`;

/** The name of the shared value that holds the bytes of the hosted file `file`, by its SHA-256. */
export const hostedFileName = (file: PinnedFile): string => `hosted-file:${file.sha256}`;
