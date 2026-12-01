// The types of gguf.js.

/** A GGUF file, read: its metadata, its tensors and its embedded files. */
export interface GGUF {
  readonly __gguf: unique symbol;
}

export function readGGUF(buffer: ArrayBuffer): GGUF;
