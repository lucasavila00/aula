import { Capabilities } from "@beff/diy";
import type { ScriptCue, Speech, SpeechStoreCapability } from "@beff/aula-narration";
import type { Diagnostic } from "@beff/aula/text";
import { describe, expect, test } from "vitest";

import type { BuildState, NarratorCapability } from "./video-types.ts";
import { localVideos, type WorkspaceCapability } from "./videos.ts";
import type { LocalProject } from "./workspace.ts";

const cue = (text: string, kind: ScriptCue["kind"]): ScriptCue => ({ text, kind, leadIn: 0, pause: 0, speed: 1 });

/** Four chapters: the title; a heading and two paragraphs; a heading; a heading and two
 * paragraphs. */
const SCRIPT: ScriptCue[][] = [
  [cue("Title.", "title")],
  [cue("One.", "heading"), cue("A one.", "paragraph"), cue("A two.", "paragraph")],
  [cue("Two.", "heading")],
  [cue("Three.", "heading"), cue("B one.", "paragraph"), cue("B two.", "paragraph")],
];
/** The narrator's clock of each cue, in samples at 10 a second: the chapters are 2, 6, 40 and
 * 10 s, and the title of the other project is 2 s. */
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

/** A listener that ignores what it gets. */
const quiet = (): void => undefined;

/** A build over two fake projects ("demo" and "other") and a fake narrator. `rendered` records
 * each draw: the chapter and its cue count. The narrator speaks each cue in 1 s, and "Two." in
 * 40 s; it waits on a held text until the test releases it. */
