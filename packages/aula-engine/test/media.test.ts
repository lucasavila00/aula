import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import { MAX_CLIP_BYTES, type MediaInfo, probeMedia } from "../src/media.ts";

const CLIPS = new URL("../../../fixtures/embed-clip/", import.meta.url);
const file = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, CLIPS)));
const source = (bytes: Uint8Array, size: number) => ({ size, read: () => bytes });
const probe = (bytes: Uint8Array): MediaInfo | string => probeMedia(source(bytes, bytes.length));

/** A WAV header: PCM, mono, 8000 Hz, `samples` samples of 16 bits. */
function wav(samples: number, format: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples * 2);
  const data = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  data.setUint32(4, bytes.length - 8, true);
  bytes.set(new TextEncoder().encode("WAVEfmt "), 8);
  data.setUint32(16, 16, true);
  data.setUint16(20, format, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, 8000, true);
  data.setUint32(28, 16000, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  bytes.set(new TextEncoder().encode("data"), 36);
  data.setUint32(40, samples * 2, true);
  return bytes;
}

describe("probeMedia", () => {
  test("reads the kind, the format and the length of each file the example plays", () => {
    const seen = Object.fromEntries(
      [
        "clips/demo.mp4",
        "clips/demo.webm",
        "samples/tone.wav",
        "samples/tone.mp3",
        "samples/tone.png",
        "samples/tone.jpg",
      ].map((name) => {
        const info = probe(file(name));
        return [
          name,
          typeof info === "string"
            ? info
            : { ...info, ...("seconds" in info ? { seconds: Number(info.seconds.toFixed(2)) } : {}) },
        ];
      }),
    );
    expect(seen["clips/demo.mp4"]).toMatchObject({ kind: "video", format: "mp4" });
    expect(seen["clips/demo.webm"]).toMatchObject({ kind: "video", format: "webm" });
    expect(seen["samples/tone.wav"]).toMatchObject({ kind: "sound", format: "wav" });
    expect(seen["samples/tone.mp3"]).toMatchObject({ kind: "sound", format: "mp3" });
    expect(seen["samples/tone.png"]).toEqual({ kind: "image", format: "png" });
    expect(seen["samples/tone.jpg"]).toEqual({ kind: "image", format: "jpeg" });
    for (const name of ["clips/demo.mp4", "clips/demo.webm", "samples/tone.wav", "samples/tone.mp3"]) {
      const info = seen[name];
      expect(typeof info === "object" && "seconds" in info && info.seconds > 0).toBe(true);
    }
  });

  test("the length of a WAV is its samples over its rate", () => {
    expect(probe(wav(16000, 1))).toEqual({ kind: "sound", format: "wav", seconds: 2 });
  });

  test("a WAV that is not PCM, a WAV with no samples and a truncated file are problems", () => {
    expect(probe(wav(100, 3))).toMatch(/^has a WAV|PCM/);
    expect(probe(wav(0, 1))).toBe("has no length in its header");
    expect(typeof probe(file("clips/demo.mp4").slice(0, 40))).toBe("string");
    expect(typeof probe(file("clips/demo.webm").slice(0, 30))).toBe("string");
  });

  test("a codec that aula does not play is a problem that names the formats", () => {
    const hevc = file("clips/demo.mp4").slice();
    const text = new TextDecoder("latin1").decode(hevc);
    const at = text.lastIndexOf("avc1");
    expect(at).toBeGreaterThan(0);
    hevc.set(new TextEncoder().encode("hvc1"), at);
    const problem = probe(hevc);
    expect(typeof problem === "string" && problem).toContain("H.264");
  });

  test("an unknown format is a problem that names the formats", () => {
    expect(probe(new TextEncoder().encode("just some text, not a media file"))).toContain("unknown format");
  });

  test("a file above the limit is a problem, with no read", () => {
    let read = false;
    const found = probeMedia({
      size: MAX_CLIP_BYTES + 1,
      read: () => {
        read = true;
        return new Uint8Array();
      },
    });
    expect(found).toContain("the limit is 50.0 MB");
    expect(read).toBe(false);
  });
});
