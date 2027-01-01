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
  // A piece is a `moof` box and the box of its frames. The boxes `tfdt` and `trun` of the first one give its first sample and the samples
  // of each frame. A change of the element can have several pieces.
  // oxlint-disable-next-line typescript/unbound-method -- it is called with its buffer below
  const append = SourceBuffer.prototype.appendBuffer;
  SourceBuffer.prototype.appendBuffer = function (data) {
    const view = ArrayBuffer.isView(data)
      ? new DataView(data.buffer, data.byteOffset, data.byteLength)
      : new DataView(data);
    /** The places of the boxes from `at` to `end`, by their names. */
    const boxes = (at: number, end: number): [string, number][] => {
      const found: [string, number][] = [];
      for (let box = at; box < end; box += view.getUint32(box))
        found.push([String.fromCharCode(...[4, 5, 6, 7].map((i) => view.getUint8(box + i))), box]);
      return found;
    };
    const inside = (name: string, box: number): number =>
      boxes(box + 8, box + view.getUint32(box)).find(([one]) => one === name)?.[1] ?? NaN;
    for (const [name, moof] of boxes(0, view.byteLength)) {
      if (name !== "moof") continue;
      const traf = inside("traf", moof);
      const start = this.timestampOffset * 48_000 + Number(view.getBigUint64(inside("tfdt", traf) + 12));
      const trun = inside("trun", traf);
      let end = start;
      for (let i = 0; i < view.getUint32(trun + 12); i++) end += view.getUint32(trun + 20 + 8 * i);
      // The silence of the start is no piece of the page.
      if (start >= 48_000) window.given.push({ start, end });
    }
    append.call(this, data);
  };
}
