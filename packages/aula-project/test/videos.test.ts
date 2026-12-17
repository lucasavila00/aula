import { Capabilities } from "@beff/diy";
import {
  type ChapterClip,
  type Diagnostic,
  type DrawnTimeline,
  type Either,
  estimateNarration,
  type Narration,
  type ScriptCue,
} from "aula-engine";
import type { EngineCapability } from "aula-engine/capability";
import { MUSIC_LIBRARY } from "aula-music";
import { describe, expect, test } from "vitest";

import type { Voice } from "@beff/aula";
import type { BuildState, MusicCapability, Place, VoiceCapability } from "aula-site";
import { readyEnd, readyParts } from "../src/ready.ts";
import {
  KEEP_SECONDS,
  localVideos,
  type NowCapability,
  windowChapters,
  type WindowSpan,
  type WorkspaceCapability,
} from "../src/videos.ts";
import type { LocalVideo } from "../src/workspace.ts";
import { listedOf } from "./listed.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await nodeEngine().getEngine();

const cue = (text: string, kind: ScriptCue["kind"]): ScriptCue => ({
  text,
  words: text.split(" "),
  plain: text.split(" "),
  readers: text.split(" ").map(() => ({ aula: false, phonon: false })),
  sentences: Uint32Array.of(0),
  sentencePause: 1,
  kind,
  pause: 0,
});

/** Four chapters: the title; a heading and two paragraphs; a heading; a heading and two
 * paragraphs. */
const SCRIPT: ScriptCue[][] = [
  [cue("Title.", "title")],
  [cue("One.", "heading"), cue("A one.", "paragraph"), cue("A two.", "paragraph")],
  [cue("Two.", "heading")],
  [cue("Three.", "heading"), cue("B one.", "paragraph"), cue("B two.", "paragraph")],
];
/** The diagnostic of a chapter that breaks. */
const broke = (index: number): Diagnostic => ({
  severity: "error",
  message: `chapter ${String(index)} broke`,
  location: { file: "demo.ts", line: 3, col: 5 },
  stack: [],
  related: [],
});

/** The narrator's clock of each cue, in samples at 10 a second: the chapters are 2, 6, 300 and
 * 10 s (they start at 0, 2, 8 and 308 s), and the title of the other project is 2 s. A cue with no
 * entry is 1 s. */
const CLOCK: Readonly<Record<string, number>> = {
  "Title.": 20,
  "One.": 10,
  "A one.": 20,
  "A two.": 30,
  "Two.": 3000,
  "Three.": 20,
  "B one.": 40,
  "B two.": 40,
  "Other.": 20,
};

/** The clock of `words` at `rate` samples a second: its samples, and word i at i tenths of a
 * second. */
const clockOf = (words: readonly string[], rate: number, clocks: Readonly<Record<string, number>>) => ({
  samples: ((clocks[words.join(" ")] ?? 10) * rate) / 10,
  sampleRate: rate,
  words: words.map((_, i) => (i * rate) / 10),
});

/** The timeline of a chapter drawn on `narration`, as the engine makes it, with a wait of `wait`
 * samples at its start (before its first cue) and the clips `clips`: the fake drawing of the
 * tests. */
const drawnTimeline = (narration: Narration, wait: number, clips: ChapterClip[]): DrawnTimeline => ({
  sampleRate: narration.sampleRate,
  samples: narration.endFrame + wait,
  frames: 0,
  narration: {
    ...narration,
    endFrame: narration.endFrame + wait,
    cues: narration.cues.map((c) => ({
      ...c,
      startFrame: c.startFrame + wait,
      speechStartFrame: c.speechStartFrame + wait,
      endFrame: c.endFrame + wait,
      words: c.words.map((w) => ({ ...w, startFrame: w.startFrame + wait })),
      sentences: c.sentences.map((x) => ({ ...x, startFrame: x.startFrame + wait })),
    })),
  },
  cues: narration.cues.map((c) => {
    const samples = c.endFrame - c.speechStartFrame;
    const at = c.speechStartFrame + wait;
    return { at, samples, pieces: [{ from: 0, at, samples }] };
  }),
  clips,
  moves: new Uint32Array(),
});

/** A build over two fake projects ("demo", and "other" in the section "Extras") and a fake
 * narrator. `rendered` records each draw: the chapter and its cue count. `asked` records each
 * request to the narrator when it comes, and `spoken` each speech when it ends: the speech of a
 * held text waits until the test releases it. */
