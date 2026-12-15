// The WAV file of narration audio: the audio track of `aula export`.

/** A mono 32-bit float WAV file (format 3, IEEE float) of `samples` at `rate`. The samples are
 * written as they are: no clipping, no rounding. */
export function wav(samples: Float32Array, rate: number): Uint8Array<ArrayBuffer> {
  const data = samples.length * 4;
  const bytes = new Uint8Array(58 + data);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string): void => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 50 + data, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 18, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  view.setUint16(36, 0, true);
  text(38, "fact");
  view.setUint32(42, 4, true);
  view.setUint32(46, samples.length, true);
  text(50, "data");
  view.setUint32(54, data, true);
  samples.forEach((sample, i) => view.setFloat32(58 + i * 4, sample, true));
  return bytes;
}
