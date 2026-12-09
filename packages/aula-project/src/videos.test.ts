import { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";
import { music } from "@beff/aula-core/run";
import { MUSIC_LIBRARY, type ScriptCue } from "@beff/aula-narration";
import { type Diagnostic, estimateNarration, type PlayedEmbed } from "@beff/aula-core/text";
import { describe, expect, test } from "vitest";

import type { Voice } from "@beff/aula-core";
import type { BuildState, MusicCapability, Place, VoiceCapability } from "./video-types.ts";
import { localVideos, type WorkspaceCapability } from "./videos.ts";
import type { LocalProject } from "./workspace.ts";

const cue = (text: string, kind: ScriptCue["kind"]): ScriptCue => ({
  text,
  words: text.split(" "),
  plain: text.split(" "),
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
/** The narrator's clock of each cue, in samples at 10 a second: the chapters are 2, 6, 40 and
 * 10 s, and the title of the other project is 2 s. A cue with no entry is 1 s. */
const CLOCK: Readonly<Record<string, number>> = {
  "Title.": 20,
  "One.": 10,
  "A one.": 20,
  "A two.": 30,
  "Two.": 400,
  "Three.": 20,
  "B one.": 40,
  "B two.": 40,
  "Other.": 20,
};

/** The diagnostic of a chapter that breaks. */
const broke = (index: number): Diagnostic => ({
  severity: "error",
  message: `chapter ${String(index)} broke`,
  location: { file: "demo.ts", line: 3, col: 5 },
  stack: [],
  related: [],
});

/** The clock of `words` at `rate` samples a second: its samples, and word i at i tenths of a
 * second. */
const clockOf = (words: readonly string[], rate = 10) => ({
  samples: ((CLOCK[words.join(" ")] ?? 10) * rate) / 10,
  sampleRate: rate,
  words: words.map((text, i) => ({ text, start: i / 10, end: (i + 1) / 10 })),
});

/** A build over two fake projects ("demo", and "other" in the section "Extras") and a fake
 * narrator. `rendered` records each draw: the chapter and its cue count. `asked` records each
 * request to the narrator when it comes, and `spoken` each speech when it ends: the speech of a
 * held text waits until the test releases it. */
function setup(
  options: {
    fail?: number;
    wait?: number;
    /** The seed of the music of "demo", and the stems that the music capability gives. */
    music?: {
      seed: string;
      stems: Promise<Either<string, Int16Array[]>>;
      loaded?: (report: (done: number) => void) => void;
    };
    /** The rate of the narrator: 10 samples a second, or the rate of the music library. */
    rate?: number;
  } = {},
) {
  const rendered: [number, number][] = [];
  /** The order of the reads of the files, the drawings and the requests to the narrator. */
  const events: string[] = [];
  const asked: string[] = [];
  const spoken: string[] = [];
  /** Each chapter's picture: a test edits it. */
  const pictures: string[] = [];
  const script: ScriptCue[][] = SCRIPT.map((c) => [...c]);
  const project = (name: string, cues: () => ScriptCue[][], section?: string): LocalProject => ({
    id: name,
    sections: section === undefined ? [] : [{ id: section.toLowerCase(), title: section }],
    title: name,
    draft: false,
    music: name === "demo" && options.music ? { seed: options.music.seed } : false,
    recommendedNarrator: "aula-voice",
    chapters: cues().length,
    titles: cues().map((c) => (c[0]?.text ?? "").slice(0, -1)),
    names: cues().map((_, i) => (i === 0 ? "title" : `0${String(i)}-chapter`)),
    script: () => {
      if (name === "demo") events.push("script");
      return { _tag: "Right", right: { script: cues().map((c) => [...c]) } };
    },
    readScript: () => {
      if (name === "demo") events.push("read script");
      return Promise.resolve({ _tag: "Right", right: { script: cues().map((c) => [...c]) } });
    },
    readChapter: (index) => {
      if (name === "demo") events.push(`read chapter ${String(index)}`);
      return Promise.resolve();
    },
    render: (index, narration) => {
      if (name === "demo") events.push(`render ${String(index)}`);
      if (index === options.fail) return { _tag: "Left", left: [broke(index)] };
      if (name === "demo") rendered.push([index, narration.cues.length]);
      // A stand-in for the bytes of a scene: they change when the picture changes.
      const scene = new TextEncoder().encode(`scene ${pictures[index] ?? ""}`);
      // With `wait`, the narration of the title waits `wait` samples at its start for a move.
      if (options.wait === undefined || index !== 0)
        return { _tag: "Right", right: { scene, waits: [], embeds: [], background: "#000000", warnings: [] } };
      const warning: Diagnostic = { ...broke(index), severity: "warning", message: "the narration waits" };
      const embeds: PlayedEmbed[] = [
        { path: "01-demo/clips/a.mp4", image: "01-demo/clips/a.png", kind: "sound", start: 0, frames: 120 },
      ];
      const waits = [{ sample: 0, samples: options.wait }];
      return { _tag: "Right", right: { scene, waits, embeds, background: "#000000", warnings: [warning] } };
    },
  });
  const projects = [project("demo", () => script), project("other", () => [[cue("Other.", "title")]], "Extras")];
  const held = new Map<string, Promise<void>>();
  const releases = new Map<string, () => void>();
  /** The count of the loads of the workspace's projects. */
  const loads = { count: 0 };
  /** The calls of the narrator, with their voice. */
  const voices: string[] = [];
  /** The player's setting: the voice that it forces, or null to use the recommended voice. */
  const setting: { forced: Voice | null } = { forced: null };
  const capabilities = Capabilities.create<MusicCapability | VoiceCapability | WorkspaceCapability>({
    music: {
      stems: (files, loaded) => {
        events.push(`music ${files.map((f) => f.path).join(" ")}`);
        options.music?.loaded?.(loaded);
        return options.music?.stems ?? Promise.reject(new Error("this project has no music"));
      },
    },
    workspace: {
      projects: () => {
        loads.count++;
        return Promise.resolve({ _tag: "Right", right: projects });
      },
    },
    voice: {
      effective: (recommended) => {
        voices.push(`effective ${recommended}`);
        return setting.forced ?? recommended;
      },
      speak: async ({ words }, voice) => {
        voices.push(`speak ${voice}`);
        const text = words.join(" ");
        events.push(`speak ${text}`);
        asked.push(text);
        await held.get(text);
        spoken.push(text);
        const clock = clockOf(words, options.rate);
        return { samples: new Float32Array(clock.samples).fill(0.1), sampleRate: clock.sampleRate, words: clock.words };
      },
    },
  });
  const built = localVideos(capabilities);
  /** The last state of each watched video. */
  const states = new Map<string, BuildState>();
  /** The count of the states that the build gave. */
  const published = { count: 0 };
  return {
    loads,
    published,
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
        },
      });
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

/** The places of the cues of chapter `index` of `state`: [at, length]. */
const places = (state: BuildState, index: number): [number, number][] =>
  state.chapters[index]?.cues.map((c) => [c.at, c.length]) ?? [];

/** A sample of 0.1 in the engine's mix: at the gain of the mix. */
const mixed = (): number => {
  using mixer = music.ChapterMix.silent(1);
  return mixer.mix([{ at: 0, samples: new Float32Array([0.1]) }])[0] ?? 0;
};

/** For each cue of chapter `index` of `state`: true when its place in the audio of the chapter
 * has its speech (the fake narrator speaks 0.1 in each sample, in the mix at its gain), false when
 * it is silence. */
const heard = (state: BuildState, index: number): boolean[] => {
  const chapter = state.chapters[index];
  if (!chapter?.sound) return [];
  const { sound } = chapter;
  const speech = mixed();
  return chapter.cues.map((one) => {
    const part = sound.subarray(one.at, one.at + one.length);
    if (part.every((x) => x === speech)) return true;
    if (part.every((x) => x === 0)) return false;
    throw new Error(`cue at ${String(one.at)} is not its speech nor silence`);
  });
};

/** The engine's estimate of chapter `i`, in samples at 10 a second. */
const estimate = (i: number): number => {
  const e = estimateNarration(SCRIPT[i] ?? []);
  return Math.round((e.endFrame * 10) / e.sampleRate);
};

/** The texts of the first two chapters (the initial active window `[0, 1]`). */
const WINDOW_01 = [...(SCRIPT[0] ?? []), ...(SCRIPT[1] ?? [])].map((c) => c.text);

describe("the app's build", () => {
  test("each cue goes to the narrator with the voice that the page picks for the project's recommendedNarrator", async () => {
    const { watch, voices } = setup();
    watch("demo");
    await settle();
    expect(voices[0]).toBe("effective aula-voice");
    expect(voices.filter((call) => call.startsWith("speak ")).length).toBeGreaterThan(0);
    expect(new Set(voices.slice(1))).toEqual(new Set(["speak aula-voice"]));
  });

  test("after a change of the voice, each cue of the window is spoken again with the new voice", async () => {
    const { watch, voices, built, setting } = setup();
    watch("demo");
    await settle();
    voices.length = 0;
    setting.forced = "phonon/maeve";
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    // The key of a cue has its voice: no speech of aula-voice stands for the new voice.
    expect(voices.filter((call) => call === "speak phonon/maeve")).toHaveLength(WINDOW_01.length);
    expect(voices.filter((call) => call.endsWith(" aula-voice") && !call.startsWith("effective"))).toEqual([]);
  });

  test.each(["aula-voice", "phonon/maeve"] as const)(
    "with %s, the state counts the cues of each chapter that is not drawn that have their speech",
    async (voice) => {
      const { watch, setting, state, hold, release } = setup();
      setting.forced = voice;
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
    const { watch, built, setting, state, hold, release } = setup();
    watch("demo");
    await settle();
    const before = state("demo").chapters[0];
    expect(before?.sound).toBeDefined();
    hold("Title.");
    setting.forced = "phonon/maeve";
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
    setting.forced = null;
    built.refresh({ chapter: 0, seconds: 0 });
    await settle();
    release("Title.");
    await settle();
    const after = state("demo").chapters[0];
    expect(after?.stale).toBe(false);
    expect(after?.sound).toBeDefined();
    expect(after?.cues.every((c) => c.spoken)).toBe(true);
  });

  test("lists the projects, each with its section", async () => {
    const { built } = setup();
    expect(await built.build.list()).toEqual({
      _tag: "Right",
      right: [
        { id: "demo", title: "demo", sections: [] },
        { id: "other", title: "other", sections: [{ id: "extras", title: "Extras" }] },
      ],
    });
  });

  test("the script is read once, the first request is the first speech, and each chapter reads its files just before its drawing", async () => {
    const { watch, events, hold } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    expect(events).toEqual([
      "read script",
      "speak Title.",
      "read chapter 0",
      "render 0",
      "speak One.",
      "speak A one.",
      "speak A two.",
    ]);
  });

  test("a chapter reads its files once, just before its drawing", async () => {
    const { watch, events } = setup();
    watch("demo");
    await settle();
    const reads = events.filter((e) => e.startsWith("read chapter") || e.startsWith("render"));
    expect(reads).toEqual(["read chapter 0", "render 0", "read chapter 1", "render 1"]);
    expect(events.filter((e) => e === "script" || e === "read script")).toEqual(["read script"]);
  });

  test("a chapter is published with its drawing when each of its cues has its speech, with the places of its cues", async () => {
    const { watch, state, hold } = setup();
    hold("A two.");
    watch("demo");
    await settle();
    const title = state("demo").chapters[0];
    expect(title).toMatchObject({ rate: 10, length: 20, cues: [{ at: 0, length: 20, spoken: true, sentences: 1 }] });
    expect(new TextDecoder().decode(title?.scene)).toBe("scene ");
    // Chapter 1 waits for the clock of its last cue.
    expect(state("demo").chapters[1]).toBeUndefined();
  });

  test("the sound of a cue comes after its drawing, at its place", async () => {
    const { watch, state } = setup();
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
    const { watch, seek, state, asked, rendered, hold, release } = setup();
    hold("Title.");
    watch("demo");
    await settle();
    // Chapter 3 has no drawing yet (and is the last chapter): the middle of "B one." by the estimate.
    const estimated = estimateNarration(SCRIPT[3] ?? []);
    const middle = estimated.cues[1];
    if (!middle) throw new Error("no estimate of B one.");
    seek("demo", { chapter: 3, seconds: (middle.startFrame + middle.endFrame) / 2 / estimated.sampleRate });
    release("Title.");
    await settle();
    // The request in progress ends and its result is kept. Then the cues of chapter 3 are spoken
    // from "B one.", then "Three.". Chapters 1 and 2 are outside [3]: no request.
    expect(asked).toEqual(["Title.", "B one.", "B two.", "Three."]);
    expect(rendered.map(([index]) => index)).toEqual([3]);
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([false, false, false, true]);
    expect(state("demo").building).toBe(false);
  });

  test("a seek is a place on the page's timeline: the build uses it as it is, after its own timeline moved", async () => {
    const { watch, seek, state, asked, hold, release } = setup();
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
    // Second 1 of chapter 2 on the page's timeline: moves window to [2, 3] and drops [0, 1].
    seek("demo", { chapter: 2, seconds: 1 });
    release("A one.");
    await settle();
    expect(asked).toEqual([...WINDOW_01, "Two.", "Three.", "B one.", "B two."]);
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([false, false, true, true]);
    expect(state("demo").building).toBe(false);
  });

  test("a seek during the speeches of a chapter: the build goes on in the new window", async () => {
    const { watch, seek, state, asked, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    expect(asked).toEqual(WINDOW_01);
    // Window moves to [1, 2]: chapter 1 waits for "A one.", then chapter 2.
    seek("demo", { chapter: 1, seconds: 3.5 });
    release("A one.");
    await settle();
    expect(asked).toEqual([...WINDOW_01, "Two."]);
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([false, true, true, false]);
    expect(state("demo").building).toBe(false);
  });

  test("the timeline: the narrator gets no request for a chapter outside the window, and its length is its estimate", async () => {
    const { watch, seek, state, rendered, asked } = setup();
    watch("demo");
    await settle();
    // Chapters 0 and 1 are drawn on their clocks (2 s and 6 s); chapters 2 and 3 have the estimate.
    expect(asked).toEqual(WINDOW_01);
    expect(rendered.map(([index]) => index)).toEqual([0, 1]);
    expect(state("demo").timeline.map((c) => c.start)).toEqual([0, 2, 8, (80 + estimate(2)) / 10]);
    expect(state("demo").duration).toBe((80 + estimate(2) + estimate(3)) / 10);
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([true, true, false, false]);
    // Seeking to chapter 2 drops chapters 0 and 1, draws 2 and 3, and keeps every length.
    seek("demo", { chapter: 2, seconds: 0 });
    await settle();
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([false, false, true, true]);
    expect(state("demo").timeline.map((c) => c.start)).toEqual([0, 2, 8, 48]);
    expect(state("demo").duration).toBe(58);
  });

  test("an edit of a picture: no request to the narrator, and only that chapter is replaced", async () => {
    const { rendered, pictures, built, watch, state, asked } = setup();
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
    expect(rendered.map(([index]) => index)).toEqual([0, 1]);
    expect(asked).toEqual([]);
    expect(after.chapters.map((c, i) => c === before[i])).toEqual([true, false, true, true]);
    // Its audio is the same: the player does not touch the sound.
    expect(after.chapters[1]?.sound).toBe(before[1]?.sound);
  });

  test("an edit of one cue: one speech, and the other cues keep their samples", async () => {
    const { built, watch, state, asked, script } = setup();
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
    expect(after.chapters[1]?.cues.map((c) => [c.at, c.length])).toEqual([
      [0, 10],
      [10, 20],
      [30, 10],
    ]);
    expect(heard(after, 1)).toEqual([true, true, true]);
    expect(after.chapters[1]?.sound?.subarray(0, 30)).toEqual(before[1]?.sound?.subarray(0, 30));
  });

  test("an edit that changes nothing publishes nothing and asks the narrator nothing", async () => {
    const { built, watch, state, asked } = setup();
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
    const { built, watch, state, script, spoken, hold, release } = setup();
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
    expect(spoken).toEqual(["A two.", "Two."]);
    expect(state("demo").building).toBe(false);
  });

  test("an edit during a request: the next pass starts at the player's position", async () => {
    const { rendered, built, watch, state, asked, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([0]);
    rendered.length = 0;
    // The player is in chapter 2: window becomes [2, 3].
    built.refresh({ chapter: 2, seconds: 1 });
    release("A one.");
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([2, 3]);
    expect(asked).toEqual([...WINDOW_01, "Two.", "Three.", "B one.", "B two."]);
    expect(state("demo").building).toBe(false);
  });

  test("the projects load one time for each change of the files: a list, then an edit", async () => {
    const { loads, built, watch, seek } = setup();
    await built.build.list();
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

  test("with no list, the first watch loads the projects, and the next watch uses them", async () => {
    const { loads, watch } = setup();
    watch("demo");
    await settle();
    watch("other");
    await settle();
    expect(loads.count).toBe(1);
  });

  test("a failing chapter ends the build with its diagnostics", async () => {
    const { watch, state } = setup({ fail: 1 });
    watch("demo");
    await settle();
    const done = state("demo");
    expect(done.building).toBe(false);
    expect(done.chapters[2]).toBeUndefined();
    expect(done.errors).toEqual([broke(1)]);
  });

  test("an unknown project name is a build error, not a crash", async () => {
    const { built, watch, state } = setup();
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

  test("a project with music: the chapters have no audio and the assets are not loaded until its stems load", async () => {
    const stems = Promise.withResolvers<Either<string, Int16Array[]>>();
    const rate = MUSIC_LIBRARY.sampleRate;
    const progress: { report?: (done: number) => void } = {};
    const { built, watch, state, events } = setup({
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
    const total = MUSIC_LIBRARY.instruments.length;
    const before = state("demo");
    expect(before.building).toBe(false);
    expect(before.stems).toEqual({ done: 0, total });
    // Each stem that loads: the state counts it.
    progress.report?.(1);
    expect(state("demo").stems).toEqual({ done: 1, total });
    expect(events.filter((e) => e.startsWith("music"))).toHaveLength(1);
    expect(before.chapters.filter(Boolean).length).toBeGreaterThan(1);
    expect(before.chapters.map((c) => c?.sound)).toEqual(before.chapters.map(() => undefined));
    // The stems come: each drawn chapter gets its audio, the speech and the music mixed.
    const loop = Int16Array.from({ length: 1000 }, (_, i) => ((i * 37) % 2000) - 1000);
    stems.resolve({ _tag: "Right", right: MUSIC_LIBRARY.instruments.map(() => loop) });
    await settle();
    const after = state("demo");
    expect(after.stems).toBeNull();
    const count = after.chapters.length;
    after.chapters.forEach((chapter, i) => {
      if (!chapter?.sound) return;
      // 2 seconds more than the chapter, for the crossfade, except in the last one.
      expect(chapter.sound.length).toBe(chapter.length + (i === count - 1 ? 0 : 2 * rate));
      // Music in the pauses: the audio is not only the speech.
      expect(chapter.sound.some((x) => x !== 0 && x !== Math.fround(0.1))).toBe(true);
    });
  });

  test("stems that do not load are an error of the build", async () => {
    const { built, watch, state } = setup({
      music: { seed: "my-video", stems: Promise.resolve({ _tag: "Left", left: "HTTP 404" }) },
    });
    watch("demo");
    await Promise.all([built.idle(), settle()]);
    expect(state("demo").errors).toMatchObject([{ code: "music-load", message: "The music could not load: HTTP 404" }]);
  });

  test("a project with no music: its assets are loaded, and its audio is the speech alone, with no tail", async () => {
    const { built, watch, state, events } = setup();
    watch("demo");
    await Promise.all([built.idle(), settle()]);
    expect(state("demo").stems).toBeNull();
    expect(events.filter((e) => e.startsWith("music"))).toEqual([]);
    for (const chapter of state("demo").chapters) {
      if (!chapter) continue;
      expect(chapter.sound?.length).toBe(chapter.length);
    }
  });

  test("an empty list is a build error for any chosen name", async () => {
    const states = new Map<string, BuildState>();
    const empty = localVideos(
      Capabilities.create<MusicCapability | VoiceCapability | WorkspaceCapability>({
        music: { stems: () => Promise.reject(new Error("no music")) },
        workspace: {
          projects: () => Promise.resolve({ _tag: "Right", right: [] }),
        },
        voice: {
          effective: (recommended) => recommended,
          speak: () => Promise.reject(new Error("no voice")),
        },
      }),
    );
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
    const { built, watch, spoken, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    built.halt();
    release("A one.");
    await settle();
    expect(spoken).toEqual(["Title.", "One.", "A two.", "A one."]);
  });

  test("a halt during a request: the build draws no more chapters", async () => {
    const { built, watch, rendered, hold, release } = setup();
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
    const { watch, state, spoken, asked, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    watch("other");
    await settle();
    release("A one.");
    await settle();
    expect(spoken).toEqual(["Title.", "One.", "A two.", "Other.", "A one."]);
    expect(state("other").chapters[0]).toBeDefined();
    expect(state("other").building).toBe(false);
    // The demo again: a new build, with no speech kept.
    asked.length = 0;
    watch("demo");
    await settle();
    expect(asked).toEqual(WINDOW_01);
  });

  test("a halt drops the loaded projects so the next watch loads fresh ones", async () => {
    const { built, watch, loads } = setup();
    watch("demo");
    await settle();
    expect(loads.count).toBe(1);
    built.halt();
    watch("demo");
    await settle();
    expect(loads.count).toBe(2);
  });

  test("a watch of the video that is built keeps its build", async () => {
    const { watch, state, spoken } = setup();
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    spoken.length = 0;
    watch("demo");
    await settle();
    expect(spoken).toEqual([]);
    expect(state("demo").chapters.map((c, i) => c === before[i])).toEqual([true, true, true, true]);
  });

  test("advancing to the next chapter drops the previous chapter, keeps the current one without redrawing, and draws the next", async () => {
    const { watch, seek, state, rendered, asked } = setup();
    watch("demo");
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([0, 1]);
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([true, true, false, false]);
    const chapter1 = state("demo").chapters[1];
    rendered.length = 0;
    asked.length = 0;
    // Playback enters chapter 1: window moves from [0, 1] to [1, 2].
    seek("demo", { chapter: 1, seconds: 0 });
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([2]);
    expect(asked).toEqual(["Two."]);
    expect(state("demo").chapters[0]).toBeUndefined();
    expect(state("demo").chapters[1]).toBe(chapter1);
    expect(state("demo").chapters[2]).toBeDefined();
    expect(state("demo").chapters[3]).toBeUndefined();
    expect(state("demo").building).toBe(false);
  });

  test("a place in the same window, one time for each second of play: no new work and no new state", async () => {
    const { watch, seek, state, asked, published } = setup();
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

  test("seeking back to a dropped chapter redraws it without calling the narrator again", async () => {
    const { watch, seek, state, rendered, asked } = setup();
    watch("demo");
    await settle();
    seek("demo", { chapter: 2, seconds: 0 });
    await settle();
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([false, false, true, true]);
    rendered.length = 0;
    asked.length = 0;
    // Seek back to chapter 0: chapters 0 and 1 are redrawn immediately with their kept sounds.
    seek("demo", { chapter: 0, seconds: 0 });
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([0, 1]);
    expect(asked).toEqual([]);
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([true, true, false, false]);
    expect(heard(state("demo"), 0)).toEqual([true]);
    expect(heard(state("demo"), 1)).toEqual([true, true, true]);
  });
  test("a seek during a speech does not wait for it: the new chapter is drawn at once, and the speech is kept", async () => {
    const { watch, seek, state, spoken, rendered, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    expect(spoken).toEqual(["Title.", "One.", "A two."]);
    // "A one." is in progress. A click on chapter 3: it is drawn before that speech ends.
    seek("demo", { chapter: 3, seconds: 0 });
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([0, 3]);
    expect(heard(state("demo"), 3)[0]).toBe(true);
    expect(state("demo").building).toBe(true);
    release("A one.");
    await settle();
    expect(state("demo").building).toBe(false);
    // Back to chapter 1: the speech of "A one." was kept, so the narrator speaks it no more.
    seek("demo", { chapter: 1, seconds: 0 });
    await settle();
    expect(spoken.filter((text) => text === "A one.")).toEqual(["A one."]);
    expect(heard(state("demo"), 1)[1]).toBe(true);
  });
  test("a seek while the loop waits for a speech: the loop starts again in the new window (#805)", async () => {
    const { watch, seek, state, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    // Chapter 3: the loop draws chapters 2 and 3 and speaks their cues. Then it has no step left,
    // and it waits for "A one.".
    seek("demo", { chapter: 2, seconds: 0 });
    await settle();
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([false, false, true, true]);
    expect(state("demo").building).toBe(true);
    // Chapter 1, during that wait: chapters 2 and 3 are dropped, and chapters 0 and 1 are drawn
    // again.
    seek("demo", { chapter: 0, seconds: 0 });
    await settle();
    release("A one.");
    await settle();
    expect(state("demo").chapters.map((c) => c !== undefined)).toEqual([true, true, false, false]);
    expect(heard(state("demo"), 1)).toEqual([true, true, true]);
    expect(state("demo").building).toBe(false);
  });
});

test("a narration wait of a drawing moves the cue after it, makes the chapter longer, and is a warning", async () => {
  const { watch, state } = setup({ wait: 30 });
  watch("demo");
  await settle();
  const title = state("demo").chapters[0];
  expect(title?.length).toBe(50);
  expect(title?.cues.map((c) => [c.at, c.length])).toEqual([[30, 20]]);
  expect(state("demo").timeline[1]?.start).toBe(5);
  expect(title?.embeds).toEqual([
    {
      path: "01-demo/clips/a.mp4",
      image: "01-demo/clips/a.png",
      kind: "sound",
      background: "#000000",
      at: 0,
      seconds: 2,
    },
  ]);
  expect(state("demo").warnings.map((d) => d.message)).toEqual(["the narration waits"]);
});
