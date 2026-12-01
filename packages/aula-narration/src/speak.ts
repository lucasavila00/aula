// The narration routes of `aula web` (`POST /speak` and `POST /time`): the web app calls them,
// and the aula command answers them.

/** `POST /speak` and `POST /time`: the text, and its speed (1 is normal; headings use 0.9). */
export interface SpeakRequest {
  text: string;
  speed: number;
}

/** One spoken word: its text, its character offset in the text, and its start and end in
 * seconds from the start of the audio. */
interface SpeechWord {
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

/** The answer of `POST /time`: the clock of the text with no audio (Kokoro's duration
 * predictor): its length in samples at `sample_rate`, and each word's time. */
export interface TimeAnswer {
  sample_rate: number;
  samples: number;
  words: SpeechWord[];
}
