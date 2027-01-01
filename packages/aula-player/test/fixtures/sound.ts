// The sound output of @beff/aula-voice with no browser: it follows the same messages on a clock of the test. The bytes of a
// piece are its samples here, and it plays them with no gap: the real element plays in the browser tests.

import { type FromOutput, SOUND_RATE, type SoundPiece, type ToOutput } from "@beff/aula-voice/prepared";

/** The bytes of a piece with `samples`, for `fakeSound`. */
export const bytesOf = (samples: Float32Array<ArrayBuffer>): Uint8Array<ArrayBuffer> => new Uint8Array(samples.buffer);

/** A sound output. `heard` gets each message of it. */
export function fakeSound(heard: (message: FromOutput) => void): {
  send: (message: ToOutput) => void;
  /** The next `count` samples of the output. */
  render: (count: number) => Float32Array;
  /** The page gets an event of the time of the element, when the sound plays. */
  time: () => void;
} {
  let pieces: SoundPiece[] = [];
  let [generation, limit, id, at, frame] = [0, 0, 0, 0, 0];
  let last = false;
  let want = false;
  let moving = false;
  const change = (moves: boolean): void => {
    moving = moves;
    heard({ kind: "segment", id, generation, time: frame / SOUND_RATE, at, moving });
  };
  const has = ({ start, length }: SoundPiece): boolean =>
    start <= at && at < start + length && (last || start + length <= limit);
  let playing: { piece: SoundPiece; samples: Float32Array } | null | undefined = null;
  /** The sample at the place: null when its piece is not there or ends after the limit. */
  const sample = (): number | null | undefined => {
    if (playing == null || !pieces.includes(playing.piece) || !has(playing.piece)) {
      const piece = pieces.find(has);
      playing = piece && { piece, samples: new Float32Array(piece.bytes.buffer) };
    }
    return playing?.samples[at - playing.piece.start];
  };
  return {
    send: (message) => {
      if (message.kind === "audio") {
        const isNew = message.generation !== generation;
        const gone = new Set([...message.drop, ...message.pieces.map(({ index }) => index)]);
        pieces = [...(isNew ? [] : pieces.filter(({ index }) => !gone.has(index))), ...message.pieces];
        ({ generation, limit, last } = message);
        if (!isNew) return;
        at = Math.round(at * (message.from?.scale ?? 1) + (message.from?.shift ?? 0));
        if (moving) change(sample() != null);
        return;
      }
      ({ id } = message);
      want = message.kind === "play";
      if (message.kind === "play") ({ at } = message);
      change(false);
    },
    render: (count) => {
      const block = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const value = want ? sample() : null;
        if (value == null) {
          if (moving) {
            change(false);
            heard({ kind: "stalled", id, generation, at });
          }
        } else {
          if (!moving) change(true);
          block[i] = value;
          at++;
        }
        frame++;
      }
      return block;
    },
    time: () => {
      if (moving) heard({ kind: "moved", id });
    },
  };
}
