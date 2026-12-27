// A fake speech server (docs/contracts/speech-server.md): its list of voices, and the speech of a sentence.

/** The id of its one voice. */
export const SERVER_VOICE = "acme/maeve";

/** Its answer to `GET /voices`. */
export const serverVoices = (): string =>
  JSON.stringify({
    voices: [
      {
        id: SERVER_VOICE,
        name: "Maeve",
        gender: "female",
        locale: "en-US",
        description: "A clear voice.",
        version: "1",
      },
    ],
  });

/** A WAV file of 16-bit mono PCM at 24 kHz: a tone of 60 ms for each character of `text`. */
export function speechWav(text: string): Uint8Array<ArrayBuffer> {
  const rate = 24_000;
  const samples = Math.max(1, Math.round((rate * 60 * text.length) / 1000));
  const out = new Uint8Array(44 + samples * 2);
  const view = new DataView(out.buffer);
  const ascii = (at: number, word: string): void => {
    for (let i = 0; i < word.length; i++) out[at + i] = word.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    view.setInt16(44 + i * 2, Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / rate)), true);
  }
  return out;
}
