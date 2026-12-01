// The speech of narrated cues in the origin private file system (OPFS): the samples
// (`<key>.f32`, 32-bit floats) and the sample rate and word times (`<key>.json`), named by the
// SHA-256 of the cue's key, so a cue whose words did not change is not narrated again, also
// after a reload.

import type { WordTime } from "@beff/aula-narration";

import type { SpeechStore } from "@beff/aula-narration";
import { fileIn } from "../handles.ts";
import { Parsers } from "../parsers.ts";

/** The hex SHA-256 of a text. */
export type Digest = (text: string) => Promise<string>;

/** What `<key>.json` holds: the speech without its samples. */
export interface StoredSpeech {
  sampleRate: number;
  words: WordTime[];
}

/** The store in the OPFS folder that `open` gives. */
export function opfsStore(open: () => Promise<FileSystemDirectoryHandle>, digest: Digest): SpeechStore {
  const file = async (name: string): Promise<File | null> => {
    const handle = await fileIn(await open(), name);
    return handle ? handle.getFile() : null;
  };
  const write = async (name: string, data: BlobPart): Promise<void> => {
    const writable = await (await (await open()).getFileHandle(name, { create: true })).createWritable();
    await writable.write(new Blob([data]));
    await writable.close();
  };
  return {
    get: async (key) => {
      const name = await digest(key);
      const [samples, words] = await Promise.all([file(`${name}.f32`), file(`${name}.json`)]);
      if (!samples || !words) return null;
      const parsed = Parsers.StoredSpeech.safeParse(JSON.parse(await words.text()));
      if (!parsed.success) return null;
      return { samples: new Float32Array(await samples.arrayBuffer()), ...parsed.data };
    },
    put: async (key, speech) => {
      const name = await digest(key);
      // The samples first: a cue counts as stored once its word times exist.
      await write(`${name}.f32`, speech.samples.slice().buffer);
      const stored: StoredSpeech = { sampleRate: speech.sampleRate, words: speech.words };
      await write(`${name}.json`, JSON.stringify(stored));
    },
  };
}