function setup(options: {
  fail?: number | null | undefined;
  wait?: number | null | undefined;
  /** The seed of the music of "demo", and the stems that the music capability gives. */
  music?:
    | {
        seed: string;
        stems: Promise<Either<string, Int16Array[]>>;
        loaded?: ((report: (done: number) => void) => void) | null | undefined;
      }
    | null
    | undefined;
  /** The rate of the narrator: 10 samples a second, or the rate of the music library. */
  rate?: number | null | undefined;
  /** The workers of the voice: 1 by default, so the requests come one at a time. */
  workers?: number | null | undefined;
  /** The rate of the player's sound: 24 kHz by default; null: the player gives none. */
  soundRate?: number | null | undefined;
  /** The chapters of "demo", and the clock of each cue in samples at 10 a second. */
  video?: { script: ScriptCue[][]; clocks: Readonly<Record<string, number>> } | null | undefined;
  /** The work of the speech of each cue (`Speech.work`): none by default. */
  work?:
    | ((
        text: string,
        voice: Voice,
      ) => { seconds: number; reference?: { work: number; seconds: number } | null | undefined } | null | undefined)
    | null
    | undefined;
}) {
  const rendered: [number, number][] = [];
  /** The order of the reads of the files, the drawings and the requests to the narrator. */
  const events: string[] = [];
  const asked: string[] = [];
  const spoken: string[] = [];
  /** Each chapter's picture: a test edits it. */
  const pictures: string[] = [];
  const script: ScriptCue[][] = (options.video?.script ?? SCRIPT).map((c) => [...c]);
  const project = (name: string, cues: () => ScriptCue[][]): LocalVideo => ({
    id: name,
    file: `${name}/index.ts`,
    series: "course",
    title: name,
    draft: false,
    music: name === "demo" && options.music ? { seed: options.music.seed, track: "major-125" } : false,
    narrator: "aula/aula",
    voice: "aula/aula",
    language: "en",
    captions: { on: true, size: "medium", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "dark",
    page: { accent: { light: "#B4432C", dark: "#F0A080" }, article: true, slides: true },
    background: "#F6F1E7",
    notice: null,
    chapters: cues().length,
    titles: cues().map((c) => (c[0]?.text ?? "").slice(0, -1)),
    names: cues().map((_, i) => (i === 0 ? "title" : `0${String(i)}-chapter`)),
    script: () => {
      if (name === "demo") events.push("script");
      return { _tag: "Right", right: { script: cues().map((c) => [...c]) } };
    },
    texts: () => ({ _tag: "Right", right: [] }),
    readScript: () => {
      if (name === "demo") events.push("read script");
      return Promise.resolve({ _tag: "Right", right: { script: cues().map((c) => [...c]) } });
    },
    readChapter: (index) => {
      if (name === "demo") events.push(`read chapter ${String(index)}`);
      return Promise.resolve();
    },
    chapterPlaces: [],
    thumbnailModule: () => Promise.resolve({ _tag: "Right", right: {} }),
    thumbnail: () => ({ _tag: "Right", right: new Uint8Array() }),
    render: (index, narration) => {
      if (name === "demo") events.push(`render ${String(index)}`);
      if (index === options.fail) return { _tag: "Left", left: [broke(index)] };
      if (name === "demo") rendered.push([index, narration.cues.length]);
      // A stand-in for the bytes of a scene: they change when the picture changes.
      const scene = new TextEncoder().encode(`scene ${pictures[index] ?? ""}`);
      // With `wait`, the narration of the title waits `wait` samples at its start for a move.
      if (options.wait == null || index !== 0)
        return {
          _tag: "Right",
          right: { scene, timeline: drawnTimeline(narration, 0, []), background: "#000000", warnings: [] },
        };
      const warning: Diagnostic = { ...broke(index), severity: "warning", message: "the narration waits" };
      // A sound clip of 120 frames (2 s) in the wait.
      const clips: ChapterClip[] = [
        {
          path: "01-demo/clips/a.mp4",
          image: "01-demo/clips/a.png",
          kind: "sound",
          at: 0,
          samples: 2 * narration.sampleRate,
          frame: 0,
          frames: 120,
          seconds: 2,
        },
      ];
      return {
        _tag: "Right",
        right: {
          scene,
          timeline: drawnTimeline(narration, options.wait, clips),
          background: "#000000",
          warnings: [warning],
        },
      };
    },
  });
  const projects = [project("demo", () => script), project("other", () => [[cue("Other.", "title")]])];
  const held = new Map<string, Promise<void>>();
  const releases = new Map<string, () => void>();
  /** The requests to the narrator in work: now, the most at one time, and the count at the start
   * of each request (itself included). */
  const work = { now: 0, most: 0, at: [] as number[] };
  /** The count of the loads of the workspace's projects. */
  const loads = { count: 0 };
  /** The calls of the narrator, with their voice. */
  const voices: string[] = [];
  /** The player's setting: the voice that it forces, or null to use the recommended voice. */
  const setting: { picked: Voice | null | undefined } = { picked: null };
  /** The fake clock of the build, in milliseconds: a test moves it. */
  const time = { ms: 0 };
  /** The time of the clock at each request, by its text. */
  const started = new Map<string, number>();
  const capabilities = Capabilities.create<
    EngineCapability | MusicCapability | NowCapability | VoiceCapability | WorkspaceCapability
  >({
    getEngine: nodeEngine().getEngine,
    now: () => time.ms,
    music: {
      stems: (files, loaded) => {
        events.push(`music ${files.map((f) => f.path).join(" ")}`);
        options.music?.loaded?.(loaded);
        return options.music?.stems ?? Promise.reject(new Error("this project has no music"));
      },
    },
    workspace: {
      // Each load resolves the videos for the player's setting, as the page's load does (#1461).
      projects: () => {
        loads.count++;
        return Promise.resolve({
          _tag: "Right",
          right: listedOf(projects.map((each) => ({ ...each, voice: setting.picked ?? each.narrator }))),
        });
      },
    },
    voice: {
      workers: () => options.workers ?? 1,
      speak: async ({ words }, voice) => {
        voices.push(`speak ${voice}`);
        const text = words.join(" ");
        events.push(`speak ${text}`);
        asked.push(text);
        started.set(text, time.ms);
        work.now++;
        work.most = Math.max(work.most, work.now);
        work.at.push(work.now);
        await held.get(text);
        work.now--;
        spoken.push(text);
        const clock = clockOf(words, options.rate ?? 10, options.video?.clocks ?? CLOCK);
        const made = options.work?.(text, voice);
        return {
          samples: new Float32Array(clock.samples).fill(0.1),
          sampleRate: clock.sampleRate,
          sentences: null,
          words: clock.words,
          ...(made == null ? {} : { work: made }),
        };
      },
    },
  });
  const built = localVideos(capabilities);
  // Omitted gives the default rate; an explicit `soundRate: null` is a player that gives none.
  const soundRate = "soundRate" in options ? options.soundRate : 24_000;
  if (soundRate != null) built.rate(soundRate);
  /** The last state of each watched video. */
  const states = new Map<string, BuildState>();
  /** Each state that the build gave, in order. */
  const history: BuildState[] = [];
  /** The count of the states that the build gave. */
  const published = { count: 0 };
  return {
    loads,
    work,
    time,
    started,
    published,
    history,
    events,
    voices,
    setting,
    rendered,
    asked,
    spoken,
    pictures,
    script,
    built,
    /** Watches `name`; its states go to `state(name)`. */
    watch: (name: string): void => {
      built.build.watch(name, {
        changed: (state) => {
          published.count++;
          states.set(name, state);
          history.push(state);
        },
      });
    },
    /** Waits until the build is idle. */
    drained: async (): Promise<void> => {
      await built.idle();
      await settle();
    },
    /** The viewer seeks `name` to video second `at`. */
    seek: (name: string, place: Place): void => {
      built.build.seek(name, place);
    },
    /** The last state of `name`. */
    state: (name: string): BuildState => {
      const state = states.get(name);
      if (!state) throw new Error(`${name} is not watched`);
      return state;
    },
    hold: (text: string): void => {
      held.set(text, new Promise((resolve) => releases.set(text, resolve)));
    },
    release: (text: string): void => {
      releases.get(text)?.();
      held.delete(text);
    },
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 500; i++) await Promise.resolve();
};

/** The places of the cues of drawn chapter `index` of `state` in the video timeline: [at, length],
 * in samples from the start of the chapter. */
const places = (state: BuildState, index: number): [number, number][] => {
  const chapter = state.video.chapters[index];
  if (!state.chapters[index] || !chapter) return [];
  return chapter.cues.map((c) => [c.start.sample - chapter.start.sample, c.end.sample - c.start.sample]);
};

/** The samples of chapter `index` of `state`, with its waits. */
const lengthOf = (state: BuildState, index: number): number => {
  const chapter = state.video.chapters[index];
  return chapter ? chapter.end.sample - chapter.start.sample : NaN;
};

/** A sample of 0.1 in the engine's mix: at the gain of the mix. */
const mixed = (): number => {
  const one = { text: "", startFrame: 0, speechStartFrame: 0, endFrame: 1, words: [], sentences: [] };
  const timeline = drawnTimeline({ sampleRate: 24_000, endFrame: 1, cues: [one] }, 0, []);
  using mixer = engine.music.ChapterMix.silent(timeline, 24_000);
  return mixer.mix([Float32Array.of(0.1)], 1)[0] ?? 0;
};

/** For each cue of chapter `index` of `state`: true when its place in the audio of the chapter
 * has its speech (the fake narrator speaks 0.1 in each sample, in the mix at its gain), false when
 * it is silence. */
const heard = (state: BuildState, index: number): boolean[] => {
  const chapter = state.chapters[index];
  if (!chapter?.sound) return [];
  const { sound } = chapter;
  const speech = mixed();
  return places(state, index).map(([at, length]) => {
    const part = sound.subarray(at, at + length);
    if (part.every((x) => x === speech)) return true;
    if (part.every((x) => x === 0)) return false;
    throw new Error(`cue at ${String(at)} is not its speech nor silence`);
  });
};

/** The engine's estimate of chapter `i`, in samples at 10 a second. */
const estimate = (i: number): number => {
  const e = estimateNarration(engine, SCRIPT[i] ?? [], "en");
  return Math.round((e.endFrame * 10) / e.sampleRate);
};

/** The texts of the first three chapters: the window at 0:00 (chapter 3 starts at 308 s). */
const START = [...(SCRIPT[0] ?? []), ...(SCRIPT[1] ?? []), ...(SCRIPT[2] ?? [])].map((c) => c.text);

describe("the app's build", () => {
  test("each cue goes to the narrator with the voice that the page picks for the narrator of the project's theme", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, voices, state } = setup({});
    watch("demo");
    await settle();
    // The state gives the player the fields of the theme for the video's value of its settings, and
    // the mode that the video forces, and the colours of the page.
    expect(state("demo").theme).toEqual({
      narrator: "aula/aula",
      language: "en",
      captions: { on: true, size: "medium", colors: "white-on-dark" },
      pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
      mode: "dark",
      page: { accent: { light: "#B4432C", dark: "#F0A080" }, article: true, slides: true },
      background: "#F6F1E7",
      notice: null,
    });
    expect(voices.filter((call) => call.startsWith("speak ")).length).toBeGreaterThan(0);
    expect(new Set(voices)).toEqual(new Set(["speak aula/aula"]));
  });

  test("after a change of the voice, each cue of the window is spoken again with the new voice", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, voices, built, setting } = setup({});
    watch("demo");
    await settle();
    voices.length = 0;
    setting.picked = "phonon/maeve";
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    // The key of a cue has its voice: no speech of aula-voice stands for the new voice.
    expect(voices.filter((call) => call === "speak phonon/maeve")).toHaveLength(START.length);
    expect(voices.filter((call) => call.endsWith(" aula/aula"))).toEqual([]);
  });

  test.each(["aula/aula", "phonon/maeve"] as const)(
    "with %s, the state counts the cues of each chapter that is not drawn that have their speech",
    async (voice) => {
      await using run = await videoRun(nodeEngine());
      const { watch, setting, state, hold, release } = setup({});
      setting.picked = voice;
      hold("A two.");
      watch("demo");
      await settle();
      // Chapter 1 waits for the held cue: its clock is its speech.
      expect(state("demo").speeches.slice(0, 2)).toEqual([null, { done: 2, total: 3 }]);
      release("A two.");
      await settle();
      expect(state("demo").speeches[1]).toBeNull();
    },
  );

  test("after a change of the voice, the drawings of the old voice keep their picture with no sound until the new voice draws them", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, built, setting, state, hold, release } = setup({});
    watch("demo");
    await settle();
    const before = state("demo").chapters[0];
    expect(before?.sound).toBeDefined();
    hold("Title.");
    setting.picked = "phonon/maeve";
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    // The new voice has no clock of the title yet: chapter 0 shows the picture of the old voice,
    // with no sound and no spoken cue.
    const held = state("demo").chapters[0];
    expect(held?.stale).toBe(true);
    expect(held?.scene).toBe(before?.scene);
    expect(held?.sound).toBeUndefined();
    expect(held?.cues.every((c) => !c.spoken)).toBe(true);
    // Back to the old voice before the new one spoke: the chapter is drawn again, with its sound.
    setting.picked = null;
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    release("Title.");
    await settle();
    const after = state("demo").chapters[0];
    expect(after?.stale).toBe(false);
    expect(after?.sound).toBeDefined();
    expect(after?.cues.every((c) => c.spoken)).toBe(true);
  });

  test("the script is read once, the first request is the first speech, and each chapter reads its files just before its drawing", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, events, hold } = setup({});
    hold("A one.");
    watch("demo");
    await settle();
    expect(events).toEqual(["read script", "speak Title.", "read chapter 0", "render 0", "speak One.", "speak A one."]);
  });

  test("a chapter reads its files once, just before its drawing", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, events } = setup({});
    watch("demo");
    await settle();
    const reads = events.filter((e) => e.startsWith("read chapter") || e.startsWith("render"));
    expect(reads).toEqual(["read chapter 0", "render 0", "read chapter 1", "render 1", "read chapter 2", "render 2"]);
    expect(events.filter((e) => e === "script" || e === "read script")).toEqual(["read script"]);
  });

  test("a chapter is published with its drawing when each of its cues has its speech, with the places of its cues", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, state, hold } = setup({});
    hold("A two.");
    watch("demo");
    await settle();
    const title = state("demo").chapters[0];
    expect(title).toMatchObject({ cues: [{ spoken: true, sentences: 1 }] });
    expect(lengthOf(state("demo"), 0)).toBe(20);
    expect(places(state("demo"), 0)).toEqual([[0, 20]]);
    expect(new TextDecoder().decode(title?.scene)).toBe("scene ");
    // Chapter 1 waits for the clock of its last cue.
    expect(state("demo").chapters[1]).toBeUndefined();
  });

  test("the sound of a cue comes after its drawing, at its place", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, state } = setup({});
    watch("demo");
    await settle();
    const done = state("demo");
    expect(places(done, 1)).toEqual([
      [0, 10],
      [10, 20],
      [30, 30],
    ]);
    expect(done.chapters[1]?.cues.map((c) => c.spoken)).toEqual([true, true, true]);
    // One audio for the chapter, mixed by the engine: each speech at its place.
    expect(done.chapters[1]?.sound?.length).toBe(60);
    expect(heard(done, 1)).toEqual([true, true, true]);
    expect(done.building).toBe(false);
  });

  test("the order: the window [c, c + 1], and in a chapter, the cue at the position to the end, then the earlier cues", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, asked, rendered, hold, release } = setup({});
    hold("Title.");
    watch("demo");
    await settle();
    // Chapter 3 has no drawing yet (and is the last chapter): the middle of "B one." by the estimate.
    const estimated = estimateNarration(engine, SCRIPT[3] ?? [], "en");
    const middle = estimated.cues[1];
    if (!middle) throw new Error("no estimate of B one.");
    seek("demo", { chapter: 3, seconds: (middle.startFrame + middle.endFrame) / 2 / estimated.sampleRate });
    release("Title.");
    await settle();
    // The request in progress ends and its result is kept. Then the cues of chapter 3 are spoken
    // from "B one.", then "Three.". Chapters 1 and 2 are outside [3]: no request.
    expect(asked).toEqual(["Title.", "B one.", "B two.", "Three."]);
    expect(rendered.map(([index]) => index)).toEqual([3]);
    expect(state("demo").chapters.map((c) => c != null)).toEqual([false, false, false, true]);
    expect(state("demo").building).toBe(false);
  });

  test("a seek is a place on the page's timeline: the build uses it as it is, after its own timeline moved", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, asked, hold, release } = setup({});
    hold("Title.");
    watch("demo");
    await settle();
    // The page has this timeline of estimates; the drawings of the chapters then change it.
    const page = state("demo").timeline.map((c) => c.start);
    hold("A one.");
    release("Title.");
    await settle();
    const worker = state("demo").timeline.map((c) => c.start);
    expect(worker[2]).not.toBe(page[2]);
    // Second 1 of chapter 2 on the page's timeline: the window is chapter 2 and the next chapter
    // (chapter 3 starts 300 s later). Chapter 1 is behind the position: the build does not make it.
    seek("demo", { chapter: 2, seconds: 1 });
    release("A one.");
    await settle();
    expect(asked).toEqual(["Title.", "One.", "A one.", "Two.", "Three.", "B one.", "B two."]);
    expect(state("demo").chapters.map((c) => c != null)).toEqual([true, false, true, true]);
    expect(state("demo").building).toBe(false);
  });

  test("a seek during the speeches of a chapter: the build goes on in the new window", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, asked, hold, release } = setup({});
    hold("A one.");
    watch("demo");
    await settle();
    // One request at a time: the held one stops the build.
    expect(asked).toEqual(["Title.", "One.", "A one."]);
    seek("demo", { chapter: 1, seconds: 3.5 });
    release("A one.");
    await settle();
    expect(asked).toEqual(START);
    expect(state("demo").chapters.map((c) => c != null)).toEqual([true, true, true, false]);
    expect(state("demo").building).toBe(false);
  });

  test("the timeline: the narrator gets no request for a chapter outside the window, and its length is its estimate", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, rendered, asked } = setup({});
    watch("demo");
    await settle();
    // Chapters 0 to 2 are drawn on their clocks; chapter 3 starts 308 s after the position, so it
    // has the estimate.
    expect(asked).toEqual(START);
    expect(rendered.map(([index]) => index)).toEqual([0, 1, 2]);
    expect(state("demo").timeline.map((c) => c.start)).toEqual([0, 2, 8, 308]);
    expect(state("demo").duration).toBe(308 + estimate(3) / 10);
    expect(state("demo").chapters.map((c) => c != null)).toEqual([true, true, true, false]);
    // A seek to chapter 3 drops chapters 0 and 1 (they end more than 30 s before), draws 3, and
    // keeps every length.
    seek("demo", { chapter: 3, seconds: 0 });
    await settle();
    expect(state("demo").chapters.map((c) => c != null)).toEqual([false, false, true, true]);
    expect(state("demo").timeline.map((c) => c.start)).toEqual([0, 2, 8, 308]);
    expect(state("demo").duration).toBe(318);
  });

  test("an edit of a picture: no request to the narrator, and only that chapter is replaced", async () => {
    await using run = await videoRun(nodeEngine());
    const { rendered, pictures, built, watch, state, asked } = setup({});
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    rendered.length = 0;
    asked.length = 0;
    pictures[1] = "edited";
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    const after = state("demo");
    expect(after.building).toBe(false);
    expect(rendered.map(([index]) => index)).toEqual([0, 1, 2]);
    expect(asked).toEqual([]);
    expect(after.chapters.map((c, i) => c === before[i])).toEqual([true, false, true, true]);
    // Its audio is the same: the player does not touch the sound.
    expect(after.chapters[1]?.sound).toBe(before[1]?.sound);
  });

  test("an edit of one cue: one speech, and the other cues keep their samples", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state, asked, script } = setup({});
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    asked.length = 0;
    (script[1] ?? [])[2] = cue("A three.", "paragraph");
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    const after = state("demo");
    expect(asked).toEqual(["A three."]);
    expect(after.chapters.map((c, i) => c === before[i])).toEqual([true, false, true, true]);
    // The audio of the chapter is mixed again: the speech of the new cue is at its place.
    expect(places(after, 1)).toEqual([
      [0, 10],
      [10, 20],
      [30, 10],
    ]);
    expect(heard(after, 1)).toEqual([true, true, true]);
    expect(after.chapters[1]?.sound?.subarray(0, 30)).toEqual(before[1]?.sound?.subarray(0, 30));
  });

  test("an edit that changes nothing publishes nothing and asks the narrator nothing", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state, asked } = setup({});
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    asked.length = 0;
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    const after = state("demo");
    expect(after.building).toBe(false);
    expect(asked).toEqual([]);
    expect(after.chapters.map((c, i) => c === before[i])).toEqual([true, true, true, true]);
  });

  test("an edit runs the loop from the player's position, and drops the cues that the script no longer has", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state, script, spoken, hold, release } = setup({});
    watch("demo");
    await settle();
    (script[1] ?? [])[2] = cue("A three.", "paragraph");
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    // "A two." is gone: an edit back speaks it again when chapter 1 is in the active window.
    (script[1] ?? [])[2] = cue("A two.", "paragraph");
    spoken.length = 0;
    hold("A two.");
    built.refresh({ chapter: 1, seconds: 0 });
    await settle();
    expect(spoken).toEqual([]);
    release("A two.");
    await settle();
    expect(spoken).toEqual(["A two."]);
    expect(state("demo").building).toBe(false);
  });

  test("an edit during a request: the next pass starts at the player's position", async () => {
    await using run = await videoRun(nodeEngine());
    const { rendered, built, watch, state, asked, hold, release } = setup({});
    hold("A one.");
    watch("demo");
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([0]);
    rendered.length = 0;
    // The player is in chapter 2: the window is chapter 2 and the next chapter, and chapter 0 is in
    // the kept part.
    built.refresh({ chapter: 2, seconds: 1 });
    release("A one.");
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([0, 2, 3]);
    expect(asked).toEqual(["Title.", "One.", "A one.", "Two.", "Three.", "B one.", "B two."]);
    expect(state("demo").building).toBe(false);
  });

  test("the projects load one time for each change of the files: a watch, then an edit", async () => {
    await using run = await videoRun(nodeEngine());
    const { loads, built, watch, seek } = setup({});
    watch("demo");
    await settle();
    expect(loads.count).toBe(1);
    // A watch of another video and a watch again: the kept projects.
    watch("other");
    watch("demo");
    seek("demo", { chapter: 1, seconds: 1 });
    await settle();
    expect(loads.count).toBe(1);
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    expect(loads.count).toBe(2);
    // After the edit, the next watch uses the load of the edit.
    watch("other");
    await settle();
    expect(loads.count).toBe(2);
  });

  test("a failing chapter ends the build with its diagnostics", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, state } = setup({ fail: 1 });
    watch("demo");
    await settle();
    const done = state("demo");
    expect(done.building).toBe(false);
    expect(done.chapters[2]).toBeUndefined();
    expect(done.errors).toEqual([broke(1)]);
  });

  test("an unknown project name is a build error, not a crash", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state } = setup({});
    watch("gone");
    await expect(Promise.all([built.idle(), settle()])).resolves.toEqual([undefined, undefined]);
    const done = state("gone");
    expect(done.building).toBe(false);
    expect(done.chapters).toEqual([]);
    expect(done.errors).toMatchObject([
      {
        code: "not-listed",
        message: "This video is not in the list (gone).",
      },
    ]);
  });

  test("before the player gives the rate of its sound (its first play), no chapter has sound; then the chapter at the position has it first; another rate is an error", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state, drained, history: states } = setup({ soundRate: null });
    watch("demo");
    await drained();
    const drawn = state("demo").chapters.map((c) => c != null);
    expect(drawn.filter(Boolean).length).toBeGreaterThan(1);
    expect(state("demo").chapters.map((c) => c?.sound)).toEqual(drawn.map(() => undefined));
    expect(state("demo").building).toBe(false);
    states.length = 0;
    built.rate(48_000);
    // The first state with sound has the chapter at the position, and the build works while it
    // mixes.
    await drained();
    const first = states.find((s) => s.chapters.some((c) => c?.sound != null));
    expect(first?.chapters.map((c) => c?.sound != null)).toEqual(drawn.map((d, i) => d && i === 0));
    expect(first?.building).toBe(true);
    expect(state("demo").building).toBe(false);
    const after = state("demo").chapters;
    expect(after.map((c) => c?.sound != null)).toEqual(drawn);
    expect(after.map((c) => c?.soundRate)).toEqual(drawn.map((d) => (d ? 48_000 : undefined)));
    // The same rate again: nothing changes. Another rate: an error.
    built.rate(48_000);
    expect(() => {
      built.rate(44_100);
    }).toThrow("The sound of the player went from 48000 to 44100 samples a second.");
  });

  test("a change of the speed: the sounds go, and the build mixes each chapter again at the speed, the chapter at the position first; at 1× the sound is the same bits (#1151)", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state, drained, history: states } = setup({ soundRate: 48_000 });
    watch("demo");
    await drained();
    expect(state("demo").speed).toBe(1);
    const plain = state("demo").chapters.map((c) => c?.sound);
    const drawn = plain.map((sound) => sound != null);
    expect(drawn.filter(Boolean).length).toBeGreaterThan(1);
    states.length = 0;
    built.speed(2);
    // At once: a state at the new speed, while the build works, with no sound after the chapter
    // at the position.
    expect(states[0]?.speed).toBe(2);
    expect(states[0]?.building).toBe(true);
    expect(states[0]?.chapters.slice(1).map((c) => c?.sound)).toEqual(drawn.slice(1).map(() => undefined));
    await drained();
    // The first state with sound has the chapter at the position, while the build works.
    const first = states.find((one) => one.chapters.some((c) => c?.sound != null));
    expect(first?.chapters.map((c) => c?.sound != null)).toEqual(drawn.map((d, i) => d && i === 0));
    expect(first?.building).toBe(true);
    expect(state("demo").building).toBe(false);
    // Each sound at 2× is half as long, with the same pitch (the engine's stretch).
    for (const [i, chapter] of state("demo").chapters.entries()) {
      const length = plain[i]?.length;
      if (length == null) continue;
      expect(chapter?.sound?.length).toBe(Math.ceil(length / 2));
    }
    built.speed(1);
    await drained();
    expect(state("demo").speed).toBe(1);
    expect(state("demo").chapters.map((c) => c?.sound)).toEqual(plain);
  });

  test("a change of the speed with the window ready: no state says that the build stopped while a drawn chapter has no sound (#1219)", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state, drained, history: states } = setup({ soundRate: 48_000 });
    watch("demo");
    await drained();
    expect(state("demo").building).toBe(false);
    states.length = 0;
    built.speed(2);
    await drained();
    expect(states.length).toBeGreaterThan(0);
    for (const one of states) {
      if (one.building) continue;
      expect(one.chapters.filter((c) => c != null).map((c) => c.sound != null)).not.toContain(false);
    }
  });

  test("a project with music: the chapters have no audio and the assets are not loaded until its stems load", async () => {
    await using run = await videoRun(nodeEngine());
    const stems = Promise.withResolvers<Either<string, Int16Array[]>>();
    const rate = MUSIC_LIBRARY.sampleRate;
    const progress: { report?: ((done: number) => void) | null | undefined } = {};
    const { built, watch, state, events, history } = setup({
      music: {
        seed: "my-video",
        stems: stems.promise,
        loaded: (report) => {
          progress.report = report;
        },
      },
      rate,
    });
    watch("demo");
    await Promise.all([built.idle(), settle()]);
    const total = MUSIC_LIBRARY.tracks["major-125"].instruments.length;
    const before = state("demo");
    expect(before.building).toBe(false);
    expect(before.stems).toEqual({ done: 0, total });
    // Each stem that loads: the state counts it.
    progress.report?.(1);
    expect(state("demo").stems).toEqual({ done: 1, total });
    expect(events.filter((e) => e.startsWith("music"))).toHaveLength(1);
    expect(before.chapters.filter(Boolean).length).toBeGreaterThan(1);
    expect(before.chapters.map((c) => c?.sound)).toEqual(before.chapters.map(() => undefined));
    // The stems come: the chapter at the position gets its audio first, with no wait for the
    // mixes of the other chapters.
    const loop = Int16Array.from({ length: 1000 }, (_, i) => ((i * 37) % 2000) - 1000);
    history.length = 0;
    stems.resolve({ _tag: "Right", right: MUSIC_LIBRARY.tracks["major-125"].instruments.map(() => loop) });
    await settle();
    await built.idle();
    await settle();
    const first = history.find((s) => s.chapters.some((c) => c?.sound != null));
    expect(first?.chapters.map((c) => c?.sound != null)).toEqual(before.chapters.map((c, i) => c != null && i === 0));
    // The build works while it mixes.
    expect(first?.building).toBe(true);
    // Then each drawn chapter gets its audio, the speech and the music mixed.
    const after = state("demo");
    expect(after.building).toBe(false);
    expect(after.stems).toBeNull();
    const count = after.chapters.length;
    expect(after.chapters.map((c) => c?.sound != null)).toEqual(before.chapters.map((c) => c != null));
    after.chapters.forEach((chapter, i) => {
      if (!chapter?.sound) return;
      // 2 seconds more than the chapter, for the crossfade, except in the last one.
      expect(chapter.sound.length).toBe(lengthOf(after, i) + (i === count - 1 ? 0 : 2 * rate));
      // Music in the pauses: the audio is not only the speech.
      expect(chapter.sound.some((x) => x !== 0 && x !== Math.fround(0.1))).toBe(true);
    });
  });

  test("the music is one download at the start of each build: a video built again loads all its stems again, and no chapter has audio before (#1099)", async () => {
    await using run = await videoRun(nodeEngine());
    const loop = Int16Array.from({ length: 1000 }, (_, i) => ((i * 37) % 2000) - 1000);
    const { built, watch, state, events, drained } = setup({
      music: {
        seed: "my-video",
        stems: Promise.resolve({ _tag: "Right", right: MUSIC_LIBRARY.tracks["major-125"].instruments.map(() => loop) }),
      },
      rate: MUSIC_LIBRARY.sampleRate,
    });
    watch("demo");
    await drained();
    expect(state("demo").stems).toBeNull();
    watch("other");
    await drained();
    // The viewer chooses the video again: its build starts again, and loads all the stems again.
    const states: BuildState[] = [];
    built.build.watch("demo", { changed: (changed) => states.push(changed) });
    await drained();
    const total = MUSIC_LIBRARY.tracks["major-125"].instruments.length;
    const loading = states.filter((changed) => changed.stems != null);
    expect(loading.length).toBeGreaterThan(0);
    expect(loading.map((changed) => changed.stems?.total)).toEqual(loading.map(() => total));
    expect(loading.every((changed) => changed.chapters.every((chapter) => chapter?.sound == null))).toBe(true);
    expect(states.at(-1)?.stems).toBeNull();
    expect(states.at(-1)?.chapters.some((chapter) => chapter?.sound != null)).toBe(true);
    expect(events.filter((e) => e.startsWith("music"))).toHaveLength(2);
  });

  test("stems that do not load are an error of the build", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state } = setup({
      music: { seed: "my-video", stems: Promise.resolve({ _tag: "Left", left: "HTTP 404" }) },
    });
    watch("demo");
    await Promise.all([built.idle(), settle()]);
    expect(state("demo").errors).toMatchObject([{ code: "music-load", message: "The music could not load: HTTP 404" }]);
  });

  test("a project with no music: its assets are loaded, and its audio is the speech alone, with no tail", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, state, events } = setup({});
    watch("demo");
    await Promise.all([built.idle(), settle()]);
    expect(state("demo").stems).toBeNull();
    expect(events.filter((e) => e.startsWith("music"))).toEqual([]);
    state("demo").chapters.forEach((chapter, i) => {
      if (!chapter) return;
      expect(chapter.sound?.length).toBe(lengthOf(state("demo"), i));
    });
  });

  test("an empty list is a build error for any chosen name", async () => {
    await using run = await videoRun(nodeEngine());
    const states = new Map<string, BuildState>();
    const empty = localVideos(
      Capabilities.create<EngineCapability | MusicCapability | NowCapability | VoiceCapability | WorkspaceCapability>({
        getEngine: nodeEngine().getEngine,
        music: { stems: () => Promise.reject(new Error("no music")) },
        now: () => 0,
        workspace: {
          projects: () => Promise.resolve({ _tag: "Right", right: listedOf([]) }),
        },
        voice: {
          speak: () => Promise.reject(new Error("no voice")),
          workers: () => 1,
        },
      }),
    );
    empty.rate(24_000);
    empty.build.watch("any", { changed: (state) => states.set("any", state) });
    await expect(Promise.all([empty.idle(), settle()])).resolves.toEqual([undefined, undefined]);
    const done = states.get("any");
    expect(done?.building).toBe(false);
    expect(done?.errors).toMatchObject([
      {
        code: "not-listed",
        message: "This video is not in the list (any).",
      },
    ]);
  });

  test("a halt stops the build after its request in progress", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, spoken, hold, release } = setup({});
    hold("A one.");
    watch("demo");
    await settle();
    built.halt();
    release("A one.");
    await settle();
    expect(spoken).toEqual(["Title.", "One.", "A one."]);
  });

  test("a halt during a request: the build draws no more chapters", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, rendered, hold, release } = setup({});
    hold("A one.");
    watch("demo");
    await settle();
    expect(rendered).toEqual([[0, 1]]);
    built.halt();
    release("A one.");
    await settle();
    expect(rendered).toEqual([[0, 1]]);
  });

  test("another video: the loop stops after the request in progress, and the old video is dropped", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, state, spoken, asked, hold, release } = setup({});
    hold("A one.");
    watch("demo");
    await settle();
    watch("other");
    await settle();
    release("A one.");
    await settle();
    expect(spoken).toEqual(["Title.", "One.", "Other.", "A one."]);
    expect(state("other").chapters[0]).toBeDefined();
    expect(state("other").building).toBe(false);
    // The demo again: a new build, with no speech kept.
    asked.length = 0;
    watch("demo");
    await settle();
    expect(asked).toEqual(START);
  });

  test("a halt drops the loaded projects so the next watch loads fresh ones", async () => {
    await using run = await videoRun(nodeEngine());
    const { built, watch, loads } = setup({});
    watch("demo");
    await settle();
    expect(loads.count).toBe(1);
    built.halt();
    watch("demo");
    await settle();
    expect(loads.count).toBe(2);
  });

  test("a watch of the video that is built keeps its build", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, state, spoken } = setup({});
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    spoken.length = 0;
    watch("demo");
    await settle();
    expect(spoken).toEqual([]);
    expect(state("demo").chapters.map((c, i) => c === before[i])).toEqual([true, true, true, true]);
  });

  test("a seek to a later chapter drops the chapters more than 30 s before it, keeps the others without redrawing, and draws the new one", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, rendered, asked } = setup({});
    watch("demo");
    await settle();
    expect(state("demo").chapters.map((c) => c != null)).toEqual([true, true, true, false]);
    const chapter2 = state("demo").chapters[2];
    rendered.length = 0;
    asked.length = 0;
    seek("demo", { chapter: 3, seconds: 0 });
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([3]);
    expect(asked).toEqual(["Three.", "B one.", "B two."]);
    expect(state("demo").chapters[0]).toBeUndefined();
    expect(state("demo").chapters[1]).toBeUndefined();
    expect(state("demo").chapters[2]).toBe(chapter2);
    expect(state("demo").chapters[3]).toBeDefined();
    expect(state("demo").building).toBe(false);
  });

  test("a place in the same window, one time for each second of play: no new work and no new state", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, asked, published } = setup({});
    watch("demo");
    await settle();
    expect(state("demo").building).toBe(false);
    const count = published.count;
    asked.length = 0;
    for (const seconds of [1, 2, 3, 4, 5]) {
      seek("demo", { chapter: 0, seconds: seconds / 10 });
      await settle();
    }
    expect(asked).toEqual([]);
    expect(published.count).toBe(count);
    expect(state("demo").building).toBe(false);
  });

  test("a seek back to a dropped chapter draws it at once from its kept speech, and asks the narrator for nothing (#1106)", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, rendered, asked } = setup({ workers: 4 });
    watch("demo");
    await settle();
    // The viewer watches chapter 0 while chapter 1 is made, then clicks the last chapter: chapters
    // 0 and 1 are outside the kept part (chapter 3 starts at 308 s).
    expect(heard(state("demo"), 1)).toEqual([true, true, true]);
    seek("demo", { chapter: 3, seconds: 0 });
    await settle();
    expect(state("demo").chapters.map((c) => c != null)).toEqual([false, false, true, true]);
    rendered.length = 0;
    asked.length = 0;
    // Back to chapter 1: its drawing is made again, with the speech of each cue in it.
    seek("demo", { chapter: 1, seconds: 0 });
    await settle();
    expect(asked).toEqual([]);
    expect(rendered.map(([index]) => index)).toEqual([1]);
    expect(heard(state("demo"), 1)).toEqual([true, true, true]);
    expect(state("demo").building).toBe(false);
  });
  test("a seek during a speech does not wait for it: the new chapter is drawn at once, and the speech is kept", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, spoken, rendered, hold, release } = setup({ workers: 4 });
    hold("A one.");
    watch("demo");
    await settle();
    // "Three." too: when the build asked for it, chapter 2 had the estimate, so chapter 3 started
    // less than 180 s after the position.
    expect(spoken).toEqual(["Title.", "One.", "A two.", "Two.", "Three."]);
    // "A one." is in progress. A click on chapter 3: it is drawn before that speech ends.
    seek("demo", { chapter: 3, seconds: 0 });
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([0, 2, 3]);
    expect(heard(state("demo"), 3)[0]).toBe(true);
    expect(state("demo").building).toBe(true);
    release("A one.");
    await settle();
    expect(state("demo").building).toBe(false);
    // Back to chapter 1: "A one." came when chapter 1 was out of the kept part (chapter 3 starts at
    // 308 s), and the build kept its speech. The chapter is drawn with it, and the narrator does
    // not speak it again.
    seek("demo", { chapter: 1, seconds: 0 });
    await settle();
    expect(spoken.filter((text) => text === "A one.")).toEqual(["A one."]);
    expect(heard(state("demo"), 1)).toEqual([true, true, true]);
  });
  test("a seek while the loop waits for a speech: the loop starts again in the new window (#805)", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, seek, state, hold, release } = setup({ workers: 4 });
    hold("A one.");
    watch("demo");
    await settle();
    // Chapter 2 and the next chapter: the loop speaks and draws them. Then it has no step left, and
    // it waits for "A one.".
    seek("demo", { chapter: 2, seconds: 0 });
    await settle();
    expect(state("demo").chapters.map((c) => c != null)).toEqual([true, false, true, true]);
    expect(state("demo").building).toBe(true);
    // Chapter 0, during that wait: chapter 1 is drawn when "A one." comes.
    seek("demo", { chapter: 0, seconds: 0 });
    await settle();
    release("A one.");
    await settle();
    expect(state("demo").chapters.map((c) => c != null)).toEqual([true, true, true, false]);
    expect(heard(state("demo"), 1)).toEqual([true, true, true]);
    expect(state("demo").building).toBe(false);
  });
});

