// The HTTP API of `lonim web`: the narration route, which the web app (packages/lonim-app)
// calls in both of its builds, and the workspace's files. src/parsers.ts builds the server's
// Beff validators; the app builds its own from these same types.

/** `POST /speak`: the text to speak, and its speed (1 is normal; headings use 0.9). */
export interface SpeakRequest {
  text: string;
  speed: number;
}

/** One spoken word: its text, its character offset in the text, and its start and end in
 * seconds from the start of the audio. */
export interface SpeechWord {
  text: string;
  char: number;
  start: number;
  end: number;
}

/** The answer of `POST /speak`: mono samples at `sample_rate` (base64 of 32-bit little-endian
 * floats) and each word's time. */
export interface SpeakAnswer {
  sample_rate: number;
  samples: string;
  words: SpeechWord[];
}

/** The answer of `GET /folders/<path>`: the names of the folder's subfolders. */
export interface Folders {
  folders: string[];
}

/** An event of `GET /changes` (server-sent events, one JSON object per event): files of the
 * workspace that the page read have changed. `paths` are from the workspace root, or null when
 * the system did not name them (any file may have changed). */
export interface ChangeEvent {
  type: "changed";
  paths: string[] | null;
}
