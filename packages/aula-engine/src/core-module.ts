// The values that go in and out of a plain core module (scripts/core-module-build.ts): the sampler, and the voice of
// @beff/aula-voice. A caller writes the bytes of an argument where the module says (`stage`), and a call that fails keeps
// its error (`problemOf`).

/** The exports that a core module needs to take bytes and to tell its error. */
interface Staged {
  memory: { buffer: ArrayBuffer };
  stage(length: number): number;
  error_ptr(): number;
  error_len(): number;
}

/** Writes the bytes of `data` where the next call of the module reads them. */
export function stage(e: Staged, data: Uint8Array | Int32Array | Uint32Array | Float32Array): void {
  const at = e.stage(data.byteLength);
  new Uint8Array(e.memory.buffer, at, data.byteLength).set(
    new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  );
}

/** The error that the last call of the module kept. */
export const problemOf = (e: Staged): string => textAt(e, e.error_ptr(), e.error_len());

/** The text of `length` bytes at `at`. A browser decodes no bytes of a memory that threads share, so it is a copy. */
export const textAt = (e: Pick<Staged, "memory">, at: number, length: number): string =>
  new TextDecoder().decode(new Uint8Array(e.memory.buffer, at, length).slice());