/** A video of `chapters` chapters of `cues` cues ("C<i> cue <j> ..."), each cue on the clock
 * of the estimate of its text: the timeline of the estimate is the timeline of the clocks. */
function longVideo(chapters: number, cues: number): { script: ScriptCue[][]; clocks: Record<string, number> } {
  const script = Array.from({ length: chapters }, (_, i) =>
    Array.from({ length: cues }, (__, j) =>
      cue(
        `C${String(i)} cue ${String(j)} has the words that take a few seconds to say.`,
        j === 0 ? "heading" : "paragraph",
      ),
    ),
  );
  return { script, clocks: clocksOf(script) };
}

/** The clock of each cue of `script`, in samples at 10 a second: the length of its speech in the
 * estimate of its chapter. */
function clocksOf(script: ScriptCue[][]): Record<string, number> {
  const clocks: Record<string, number> = {};
  for (const chapter of script) {
    const estimated = estimateNarration(engine, chapter, "en");
    chapter.forEach((each, i) => {
      const narrated = estimated.cues[i];
      if (narrated)
        clocks[each.text] = Math.round(((narrated.endFrame - narrated.speechStartFrame) * 10) / estimated.sampleRate);
    });
  }
  return clocks;
}

/** The seconds after video second `at` that play at once in the player: the ready rule of the
 * seek bar (`readyParts`) on the state that the page gets. */
