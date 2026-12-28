// The recorder of the sound that a page plays, for the tests that look at the samples (clock.spec.ts,
// speed.spec.ts).

declare global {
  interface Window {
    /** The samples that the page played, in blocks, each with its audio time. */
    played: { time: number; samples: Float32Array }[];
    /** The clock of the page's audio context, in seconds. */
    audioClock(): number;
    /** The sample rate of the page's audio context. */
    playedRate: number;
    /** Each sound that the page scheduled: the length of its samples, and the audio times of its
     * start and of its stop. */
    voices: { length: number; start: number; stop: number }[];
  }
}

/** The page side, before its scripts (`addInitScript`): records what the page plays, before the output of its audio
 * context. */
export function recordSound(): void {
  window.played = [];
  window.voices = [];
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
  class Recorded extends AudioContext {
    tap: GainNode;
    constructor(options?: AudioContextOptions | null | undefined) {
      super(options == null ? undefined : options);
      window.playedRate = this.sampleRate;
      window.audioClock = () => this.currentTime;
      this.tap = this.createGain();
      this.tap.connect(super.destination);
      const rate = this.sampleRate;
      void this.audioWorklet.addModule(module).then(() => {
        const recorder = new AudioWorkletNode(this, "tap");
        recorder.port.addEventListener("message", (event: MessageEvent<{ frame: number; samples: Float32Array }>) => {
          window.played.push({ time: event.data.frame / rate, samples: event.data.samples });
        });
        recorder.port.start();
        this.tap.connect(recorder);
        recorder.connect(super.destination);
      });
    }
    override get destination(): AudioDestinationNode {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page only connects to it
      return this.tap as unknown as AudioDestinationNode;
    }
    override createBufferSource(): AudioBufferSourceNode {
      const source = super.createBufferSource();
      const start = source.start.bind(source);
      const stop = source.stop.bind(source);
      const voice = { length: 0, start: 0, stop: Infinity };
      source.start = (
        when?: number | null | undefined,
        offset?: number | null | undefined,
        duration?: number | null | undefined,
      ) => {
        Object.assign(voice, { length: source.buffer?.length ?? 0, start: Math.max(when ?? 0, this.currentTime) });
        window.voices.push(voice);
        start(
          when == null ? undefined : when,
          offset == null ? undefined : offset,
          duration == null ? undefined : duration,
        );
      };
      source.stop = (when?: number | null | undefined) => {
        voice.stop = Math.max(when ?? 0, this.currentTime);
        stop(when == null ? undefined : when);
      };
      return source;
    }
  }
  Object.defineProperty(window, "AudioContext", { value: Recorded });
}
