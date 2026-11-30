// Narrated chapters in the origin private file system (OPFS): the samples (`<key>.f32`, 32-bit
// floats) and the cues (`<key>.json`), named by the SHA-256 of the chapter's key, so a chapter
// whose spoken text did not change is not narrated again, also after a reload.

import type { NarratedChapter, ChapterMeta, ChapterStore } from "./narration.ts";
import { Parsers } from "../parsers.ts";

/** The hex SHA-256 of a text. */
export type Digest = (text: string) => Promise<string>;

/** The store in the OPFS folder that `open` gives. */
export function opfsStore(open: () => Promise<FileSystemDirectoryHandle>, digest: Digest): ChapterStore {
  const file = async (name: string): Promise<File | null> => {
    try {
      return await (await (await open()).getFileHandle(name)).getFile();
      // oxlint-disable-next-line lonim/no-catch -- a file that is not stored is null
    } catch {
      return null;
    }
  };
  const write = async (name: string, data: BlobPart): Promise<void> => {
    const writable = await (await (await open()).getFileHandle(name, { create: true })).createWritable();
    await writable.write(new Blob([data]));
    await writable.close();
  };
  return {
    get: async (key) => {
      const name = await digest(key);
      const [samples, meta] = await Promise.all([file(`${name}.f32`), file(`${name}.json`)]);
      if (!samples || !meta) return null;
      const parsed = Parsers.ChapterMeta.safeParse(JSON.parse(await meta.text()));
      if (!parsed.success) return null;
      return { samples: new Float32Array(await samples.arrayBuffer()), meta: parsed.data };
    },
    put: async (key, chapter: NarratedChapter) => {
      const name = await digest(key);
      // The samples first: a chapter counts as stored once its cues exist.
      await write(`${name}.f32`, chapter.samples.slice().buffer);
      await write(`${name}.json`, JSON.stringify(chapter.meta satisfies ChapterMeta));
    },
  };
}
