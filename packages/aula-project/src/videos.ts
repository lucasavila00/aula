// The video build of the web app: one object over the workspace's projects and the narrator. The
// build keeps one video, the chosen one, and the player watches the state of its build.
//
// The build loads the workspace's projects (the project modules, bundled from the files) one time
// for each change of the files, and keeps them: `list` loads them, and an edit (`refresh`) drops
// them. A pass uses the kept projects, and loads them only when there are none. So the page lists
// the videos each time the set of files changes, and a click builds with no new load.
//
// The clock of a cue is the clock of its speech: for the same words and speed, the narrator's
// `time` and `speak` give the same number of samples and the same start for each word
// (packages/dev-scripts/clock-is-speech.test.ts). So the build makes two things for each chapter:
//
// 1. The drawing. It gets the clock of each cue of the chapter (`time`), makes the narration of
//    the chapter from the clocks (`timeChapter`), and draws the chapter on it. The drawing gives
//    the Lottie, the waits (a move that is longer than its `say`) and the warnings, and the place
//    of each cue sound in the chapter (`placeCues`). No audio is necessary.
// 2. The sound of each cue. It speaks one cue (`speak`), compares the speech with the clock of the
//    cue, and publishes its samples with the waits inside it (`cueSamples`). A speech that is not
//    on its clock is an error that stops the app.
//
// The build has one loop and one order: the cues of the video from the cue at the position to the
// end, then from the start to the position. For each cue, it draws its chapter if this pass did
// not draw it, then speaks the cue if it has no sound. The loop looks at the position again before
// each request to the narrator, so a seek only sets the position: the request in progress ends,
// its result is kept, and the loop continues from the new position.
//
// Until a chapter is drawn, its length on the timeline is the engine's estimate from its text
// (`estimateNarration`). The build adds the lengths of the chapters as whole samples, and divides
// by the rate one time for each start.
//
// The build keeps the clock and the speech of each cue of the chosen video by the key of the cue:
// its words (with the readings of `pronounce` and of the lexicons) and its speed. After an edit
// (`refresh`), it loads the workspace again and runs the loop again from the player's position.
// It draws each chapter again, and the narrator gets a request only for a cue with a new key. A
// drawing that is equal to the published one is not published again. After a whole pass, the
// build drops the keys that the script no longer has.

import type { Capabilities, Capability } from "@beff/diy";
import type { Either } from "@beff/aula/errors";
import { type Diagnostic, estimateNarration, type Narration, type ScriptCue } from "@beff/aula/text";
import { type CuePlace, cueSamples, placeCues, type Speech, timeChapter, type Timing } from "@beff/aula-narration";

import type { BuildLike, BuildState, BuildWatcher, BuiltChapter, VoiceCapability } from "./video-types.ts";
import type { LocalProject } from "./workspace.ts";

/** The workspace's projects, loaded from the files now on each call; a Left has the diagnostics of
 * the workspace's code. */
interface WorkspaceLike {
  projects(): Promise<Either<Diagnostic[], LocalProject[]>>;
}
export type WorkspaceCapability = Capability<"workspace", WorkspaceLike>;

export type BuildCapabilities = Capabilities<VoiceCapability | WorkspaceCapability>;

/** The key of a cue: its words and its speed. */
const keyOf = (cue: ScriptCue): string => JSON.stringify([cue.words, cue.speed]);

/** What the build keeps of one cue, by its key. */
interface Kept {
  timing: Timing;
  /** Its speech, once it is spoken. */
  speech?: Speech;
  /** Its sound at each place where it was published, by the waits inside it (as JSON): so a new
   * drawing with the same place gives the same samples. */
  sounds: Map<string, Float32Array<ArrayBuffer>>;
}

/** One drawing of a chapter. */
interface Drawing {
  /** What it was made from: the keys of its cues, the narration, the Lottie and the waits. */
  made: string;
  chapter: BuiltChapter;
  keys: string[];
  places: CuePlace[];
  warnings: Diagnostic[];
}

/** A place in the video: a chapter and the seconds from its start. */
interface Place {
  chapter: number;
  seconds: number;
}

/** The next thing that the loop makes. */
type Step = { kind: "time"; cue: ScriptCue } | { kind: "draw"; chapter: number } | { kind: "speak"; cue: ScriptCue };