const readyAt = (state: BuildState, at: number): number =>
  readyEnd(readyParts(state.video, state.chapters, false), at) - at;

/** The chapter of a cue text of `longVideo`. */
const chapterOf = (text: string): number => Number(/^C(\d+) /.exec(text)?.[1] ?? NaN);

/** The place at video second `at` of `state`. */
const placeAt = (state: BuildState, at: number): Place => {
  const chapter = state.timeline.findLastIndex((c) => c.start <= at);
  return { chapter, seconds: at - (state.timeline[chapter]?.start ?? 0) };
};

/** A chapter from `start` to `end` with one cue of 1 s at its start. */
const span = (start: number, end: number): WindowSpan => ({ start, end, cues: [{ start, end: start + 1 }] });

describe("the measures of the voice (#1394)", () => {
  /** A title, then a heading of 1 s and eight paragraphs of 2 s and more ("P1." is 2.1 s, "P8." is
   * 2.8 s). */
  const clocks: Readonly<Record<string, number>> = {
    "Title.": 10,
    "H.": 10,
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`P${String(i)}.`, 20 + i])),
    "Other.": 20,
  };
  const video = {
    script: [
      [cue("Title.", "title")],
      [cue("H.", "heading"), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => cue(`P${String(i)}.`, "paragraph"))],
    ],
    clocks,
  };
  /** Each speech of a Phonon voice took 2 times its length, with its reference; "P8." has no
   * reference (a kept reference speech); aula-voice has no reference. */
  const work = (text: string, voice: Voice) => {
    const seconds = (clocks[text] ?? 10) / 10;
    if (voice === "aula/aula") return { seconds: seconds / 10 };
    if (text === "P8.") return { seconds: 2 * seconds };
    return { seconds: 2 * seconds, reference: { work: seconds / 20, seconds } };
  };

  test("only a speech with a reference and 2 s or more; the last 6; a change of the voice empties them; the ids go on in the next video; the workers of the voice", async () => {
    await using run = await videoRun(nodeEngine());
    const { watch, state, setting, built } = setup({ video, work, workers: 2 });
    setting.picked = "phonon/maeve";
    watch("demo");
    await settle();
    const { pace } = state("demo");
    expect(pace.workers).toBe(2);
    // P1 to P7 have a reference: the last 6 of them. The title and the heading are short, and
    // P8 has no reference.
    expect(pace.cues.map((one) => one.seconds).toSorted((a, b) => a - b)).toEqual([2.2, 2.3, 2.4, 2.5, 2.6, 2.7]);
    expect(pace.cues.every((one) => one.work === 2 * one.seconds)).toBe(true);
    expect(pace.cues.every((one) => one.reference.seconds === one.seconds)).toBe(true);
    const ids = pace.cues.map((one) => one.id);
    expect(ids).toEqual(ids.toSorted((a, b) => a - b));
    // aula-voice: the measures of the voice before go, and aula-voice gives none.
    setting.picked = "aula/aula";
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    expect(state("demo").pace.cues).toEqual([]);
    // The next video starts with no measures, and its ids go on after the ones before.
    setting.picked = "phonon/maeve";
    watch("other");
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    const other = state("other").pace.cues;
    expect(other).toHaveLength(1);
    expect(other[0]?.id).toBeGreaterThan(Math.max(...ids));
  });
});

