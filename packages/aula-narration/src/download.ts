// The download of aula-voice's weight file in the browser, as the status line shows it: the
// narrator worker of the web app (aula-app's narrator/aula-voice-worker.ts) posts each step while
// the file downloads on first use, and "" when the model is ready.
//
// A step is a short phrase with no capital and no end mark ("downloading the narrator, 12 of
// 34 MB"), so the build puts it in its own line ("Narrating chapter 1 of 9: downloading the
// narrator, 12 of 34 MB").

const MB = 1_000_000;

/** The download step: `received` bytes of `total`. */
export const downloadStep = (received: number, total: number): string =>
  `downloading the narrator, ${String(Math.floor(received / MB))} of ${String(Math.max(1, Math.round(total / MB)))} MB`;

/** The bytes of `response`'s body, which has `total` bytes. It posts the step of each change of
 * the megabytes received to `changed`. */
export async function readDownload(
  response: Response,
  total: number,
  changed: (step: string) => void,
): Promise<ArrayBuffer> {
  const body = response.body;
  if (!body) return response.arrayBuffer();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let shown = downloadStep(0, total);
  const reader = body.getReader();
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    chunks.push(chunk.value);
    received += chunk.value.byteLength;
    const step = downloadStep(received, total);
    if (step === shown) continue;
    shown = step;
    changed(step);
  }
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes.buffer;
}