/** Throws when `speech` is not on the clock `timing` of `cue`: another number of samples, or
 * another start of a word. */
function onClock(cue: ScriptCue, speech: Speech, timing: Timing): void {
  const fail = (detail: string): never => {
    throw new Error(`the speech of ${JSON.stringify(cue.text)} is not on its clock: ${detail}`);
  };
  if (speech.sampleRate !== timing.sampleRate || speech.samples.length !== timing.samples) {
    fail(`${String(speech.samples.length)} samples, and the clock has ${String(timing.samples)}`);
  }
  const words = timing.words ?? [];
  if (speech.words.length !== words.length) {
    fail(`${String(speech.words.length)} words, and the clock has ${String(words.length)}`);
  }
  speech.words.forEach((word, i) => {
    const start = words[i]?.start;
    if (word.start !== start)
      fail(`word ${String(i + 1)} starts at ${String(word.start)} s, and at ${String(start)} s on the clock`);
  });
}

/** The build of the chosen video. */
class Build {
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  titles: string[] = [];
  script: ScriptCue[][] = [];
  /** The engine's estimate of each chapter, from its text. */
  estimates: Narration[] = [];
  /** The published drawing of each chapter. */
  drawings: (Drawing | undefined)[] = [];
  /** The chapters that this pass drew. */
  drawn: boolean[] = [];
  kept = new Map<string, Kept>();
  /** The position: the place of the last seek, or of the player at the last edit. */
  place: Place = { chapter: 0, seconds: 0 };
  /** True when an edit came during a pass: the loop starts again after the request in progress. */
  stale = false;
  /** True when the viewer chose another video: the loop stops after the request in progress. */
  halted = false;
  running = false;
  errors: Diagnostic[] = [];
  /** The player that watches this build, if any. */
  watcher: BuildWatcher | null = null;
  /** The loop in progress: it rejects with an error that stopped it. */
  done: Promise<void> = Promise.resolve();

  /** Gives the new state to the watcher. */
  changed(): void {
    this.watcher?.changed(this.state());
  }

  /** The rate of the timeline: the rate of the drawings, or of the estimate before the first
   * drawing. */
  rate(): number {
    return this.drawings.find((d) => d !== undefined)?.chapter.rate ?? this.estimates[0]?.sampleRate ?? 1;
  }

  /** The start of each chapter and the end of the video, in samples at `rate`. */
  samples(rate: number): number[] {
    const ends = [0];
    this.script.forEach((_, i) => {
      const drawing = this.drawings[i];
      const estimate = this.estimates[i];
      const length = drawing
        ? drawing.chapter.length
        : estimate
          ? Math.round((estimate.endFrame * rate) / estimate.sampleRate)
          : 0;
      ends.push((ends[i] ?? 0) + length);
    });
    return ends;
  }

  /** The start of each chapter and the end of the video, in seconds. */
  seconds(): number[] {
    const rate = this.rate();
    return this.samples(rate).map((sample) => sample / rate);
  }

  /** The place of video second `seconds`. */
  at(seconds: number): Place {
    const starts = this.seconds().slice(0, -1);
    const chapter = Math.max(
      0,
      starts.findLastIndex((start) => start <= seconds),
    );
    return { chapter, seconds: Math.max(0, seconds - (starts[chapter] ?? 0)) };
  }

  /** The cues in the order of the loop: from the cue at the position to the end, then from the
   * start to the position. Each is its chapter and its index. */
  order(): [number, number][] {
    const all = this.script.flatMap((cues, chapter) => cues.map((_, index): [number, number] => [chapter, index]));
    const { chapter, seconds } = this.place;
    const drawing = this.drawn[chapter] ? this.drawings[chapter] : undefined;
    // In a chapter that this pass drew, the first cue that ends after the position; else the
    // chapter's first cue, after its drawing.
    let first = 0;
    if (drawing) {
      const sample = seconds * drawing.chapter.rate;
      const found = drawing.places.findIndex((place) => place.at + place.length > sample);
      first = found === -1 ? drawing.places.length : found;
    }
    const from = Math.max(
      0,
      all.findIndex(([c, i]) => c > chapter || (c === chapter && i >= first)),
    );
    return [...all.slice(from), ...all.slice(0, from)];
  }