describe("the window in seconds", () => {
  test("the window: the chapter at the position, the next chapter, and each chapter whose first cue starts before 180 s after it", async () => {
    await using run = await videoRun(nodeEngine());
    expect(KEEP_SECONDS).toBe(180);
    const spans = Array.from({ length: 10 }, (_, i) => span(i * 60, i * 60 + 60));
    expect(windowChapters(spans, 0, 0)).toEqual([0, 1, 2]);
    expect(windowChapters(spans, 1, 61)).toEqual([1, 2, 3, 4]);
    expect(windowChapters(spans, 9, 550)).toEqual([9]);
    // The next chapter is in the window, also when it starts more than 180 s after the position.
    expect(windowChapters([span(0, 600), span(600, 620), span(620, 640)], 0, 10)).toEqual([0, 1]);
  });
});

/** Builds a long video with 4 workers and a narrator that holds each speech, and lets the
 * speeches go one at a time, the oldest first. After each one: the seconds ready ahead of 0:00, and
 * the requests in work. */
async function heldFill(): Promise<{ ahead: number; now: number }[]> {
  const video = longVideo(40, 2);
  const { watch, state, asked, spoken, work, hold, release } = setup({ video, workers: 4 });
  for (const text of video.script.flat().map((c) => c.text)) hold(text);
  watch("demo");
  await settle();
  const steps: { ahead: number; now: number }[] = [];
  for (let i = 0; i < 200; i++) {
    steps.push({ ahead: readyAt(state("demo"), 0), now: work.now });
    const next = asked.find((text) => !spoken.includes(text));
    if (next == null) break;
    release(next);
    await settle();
  }
  expect(state("demo").building).toBe(false);
  return steps;
}

