// The download of the narrator's weight file, with its progress: the bytes that arrived and the
// length of the file (the narrator worker reports both to the page's splash).

/** The bytes of `response`'s body. `progress` gets the bytes that arrived, and `total`, at most once
 * in `every` milliseconds by `now`, and once at the end. `total` is the length of the pinned file
 * (`AULA_VOICE_WEIGHTS.bytes`), not the server's `content-length`: a server can send no length, or
 * the length of a compressed body. */
export async function readWithProgress(
  response: Response,
  total: number,
  progress: (received: number, total: number) => void,
  now: () => number,
  every = 100,
): Promise<Uint8Array<ArrayBuffer>> {
  progress(0, total);
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    progress(bytes.length, total);
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  let last = now();
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    const at = now();
    if (at - last >= every) {
      last = at;
      progress(received, total);
    }
  }
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  progress(received, total);
  return bytes;
}