  /** The next thing to make, in the order of the loop; null when the pass is done. */
  next(): Step | null {
    for (const [chapter, index] of this.order()) {
      const cues = this.script[chapter] ?? [];
      if (!this.drawn[chapter]) {
        const missing = cues.find((cue) => !this.kept.has(keyOf(cue)));
        return missing ? { kind: "time", cue: missing } : { kind: "draw", chapter };
      }
      const cue = cues[index];
      if (cue && !this.kept.get(keyOf(cue))?.speech) return { kind: "speak", cue };
    }
    return null;
  }

  /** The sound of the cue `key` at `place`, or undefined when it is not spoken. */
  sound(key: string, place: CuePlace): Float32Array<ArrayBuffer> | undefined {
    const kept = this.kept.get(key);
    if (!kept?.speech) return undefined;
    const waits = JSON.stringify(place.waits);
    let samples = kept.sounds.get(waits);
    if (!samples) {
      samples = cueSamples(kept.speech, place);
      kept.sounds.set(waits, samples);
    }
    return samples;
  }

  /** Draws chapter `index` of `project` on the clocks of its cues, and publishes the drawing when
   * it differs from the published one. A Left has the diagnostics of the drawing. */
  draw(project: LocalProject, index: number): Either<Diagnostic[], void> {
    const cues = this.script[index] ?? [];
    const keys = cues.map(keyOf);
    const timings = keys.map((key) => {
      const kept = this.kept.get(key);
      if (!kept) throw new Error(`no clock of the cue ${key}`);
      return kept.timing;
    });
    const narration = timeChapter(cues, timings);
    const drawn = project.render(index, narration);
    if (drawn._tag === "Left") return drawn;
    const { lottie, waits, warnings } = drawn.right;
    this.drawn[index] = true;
    const made = JSON.stringify([keys, narration, lottie, waits]);
    if (this.drawings[index]?.made === made) return { _tag: "Right", right: undefined };
    const places = placeCues(narration, waits);
    const chapter: BuiltChapter = {
      animation: JSON.parse(lottie),
      rate: narration.sampleRate,
      length: narration.endFrame + waits.reduce((sum, wait) => sum + wait.samples, 0),
      cues: places.map((place, i) => ({
        at: place.at,
        length: place.length,
        samples: this.sound(keys[i] ?? "", place),
      })),
    };
    this.drawings[index] = { made, chapter, keys, places, warnings };
    this.changed();
    return { _tag: "Right", right: undefined };
  }

  /** Publishes the sound of the cue `key` in each drawing that has it. */
  spoken(key: string): void {
    this.drawings.forEach((drawing, index) => {
      if (!drawing?.keys.includes(key)) return;
      const cues = drawing.chapter.cues.map((cue, i) => {
        const place = drawing.places[i];
        return drawing.keys[i] === key && place ? { ...cue, samples: this.sound(key, place) } : cue;
      });
      this.drawings[index] = { ...drawing, chapter: { ...drawing.chapter, cues } };
    });
    this.changed();
  }

  /** Drops the cues that the script no longer has. */
  forget(): void {
    const live = new Set(this.script.flat().map(keyOf));
    for (const key of this.kept.keys()) if (!live.has(key)) this.kept.delete(key);
  }

  state(): BuildState {
    const starts = this.seconds();
    const duration = starts.pop() ?? 0;
    return {
      building: this.running,
      timeline: this.script.map((_, i) => ({ title: this.titles[i] ?? "", start: starts[i] ?? 0 })),
      duration,
      errors: this.errors,
      warnings: this.drawings.flatMap((drawing) => drawing?.warnings ?? []),
      chapters: this.drawings.map((drawing) => drawing?.chapter),
    };
  }
}