describe("the video on demand", () => {
  test("a player that does not play yet: with 4 workers, 4 requests are in work while less than 20 s are ready", async () => {
    await using run = await videoRun(nodeEngine());
    const steps = await heldFill();
    const filling = steps.filter((step) => step.ahead < 20);
    expect(filling.length).toBeGreaterThan(4);
    expect(filling.map((step) => step.now)).toEqual(filling.map(() => 4));
  });

  test("start: the build stops with 180 s ready ahead, and asks for no chapter that starts after 180 s", async () => {
    await using run = await videoRun(nodeEngine());
    const video = longVideo(40, 2);
    const { watch, state, asked, drained } = setup({ video, workers: 4 });
    watch("demo");
    await drained();
    const done = state("demo");
    expect(done.building).toBe(false);
    const longest = Math.max(...done.timeline.map((c, i) => (done.timeline[i + 1]?.start ?? done.duration) - c.start));
    const ahead = readyAt(done, 0);
    expect(ahead).toBeGreaterThanOrEqual(KEEP_SECONDS);
    expect(ahead).toBeLessThanOrEqual(KEEP_SECONDS + longest);
    for (const text of asked) expect(done.timeline[chapterOf(text)]?.start).toBeLessThan(KEEP_SECONDS);
  });

  test("each stopped state has 2 s ready after its place, also the state of a seek that drops chapters: the player never waits for a stopped build (#1091)", async () => {
    await using run = await videoRun(nodeEngine());
    const video = longVideo(40, 2);
    const { built, seek, drained } = setup({ video, workers: 4 });
    const states: BuildState[] = [];
    built.build.watch("demo", { changed: (state) => states.push(state) });
    await drained();
    const first = states.at(-1);
    if (!first) throw new Error("no state");
    // A seek far ahead: the build drops the chapters before it.
    seek("demo", placeAt(first, first.duration / 2));
    await drained();
    seek("demo", placeAt(first, 10));
    await drained();
    const stopped = states.filter((state) => !state.building && state.timeline.length > 0);
    expect(stopped.length).toBeGreaterThan(2);
    for (const state of stopped) {
      const from = (state.timeline[state.place.chapter]?.start ?? 0) + state.place.seconds;
      expect(readyAt(state, from)).toBeGreaterThanOrEqual(Math.min(2, state.duration - from));
    }
  });

  test("the build never stops with less than 2 s ready after its place: the player would wait there with no end (#1091, #1092)", async () => {
    await using run = await videoRun(nodeEngine());
    const video = longVideo(40, 2);
    const { watch, seek, state, drained } = setup({ video, workers: 4 });
    watch("demo");
    await drained();
    const duration = state("demo").duration;
    for (const at of [0, 37.5, duration / 3, duration / 2, duration - 30, duration - 1]) {
      const place = placeAt(state("demo"), at);
      seek("demo", place);
      await drained();
      const done = state("demo");
      expect(done.building).toBe(false);
      const start = done.timeline[place.chapter]?.start ?? 0;
      const from = start + place.seconds;
      expect(readyAt(done, from)).toBeGreaterThanOrEqual(Math.min(2, done.duration - from));
    }
  });

  test("an edit of a cue of a full window: the chapter is not ready until its new speech is in it, and the build makes it", async () => {
    await using run = await videoRun(nodeEngine());
    const video = longVideo(40, 2);
    const { built, watch, state, asked, script, hold, release, drained } = setup({ video, workers: 4 });
    watch("demo");
    await drained();
    expect(readyAt(state("demo"), 0)).toBeGreaterThanOrEqual(KEEP_SECONDS);
    asked.length = 0;
    const edited = "C1 cue 1 has other words that take a few seconds to say.";
    hold(edited);
    (script[1] ?? [])[1] = cue(edited, "paragraph");
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    // The old drawing plays the old speech: the player and the build see that it is not ready.
    expect(state("demo").chapters[1]?.sound).toBeUndefined();
    expect(readyAt(state("demo"), 0)).toBeLessThan(20);
    expect(asked).toEqual([edited]);
    release(edited);
    await drained();
    expect(heard(state("demo"), 1)).toEqual([true, true]);
    expect(readyAt(state("demo"), 0)).toBeGreaterThanOrEqual(KEEP_SECONDS);
  });

  test("order: the first request is the cue at the position, then each nearest cue with no speech", async () => {
    await using run = await videoRun(nodeEngine());
    const video = longVideo(40, 2);
    const { watch, seek, asked } = setup({ video, workers: 4 });
    watch("demo");
    // The middle of cue 1 of chapter 10 by the estimate, before the first load ends.
    const estimated = estimateNarration(engine, video.script[10] ?? [], "en");
    const second = estimated.cues[1];
    if (!second) throw new Error("no estimate");
    seek("demo", { chapter: 10, seconds: (second.startFrame + second.endFrame) / 2 / estimated.sampleRate });
    await settle();
    const text = (chapter: number, index: number): string => video.script[chapter]?.[index]?.text ?? "";
    expect(asked.slice(0, 6)).toEqual([text(10, 1), text(10, 0), text(11, 0), text(11, 1), text(12, 0), text(12, 1)]);
  });

  test("play and pause: 10 s of play makes about 10 s more, and a position that does not move asks for nothing", async () => {
    await using run = await videoRun(nodeEngine());
    const video = longVideo(40, 2);
    const { watch, seek, state, asked, drained } = setup({ video, workers: 4 });
    watch("demo");
    await drained();
    const before = new Set(asked.map(chapterOf));
    for (let at = 1; at <= 10; at++) {
      seek("demo", placeAt(state("demo"), at));
      await drained();
    }
    const done = state("demo");
    expect(done.building).toBe(false);
    const added = [...new Set(asked.map(chapterOf))].filter((chapter) => !before.has(chapter));
    const seconds = added.reduce(
      (sum, chapter) =>
        sum + ((done.timeline[chapter + 1]?.start ?? done.duration) - (done.timeline[chapter]?.start ?? 0)),
      0,
    );
    expect(seconds).toBeGreaterThan(5);
    expect(seconds).toBeLessThan(15);
    const place = placeAt(done, 10);
    expect(readyAt(done, 10)).toBeGreaterThanOrEqual(KEEP_SECONDS);
    // Paused: the position does not move.
    const count = asked.length;
    for (let i = 0; i < 5; i++) {
      seek("demo", place);
      await drained();
    }
    expect(asked.length).toBe(count);
  });

  test("seek: the next request is the cue at the new position, and the request in progress is not stopped", async () => {
    await using run = await videoRun(nodeEngine());
    const video = longVideo(80, 2);
    const { watch, seek, asked, spoken, hold, release } = setup({ video, workers: 4 });
    const held = video.script[3]?.[0]?.text ?? "";
    hold(held);
    watch("demo");
    await settle();
    const count = asked.length;
    seek("demo", { chapter: 60, seconds: 0 });
    await settle();
    expect(asked[count]).toBe(video.script[60]?.[0]?.text);
    for (const text of asked.slice(count)) expect(chapterOf(text)).toBeGreaterThanOrEqual(60);
    release(held);
    await settle();
    expect(spoken).toContain(held);
  });

  test("memory: 5 minutes later, the chapters more than 30 s before have no drawing; a seek back draws them again from their kept speech", async () => {
    await using run = await videoRun(nodeEngine());
    const video = longVideo(80, 2);
    const { watch, seek, state, asked, drained } = setup({ video, workers: 4 });
    watch("demo");
    await settle();
    for (let at = 1; at <= 300; at++) {
      seek("demo", placeAt(state("demo"), at));
      await drained();
    }
    const done = state("demo");
    const behind = done.timeline.flatMap((_, i) => ((done.timeline[i + 1]?.start ?? done.duration) < 270 ? [i] : []));
    expect(behind.length).toBeGreaterThan(30);
    expect(behind.filter((i) => done.chapters[i] != null)).toEqual([]);
    // A seek back to chapter 0: it is drawn at once with its kept speech, and the narrator gets
    // no request for it.
    const first = (video.script[0] ?? []).map((c) => c.text);
    const count = asked.length;
    seek("demo", { chapter: 0, seconds: 0 });
    await settle();
    expect(asked.slice(count).filter((text) => first.includes(text))).toEqual([]);
    expect(state("demo").chapters[0]).toBeDefined();
    expect(heard(state("demo"), 0)).toEqual([true, true]);
  });

  test("long chapter: each cue of a chapter of 9 minutes from the cue at the position, then the next chapter, which the window always holds (#1097)", async () => {
    await using run = await videoRun(nodeEngine());
    const long = longVideo(4, 120).script;
    const script = [[cue("Title.", "title")], long[1] ?? [], (long[2] ?? []).slice(0, 2), (long[3] ?? []).slice(0, 2)];
    const video = { script, clocks: clocksOf(script) };
    const { watch, seek, asked, events, drained } = setup({ video, workers: 4 });
    watch("demo");
    const estimated = estimateNarration(engine, video.script[1] ?? [], "en");
    const at = estimated.cues[18];
    if (!at) throw new Error("no estimate");
    // In cue 18 of chapter 1: chapter 2 starts more than 180 s after, and it is the next chapter.
    seek("demo", { chapter: 1, seconds: (at.startFrame + at.endFrame) / 2 / estimated.sampleRate });
    await drained();
    const texts = (index: number): string[] => (video.script[index] ?? []).map((c) => c.text);
    expect(asked).toEqual([...texts(1).slice(18), ...texts(1).slice(0, 18), ...texts(2)]);
    expect(events).toContain("render 1");
    expect(events).toContain("render 2");
  });

  test("more than 180 s ready and the next chapter not ready: the build makes the next chapter with all its workers, then stops (#1097)", async () => {
    await using run = await videoRun(nodeEngine());
    const long = longVideo(4, 120).script;
    const script = [[cue("Title.", "title")], long[1] ?? [], (long[2] ?? []).slice(0, 6), (long[3] ?? []).slice(0, 2)];
    const video = { script, clocks: clocksOf(script) };
    const { watch, seek, state, asked, spoken, work, hold, release, drained } = setup({ video, workers: 4 });
    const next = (video.script[2] ?? []).map((c) => c.text);
    for (const text of next) hold(text);
    watch("demo");
    // Early in chapter 1: its 9 minutes are more than 180 s after the position.
    seek("demo", { chapter: 1, seconds: 1 });
    for (let i = 0; i < 200 && !next.every((text) => asked.includes(text) || spoken.includes(text)); i++) {
      // Each request of chapter 1 ends; the requests of chapter 2 wait.
      const free = asked.find((text) => !next.includes(text) && !spoken.includes(text));
      if (free != null) release(free);
      await settle();
    }
    const done = state("demo");
    const from = (done.timeline[1]?.start ?? 0) + 1;
    expect(readyAt(done, from)).toBeGreaterThan(KEEP_SECONDS);
    // Chapter 2 is not ready: 4 of its cues are in work at one time.
    expect(work.now).toBe(4);
    for (const text of next) release(text);
    await drained();
    // Chapter 2 is ready, and more than 180 s are: the build stops, and asks nothing of chapter 3.
    expect(state("demo").building).toBe(false);
    expect(asked.filter((text) => text.startsWith("C3 "))).toEqual([]);
  });
});

