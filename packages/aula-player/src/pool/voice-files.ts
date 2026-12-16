// The names of the shared values of the page (`BrowserPoolOptions.shared`) that hold hosted files:
// the files of the voices that are not aula-voice (#934) and of the pt-BR tagger (#1638). The page
// downloads a file when a worker asks for it.

import type { PinnedFile } from "aula-voice";

/** The name of the shared value that holds the bytes of the hosted file `file`. */
export const hostedFileName = (file: PinnedFile): string => `hosted-file:${file.path}`;
