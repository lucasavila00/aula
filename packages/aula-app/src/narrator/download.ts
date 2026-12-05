// The download of the narrator's weight file, with its progress: the bytes that arrived and the
// length that the server said (the narrator worker reports both to the page's splash).

/** The bytes of `response`'s body. `progress` gets the bytes that arrived, and the length (null
 * when unknown), at most once in `every` milliseconds by `now`, and once at the end. A body with
 * a content encoding has a length of its compressed bytes, not of what arrives: the length is
 * unknown then. */
export async function readWithProgress(
  response: Response,
  progress: (received: number, total: number | null) => void,
  now: () => number,
  every = 100,
): Promise<Uint8Array<ArrayBuffer>> {
  const length = Number(response.headers.get("content-length"));
  const encoding = response.headers.get("content-encoding");
  const total = Number.isFinite(length) && length > 0 && (encoding === null || encoding === "identity") ? length : null;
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