/** A long video on a fake clock, with 4 workers and a narrator that takes `cost` seconds of work
 * for each second of speech. The fake player plays at `speed`: it moves one second of the clock at
 * a time when the second after its position is ready, gives the build its place, and tells the
 * build when it starts and stops to play. It starts when 2 s are ready, as the real player. */
function clocked(cost: number, speed: number) {
  const video = longVideo(120, 2);
  const harness = setup({ video, workers: 4 });
  const { watch, built, state, asked, spoken, work, time, started, hold, release } = harness;
  for (const text of video.script.flat().map((c) => c.text)) hold(text);
  built.speed(speed);
  watch("demo");
  const player = { at: 0, plays: false, paused: false, stalls: 0 };
  const plays = (value: boolean): void => {
    player.plays = value;
    built.build.playing(value);
  };
  return {
    ...harness,
    player,
    plays,
    /** One second of the clock: the speeches that are done come, then the player moves. The
     * requests in work after it, and whether the player played. */
    tick: async (): Promise<{ now: number; plays: boolean; at: number }> => {
      time.ms += 1000;
      for (const text of asked) {
        const took = ((video.clocks[text] ?? 0) / 10) * cost * 1000;
        if (!spoken.includes(text) && (started.get(text) ?? 0) + took <= time.ms) release(text);
      }
      await settle();
      if (player.plays) {
        if (readyAt(state("demo"), player.at) >= speed) {
          player.at += speed;
          built.build.seek("demo", placeAt(state("demo"), player.at));
        } else {
          player.stalls++;
          plays(false);
        }
      } else if (!player.paused && readyAt(state("demo"), player.at) >= 2) plays(true);
      await settle();
      return { now: work.now, plays: player.plays, at: player.at };
    },
  };
}

