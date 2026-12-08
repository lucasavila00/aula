// The names of the shared values of the page (`BrowserPoolOptions.shared`) that hold the files of
// the voices that are not aula-voice (#934): the page downloads a file when a worker asks for it.

import type { PinnedFile } from "@beff/aula-narration";

/** The name of the shared value that holds the bytes of the file `file` of a voice. */
export const voiceFileName = (file: PinnedFile): string => `voice-file:${file.path}`;
