// Narrated chapters in the origin private file system (OPFS): the samples (`<key>.f32`, 32-bit
// floats) and the cues (`<key>.json`), named by the SHA-256 of the chapter's key, so a chapter
// whose spoken text did not change is not narrated again, also after a reload.

import type { NarratedChapter, ChapterMeta, ChapterStore } from "./narration.ts";
import { fileIn } from "../handles.ts";
import { Parsers } from "../parsers.ts";

/** The hex SHA-256 of a text. */
export type Digest = (text: string) => Promise<string>;

/** The store in the OPFS folder that `open` gives. */
export function opfsStore(open: () => Promise<FileSystemDirectoryHandle>, digest: Digest): ChapterStore {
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

/** Narrated chapters that a web server serves under `base` (the Pages build's examples: its
 * narrate.ts writes them at build time), named as in the OPFS store: the samples as 16-bit
 * little-endian PCM (`<name>.pcm`) and the cues (`<name>.json`). Read only. */
export function servedStore(
  fetch: (url: string) => Promise<Response>,
  base: string,
  digest: Digest,
): Pick<ChapterStore, "get"> {
  const get = async (url: string): Promise<Response | null> => {
    const response = await fetch(url);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
    return response;
  };
  return {
    get: async (key) => {
      const name = `${base}${await digest(key)}`;
      const meta = await get(`${name}.json`);
      if (!meta) return null;
      const parsed = Parsers.ChapterMeta.parse(await meta.json());
      const pcm = await get(`${name}.pcm`);
      if (!pcm) throw new Error(`${name}.pcm: missing beside ${name}.json`);
      const view = new DataView(await pcm.arrayBuffer());
      const samples = Float32Array.from({ length: view.byteLength >> 1 }, (_, i) => view.getInt16(i * 2, true) / 32767);
      return { samples, meta: parsed };
    },
  };
}

/** `store`, which first looks in `served`. */
export function withServed(served: Pick<ChapterStore, "get">, store: ChapterStore): ChapterStore {
  return {
    get: async (key) => (await served.get(key)) ?? store.get(key),
    put: (key, chapter) => store.put(key, chapter),
  };
}