describe("the requests in work while the player plays (#1172)", () => {
  test("at the start all the workers; while the player plays with the next chapters far, fewer; no chapter is late", async () => {
    await using run = await videoRun(nodeEngine());
    // One worker makes 1 s of speech in 0.6 s: the build needs about 1 worker to keep up, and the
    // window of 180 s is not full for minutes.
    const { tick, player, work } = clocked(0.6, 1);
    await settle();
    expect(work.now).toBe(4);
    const steps = [];
    for (let i = 0; i < 240; i++) steps.push(await tick());
    expect(steps.findIndex((step) => step.plays)).toBeLessThan(5);
    expect(player.stalls).toBe(0);
    // After the first chapters, while it plays: 1 request at a time, of the 4 workers. The window
    // of 180 s is not full, so never none.
    const playing = steps.filter((step) => step.at >= 30);
    expect(playing.length).toBeGreaterThan(150);
    expect(new Set(playing.map((step) => step.now))).toEqual(new Set([1]));
  });

  test.each([1, 2])("at speed %i, no chapter is late: the player never waits for the build", async (speed) => {
    await using run = await videoRun(nodeEngine());
    const { tick, player } = clocked(0.6, speed);
    for (let i = 0; i < 200; i++) await tick();
    expect(player.at).toBeGreaterThan(190 * speed);
    expect(player.stalls).toBe(0);
  });

  test("a pause: all the workers at the next step", async () => {
    await using run = await videoRun(nodeEngine());
    const { tick, player, plays, work } = clocked(0.6, 1);
    for (let i = 0; i < 60; i++) await tick();
    expect(work.now).toBeLessThan(4);
    player.paused = true;
    plays(false);
    await settle();
    expect(work.now).toBe(4);
  });

  test("a seek to a chapter that is not ready: all the workers at the next step", async () => {
    await using run = await videoRun(nodeEngine());
    const { tick, player, work, seek, state } = clocked(0.6, 1);
    for (let i = 0; i < 60; i++) await tick();
    expect(work.now).toBeLessThan(4);
    // The build still thinks that the player plays: the seek alone needs all the workers.
    player.at += 400;
    seek("demo", placeAt(state("demo"), player.at));
    await settle();
    expect(work.now).toBe(4);
  });
});

test("a narration wait of a drawing moves the cue after it, makes the chapter longer, and is a warning", async () => {
  await using run = await videoRun(nodeEngine());
  const { watch, state } = setup({ wait: 30 });
  watch("demo");
  await settle();
  expect(lengthOf(state("demo"), 0)).toBe(50);
  expect(places(state("demo"), 0)).toEqual([[30, 20]]);
  expect(state("demo").timeline[1]?.start).toBe(5);
  expect(state("demo").chapters[0]?.background).toBe("#000000");
  expect(state("demo").video.chapters[0]?.clips).toEqual([
    {
      path: "01-demo/clips/a.mp4",
      image: "01-demo/clips/a.png",
      kind: "sound",
      start: { sample: 0, seconds: 0 },
      end: { sample: 20, seconds: 2 },
    },
  ]);
  expect(state("demo").warnings.map((d) => d.message)).toEqual(["the narration waits"]);
});
