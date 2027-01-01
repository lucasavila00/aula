// The page of the sound bench (bench.ts): it plays a file of pieces on the sound output of @beff/aula-voice, or 1 kHz on
// an audio worklet, and keeps where the picture is at each animation frame.

import { type FromOutput, placeOfSound, SOUND_RATE, soundOutput, type SoundPiece } from "@beff/aula-voice/prepared";

declare global {
  interface Window {
    bench: {
      /** Plays from second `at`. */
      play(at: number): void;
      pause(): void;
      /** Another sound, whose places are `seconds` later. */
      change(seconds: number): void;
      /** The time of the computer and the place of the picture, in seconds, at each animation frame where it moves. */
      frames: [number, number][];
      messages: FromOutput[];
    };
  }
}

const PIECE = 30_000;
const LENGTH = 120 * SOUND_RATE;
const query = new URL(location.href).searchParams;

/** The pieces of the file: each one is a `moof` box and the box after it. */
function piecesOf(file: Uint8Array<ArrayBuffer>) {
  const view = new DataView(file.buffer);
  const pieces: SoundPiece[] = [];
  for (let at = 0; at < file.length;) {
    const size = view.getUint32(at);
    if (view.getUint32(at + 4) === 0x6d6f6f66) {
      const start: number = pieces.length * PIECE;
      const bytes = file.slice(at, at + size + view.getUint32(at + size));
      pieces.push({ index: pieces.length, start, length: Math.min(PIECE, LENGTH - start), bytes });
    }
    at += size;
  }
  return pieces;
}

async function element(name: string): Promise<void> {
  const pieces = piecesOf(new Uint8Array(await (await fetch(`/${name}.mp4`)).arrayBuffer()));
  const output = soundOutput(window);
  const frames: [number, number][] = [];
  const messages: FromOutput[] = [];
  let command = 0;
  let generation = 0;
  let segments: Extract<FromOutput, { kind: "segment" }>[] = [];
  output.listen((message) => {
    messages.push(message);
    if (message.kind === "segment" && message.id === command) segments.push(message);
  });
  const send = (shift: number): void => {
    const from = { scale: 1, shift };
    output.send({ kind: "audio", generation: ++generation, pieces, drop: [], limit: LENGTH, last: true, from });
  };
  send(0);
  const frame = (time: number): void => {
    output.check();
    const heard = output.heard(time);
    const segment = segments.findLast((one) => one.time <= heard);
    if (segment?.moving)
      frames.push([(performance.timeOrigin + time) / 1000, placeOfSound(segment, heard, SOUND_RATE) / SOUND_RATE]);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.bench = {
    play: (at) => {
      segments = [];
      output.send({ kind: "play", id: ++command, at: Math.round(at * SOUND_RATE) });
    },
    pause: () => {
      segments = [];
      output.send({ kind: "pause", id: ++command });
    },
    change: (seconds) => {
      send(seconds * SOUND_RATE);
    },
    frames,
    messages,
  };
  document.querySelector("button")?.addEventListener("click", () => {
    void output.resume();
    window.bench.play(1);
  });
}

/** 1 kHz from an audio worklet: what the player did before. With a worklet, Firefox makes the sound on a thread with no
 * real-time priority; an oscillator alone does not show it. */
async function worklet(): Promise<void> {
  const TONE = `registerProcessor("tone", class extends AudioWorkletProcessor {
      process(inputs, [[channel]]) {
        for (let i = 0; i < channel.length; i++)
          channel[i] = 0.3 * Math.sin((2 * Math.PI * ((currentFrame + i) % 48)) / 48);
        return true;
      }
    });`;
  const context = new AudioContext({ latencyHint: "playback", sampleRate: SOUND_RATE });
  await context.audioWorklet.addModule(URL.createObjectURL(new Blob([TONE], { type: "text/javascript" })));
  new AudioWorkletNode(context, "tone").connect(context.destination);
  document.querySelector("button")?.addEventListener("click", () => {
    void context.resume();
  });
}

const sound = query.get("sound");
if (sound == null) await worklet();
else await element(sound);
document.body.dataset["ready"] = "true";
