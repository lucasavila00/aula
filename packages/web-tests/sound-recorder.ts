// The recorder of the sound that a page plays, for the tests that look at the samples (clock.spec.ts, speed.spec.ts,
// voice.spec.ts).

declare global {
  interface Window {
    /** The samples that the page played, in blocks, each with its audio time. */
    played: { time: number; samples: Float32Array }[];
    /** The clock of the recorder, in seconds. */
    audioClock(): number;
    /** Where the element plays, in its seconds. */
    elementTime(): number;
    /** The sample rate of the recorder. */
    playedRate: number;
    /** Each piece that the page gave its audio element, in order: its place in the element, in samples. */
    given: { start: number; end: number }[];
  }
}

/** The page side, before its scripts (`addInitScript`): the sound of the page's audio element goes through an audio context,
 * which records it. */
export function recordSound(): void {
  window.played = [];
  window.given = [];
  // An audio worklet on the audio thread: it gets each block of 128 samples that the graph
  // renders, with its frame, and posts them in batches.
  const TAP = `registerProcessor("tap", class extends AudioWorkletProcessor {
      constructor() { super(); this.batch = []; this.start = 0; }
      process(inputs) {
        if (this.batch.length === 0) this.start = currentFrame;
        const channel = inputs[0]?.[0];
        this.batch.push(channel ? channel.slice() : new Float32Array(128));
        if (this.batch.length === 64) {
          const samples = new Float32Array(this.batch.length * 128);
          this.batch.forEach((block, i) => samples.set(block, i * 128));
          this.port.postMessage({ frame: this.start, samples }, [samples.buffer]);
          this.batch = [];
        }
        return true;
      }
    });`;
  const module = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
  window.audioClock = () => 0;
  window.elementTime = () => 0;
  class Recorded extends Audio {
    constructor() {
      super();
      const context = new AudioContext({ sampleRate: 48_000 });
      window.playedRate = context.sampleRate;
      window.audioClock = () => context.currentTime;
      window.elementTime = () => this.currentTime;
      const source = context.createMediaElementSource(this);
      source.connect(context.destination);
      void context.audioWorklet.addModule(module).then(() => {
        const tap = new AudioWorkletNode(context, "tap");
        tap.port.addEventListener("message", (event: MessageEvent<{ frame: number; samples: Float32Array }>) => {
          window.played.push({ time: event.data.frame / context.sampleRate, samples: event.data.samples });
        });
        tap.port.start();
        source.connect(tap);
        tap.connect(context.destination);
      });
      this.addEventListener("play", () => {
        void context.resume();
      });
      // A test that needs the first sample of a sound clicks before it, and waits for the first block.
      window.addEventListener("pointerdown", () => {
        void context.resume();
      });
    }
  }
  Object.defineProperty(window, "Audio", { value: Recorded });
  // A piece is a `moof` box, whose `tfdt` and `trun` boxes give its first sample and the samples of each frame.
  // oxlint-disable-next-line typescript/unbound-method -- it is called with its buffer below
  const append = SourceBuffer.prototype.appendBuffer;
  SourceBuffer.prototype.appendBuffer = function (data) {
    const view = ArrayBuffer.isView(data)
      ? new DataView(data.buffer, data.byteOffset, data.byteLength)
      : new DataView(data);
    const find = (name: string): number => {
      for (let at = 0; at + 4 <= view.byteLength; at++)
        if (new TextEncoder().encode(name).every((letter, i) => view.getUint8(at + i) === letter)) return at + 4;
      return -1;
    };
    if (find("moov") < 0) {
      const start = this.timestampOffset * 48_000 + Number(view.getBigUint64(find("tfdt") + 4));
      const trun = find("trun");
      let end = start;
      for (let i = 0; i < view.getUint32(trun + 4); i++) end += view.getUint32(trun + 12 + 8 * i);
      window.given.push({ start, end });
    }
    append.call(this, data);
  };
}