function setup(options: { fail?: number; store?: Map<string, Speech>; wait?: number } = {}) {
  const rendered: [number, number][] = [];
  const spoken: string[] = [];
  /** Each chapter's picture: a test edits it. */
  const pictures: string[] = [];
  const script: ScriptCue[][] = SCRIPT.map((c) => [...c]);
  const project = (name: string, cues: () => ScriptCue[][]): LocalProject => ({
    name,
    title: name,
    chapters: cues().length,
    titles: cues().map((c) => (c[0]?.text ?? "").slice(0, -1)),
    script: () => ({ _tag: "Right", right: { script: cues().map((c) => [...c]) } }),
    render: (index, narration) => {
      if (index === options.fail) return { _tag: "Left", left: [broke(index)] };
      if (name === "demo") rendered.push([index, narration.cues.length]);
      const lottie = JSON.stringify({ fr: 15, layers: [], nm: pictures[index] ?? "" });
      // With `wait`, the narration of the title waits `wait` samples at its start for a move.
      if (options.wait === undefined || index !== 0)
        return { _tag: "Right", right: { lottie, waits: [], warnings: [] } };
      const warning: Diagnostic = { ...broke(index), severity: "warning", message: "the narration waits" };
      return { _tag: "Right", right: { lottie, waits: [{ sample: 0, samples: options.wait }], warnings: [warning] } };
    },
  });
  const projects = [project("demo", () => script), project("other", () => [[cue("Other.", "title")]])];
  const held = new Map<string, Promise<void>>();
  const releases = new Map<string, () => void>();
  const kept = options.store ?? new Map<string, Speech>();
  /** The id of the chosen narrator: a test chooses another. */
  let voice = "fake";
  /** The listener of the chosen narrator's steps. */
  let step: (status: string) => void = quiet;
  const capabilities = Capabilities.create<NarratorCapability | SpeechStoreCapability | WorkspaceCapability>({
    workspace: { projects: () => Promise.resolve({ _tag: "Right", right: projects }) },
    narrator: {
      current: () =>
        Promise.resolve({
          id: voice,
          onStatus: () => undefined,
          time: (text: string) => Promise.resolve({ samples: CLOCK[text] ?? 10, sampleRate: 10, words: [] }),
          speak: async (text: string) => {
            await held.get(text);
            spoken.push(text);
            const seconds = text === "Two." ? 40 : 1;
            return {
              samples: new Float32Array(10 * seconds).fill(0.1),
              sampleRate: 10,
              words: [{ text, char: 0, start: 0, end: 1 }],
            };
          },
        }),
      onStatus: (changed) => {
        step = changed;
      },
    },
    store: {
      get: (key) => Promise.resolve(kept.get(key) ?? null),
      put: (key, speech) => {
        kept.set(key, speech);
        return Promise.resolve();
      },
    },
  });
  const built = localVideos(capabilities);
  /** The last state of each watched video, and the player's position. */
  const states = new Map<string, BuildState>();
  let position = 0;
  return {
    rendered,
    spoken,
    pictures,
    script,
    kept,
    built,
    /** The chosen narrator posts its step `status`. */
    step: (status: string): void => {
      step(status);
    },
    /** The person chooses the narrator `id`. */
    choose: (id: string): void => {
      voice = id;
    },
    /** Watches `name` at video second `at`; its states go to `state(name)`. */
    watch: (name: string, at = 0): void => {
      position = at;
      built.build.watch(name, {
        changed: (state) => states.set(name, state),
        position: () => position,
      });
    },
    /** The viewer seeks `name` to video second `at`. */
    seek: (name: string, at: number): void => {
      position = at;
      built.build.seek(name, at);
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

describe("the app's build", () => {
  test("lists the projects; a seek builds its chapter next, then the rest in order", async () => {
    const { rendered, built, watch, seek, state, hold, release } = setup();
    hold("Title.");
    expect(await built.build.list()).toEqual({
      _tag: "Right",
      right: [
        { name: "demo", title: "demo" },
        { name: "other", title: "other" },
      ],
    });
    watch("demo");
    await settle();
    expect(state("demo").timeline.map((c) => c.start)).toEqual([0, 2, 8, 48]);
    seek("demo", 8.5);
    release("Title.");
    await settle();
    // The samples of the narration, at its rate: no WAV file.
    expect(state("demo").chapters[3]).toMatchObject({ rate: 10, complete: true, revision: 0 });
    expect(state("demo").chapters[3]?.samples).toBeInstanceOf(Float32Array);
    // Far from the position, a chapter is drawn once, when it is complete.
    expect(rendered).toEqual([
      [0, 1],
      [2, 1],
      [3, 3],
      [1, 3],
    ]);
    const done = state("demo");
    expect(done.building).toBe(false);
    expect(done.ready).toEqual([[0, done.duration]]);
  });

  test("the status line: the build's step, with the narrator's step or the cue inside it", async () => {
    const { watch, state, hold, release, step } = setup();
    hold("Title.");
    hold("A one.");
    watch("demo");
    await settle();
    expect(state("demo").status).toBe("Narrating chapter 1 of 4: cue 1 of 1");
    step("downloading the narrator, 12 of 29 MB");
    expect(state("demo").status).toBe("Narrating chapter 1 of 4: downloading the narrator, 12 of 29 MB");
    step("starting the narrator, 1 of 2: the model");
    expect(state("demo").status).toBe("Narrating chapter 1 of 4: starting the narrator, 1 of 2: the model");
    step("");
    expect(state("demo").status).toBe("Narrating chapter 1 of 4: cue 1 of 1");
    release("Title.");
    await settle();
    expect(state("demo").status).toBe("Narrating chapter 2 of 4: cue 2 of 3");
    release("A one.");
    await settle();
    expect(state("demo").status).toBe("");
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

  test("near the position, a chapter is drawn after each cue and grows with no new revision", async () => {
    const { rendered, watch, state, hold, release } = setup();
    hold("A two.");
    watch("demo");
    await settle();
    const partial = state("demo");
    expect(partial.timeline[1]).toEqual({ title: "One", start: 1, complete: false });
    expect(partial.chapters[1]?.samples.length).toBe(20);
    // The narrated part with the estimate of the last cue (3 s) is shorter than the estimate.
    expect(partial.timeline.map((c) => c.start)).toEqual([0, 1, 7, 47]);
    // The ready span ends at the narrated end of the partial chapter.
    expect(partial.ready).toEqual([[0, 3]]);
    expect(partial.chapters[1]?.complete).toBe(false);
    release("A two.");
    await settle();
    // Chapter 3 starts more than 30 s after the position: it is drawn once.
    expect(rendered).toEqual([
      [0, 1],
      [1, 1],
      [1, 2],
      [1, 3],
      [2, 1],
      [3, 3],
    ]);
    const done = state("demo");
    expect(done.building).toBe(false);
    expect(done.chapters.map((c) => c?.revision)).toEqual([0, 0, 0, 0]);
    expect(done.timeline.map((c) => c.start)).toEqual([0, 1, 4, 44]);
    expect(done.chapters[1]?.complete).toBe(true);
  });

  test("an edit of a later cue of a half-narrated chapter is growth: the revision stays", async () => {
    const { built, watch, state, script, spoken, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    expect(state("demo").chapters[1]).toMatchObject({ complete: false });
    expect(state("demo").chapters[1]?.samples.length).toBe(10);
    (script[1] ?? [])[2] = cue("A three.", "paragraph");
    built.refresh();
    release("A one.");
    await settle();
    const done = state("demo");
    expect(done.building).toBe(false);
    expect(done.chapters.map((c) => c?.revision)).toEqual([0, 0, 0, 0]);
    expect(spoken).toContain("A three.");
    expect(spoken).not.toContain("A two.");
    expect(done.chapters[1]?.complete).toBe(true);
    expect(done.chapters[1]?.samples.length).toBe(30);
  });

  test("an edit of a picture of a complete chapter: only that chapter is replaced, with a new revision", async () => {
    const { rendered, pictures, built, watch, state } = setup();
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    rendered.length = 0;
    pictures[2] = "edited";
    built.refresh();
    await settle();
    const after = state("demo");
    expect(after.building).toBe(false);
    // The store has every cue: each chapter is drawn once.
    expect(rendered).toEqual([
      [0, 1],
      [1, 3],
      [2, 1],
      [3, 3],
    ]);
    expect(after.chapters.map((c) => c?.revision)).toEqual([0, 0, 1, 0]);
    expect(after.chapters.map((c, i) => c === before[i])).toEqual([true, true, false, true]);
  });

  test("an edit that changes nothing publishes nothing", async () => {
    const { built, watch, state, spoken } = setup();
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    spoken.length = 0;
    built.refresh();
    await settle();
    const after = state("demo");
    expect(after.building).toBe(false);
    expect(spoken).toEqual([]);
    expect(after.chapters.map((c, i) => c === before[i])).toEqual([true, true, true, true]);
  });

  test("a reload with every cue in the store narrates nothing and draws each chapter once", async () => {
    const first = setup();
    first.watch("demo");
    await settle();
    const again = setup({ store: first.kept });
    again.watch("demo");
    await settle();
    expect(again.spoken).toEqual([]);
    expect(again.rendered).toEqual([
      [0, 1],
      [1, 3],
      [2, 1],
      [3, 3],
    ]);
  });

  test("another narrator narrates the watched video again; the narrator before it narrates nothing again", async () => {
    const { built, watch, state, spoken, choose } = setup();
    watch("other");
    await settle();
    watch("demo");
    await settle();
    const all = ["Title.", "One.", "A one.", "A two.", "Two.", "Three.", "B one.", "B two."];
    expect(spoken).toEqual(["Other.", ...all]);
    spoken.length = 0;
    choose("another voice");
    built.refresh();
    await settle();
    // Only the watched video: the other one is narrated again when it is watched.
    expect(spoken).toEqual(all);
    // Each chapter is replaced, also where the word times are the same: the audio differs.
    const replaced = state("demo").chapters.map((c) => c?.revision ?? 0);
    expect(replaced.every((revision) => revision > 0)).toBe(true);
    spoken.length = 0;
    choose("fake");
    built.refresh();
    await settle();
    expect(spoken).toEqual([]);
    expect(state("demo").chapters.every((c, i) => (c?.revision ?? 0) > (replaced[i] ?? 0))).toBe(true);
    expect(state("demo").building).toBe(false);
  });

  test("a watch of another video stops this build after its current cue", async () => {
    const { watch, state, spoken, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    watch("other");
    await settle();
    release("A one.");
    await settle();
    expect(spoken).toEqual(["Title.", "One.", "Other.", "A one."]);
    expect(state("other").timeline[0]?.complete).toBe(true);
    expect(state("other").building).toBe(false);
  });
});

/** The samples of the title card of a build state. */
const titleLength = (s: BuildState): number => s.chapters[0]?.samples.length ?? 0;

test("the narration waits of a drawing are silence in its samples, and warnings in the state", async () => {
  const { watch, state } = setup({ wait: 30 });
  watch("demo");
  await settle();
  // The title is 1 s of speech at 10 samples a second with its pause; the wait adds 3 s.
  const plain = setup();
  plain.watch("demo");
  await settle();
  expect(titleLength(state("demo")) - titleLength(plain.state("demo"))).toBe(30);
  expect(state("demo").warnings.map((d) => d.message)).toEqual(["the narration waits"]);
  expect(plain.state("demo").warnings).toEqual([]);
});
