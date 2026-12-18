// The pkt-lines of git's protocol (gitprotocol-common): each line has its length first, in 4 hex
// digits; 0000 (a flush) ends a list.

const encoder = new TextEncoder();

/** A flush: the end of a list of pkt-lines. */
export const FLUSH = encoder.encode("0000");

export function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** One pkt-line of the payload. */
export function pkt(payload: string | Uint8Array): Uint8Array<ArrayBuffer> {
  const bytes = typeof payload === "string" ? encoder.encode(payload) : payload;
  return concat([encoder.encode((bytes.length + 4).toString(16).padStart(4, "0")), bytes]);
}
