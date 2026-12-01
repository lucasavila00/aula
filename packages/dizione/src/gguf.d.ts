// The types of gguf.js.

/** A tensor of a GGUF file: its shape (the reader reverses GGUF's order), its GGUF type and its
 * values as float32 (a view on the file for a float32 tensor). */
export interface Tensor {
  readonly shape: readonly number[];
  readonly type: number;
  readonly data: Float32Array<ArrayBuffer>;
}

/** A GGUF file, read: its tensors, and the bytes of each metadata entry (its key, its type and
 * its value, as in the file). */
export interface GGUF {
  readonly tensors: Readonly<Record<string, Tensor>>;
  readonly keys: Readonly<Record<string, Uint8Array<ArrayBuffer>>>;
}

export function readGGUF(buffer: ArrayBuffer): GGUF;