/** The build over the projects of `capabilities.workspace`. */
export function localVideos(capabilities: BuildCapabilities): {
  build: BuildLike;
  /** Files changed, with the player at video second `seconds`: the kept projects are dropped, and
   * the build loads them again and runs its loop again from that position. */
  refresh(seconds: number): void;
  /** Stops the build after its request in progress, and drops it: the viewer chose a video that
   * the files do not have yet. */
  halt(): void;
  /** Stops the build after its request in progress, for good: an error stopped the app. */
  stop(): void;
  /** The loop in progress (resolved when none runs). It rejects with an error that stopped it:
   * the app's listener gets that error as a rejection that no code handles. */
  idle(): Promise<void>;
} {
  /** The build of the chosen video. */
  let current: Build | null = null;
  /** True after `stop`: no build runs again. */
  let stopped = false;
  /** The projects of the last load: `list` loads them again, `refresh` drops them. */
  let loaded: Promise<Either<Diagnostic[], LocalProject[]>> | null = null;
  const load = (): Promise<Either<Diagnostic[], LocalProject[]>> => {
    loaded = capabilities.workspace.projects();
    return loaded;
  };

  /** One pass of the loop. A Left has the diagnostics of the workspace's code that stopped it:
   * the player shows them until an edit. Other errors go up to the app's listener. */
  const pass = async (build: Build): Promise<Either<Diagnostic[], void>> => {
    const projects = await (loaded ?? load());
    if (projects._tag === "Left") return projects;
    const project = projects.right.find((p) => p.name === build.name);
    if (!project) throw new Error(`the workspace has no project ${build.name}`);
    const read = project.script();
    if (read._tag === "Left") return read;
    const { script } = read.right;
    build.titles = project.titles;
    build.script = script;
    build.estimates = script.map((cues) => estimateNarration(cues));
    if (build.drawings.length !== script.length)
      build.drawings = Array.from({ length: script.length }, () => undefined);
    build.drawn = Array.from({ length: script.length }, () => false);
    build.changed();
    for (let step = build.next(); step && !build.stale && !build.halted; step = build.next()) {
      if (step.kind === "draw") {
        const drawn = build.draw(project, step.chapter);
        if (drawn._tag === "Left") return drawn;
        continue;
      }
      const { cue } = step;
      const key = keyOf(cue);
      if (step.kind === "time") {
        const timing = await capabilities.voice.time(cue.words, cue.speed);
        build.kept.set(key, { timing, sounds: new Map() });
        continue;
      }
      const speech = await capabilities.voice.speak(cue.words, cue.speed);
      const kept = build.kept.get(key);
      if (!kept) throw new Error(`no clock of the cue ${key}`);
      onClock(cue, speech, kept.timing);
      kept.speech = speech;
      build.spoken(key);
    }
    if (!build.stale && !build.halted) build.forget();
    return { _tag: "Right", right: undefined };
  };

  const run = (build: Build): void => {
    build.running = true;
    build.done = (async () => {
      try {
        for (;;) {
          build.stale = false;
          const passed = await pass(build);
          build.errors = passed._tag === "Left" ? passed.left : [];
          if (!build.stale || build.halted) break;
        }
      } finally {
        // Also after an error that goes up: an edit starts the build again.
        build.running = false;
        build.changed();
      }
    })();
  };

  return {
    refresh: (seconds) => {
      loaded = null;
      const build = current;
      if (stopped || !build) return;
      build.place = build.at(seconds);
      if (build.running) build.stale = true;
      else run(build);
    },
    halt: () => {
      if (!current) return;
      current.halted = true;
      current.watcher = null;
      current = null;
    },
    stop: () => {
      stopped = true;
      if (!current) return;
      current.halted = true;
      current.watcher = null;
    },
    idle: () => current?.done ?? Promise.resolve(),
    build: {
      list: async () => {
        const projects = await load();
        if (projects._tag === "Left") return projects;
        return {
          _tag: "Right",
          right: projects.right.map(({ name, title, section }) => ({
            name,
            title,
            ...(section === undefined ? {} : { section }),
          })),
        };
      },
      watch: (name, watcher) => {
        if (stopped) return;
        if (current?.name !== name) {
          // Another video: the build of the old one stops after its request in progress, and its
          // drawings and sounds go.
          if (current) {
            current.halted = true;
            current.watcher = null;
          }
          current = new Build(name);
          run(current);
        }
        current.watcher = watcher;
        current.changed();
      },
      seek: (name, seconds) => {
        if (current?.name === name) current.place = current.at(seconds);
      },
    },
  };
}
