import { Capabilities } from "@beff/diy";
import type { NarrationScript, ScriptCue, Speech } from "@beff/aula-narration";
import type { Diagnostic, Narration } from "@beff/aula/text";
import { describe, expect, test } from "vitest";

import type { NarratorCapability } from "../capabilities.ts";
import type { BuildState } from "../types.ts";

import type { SpeechStoreCapability } from "./narration.ts";
import { localVideos, type WorkspaceCapability } from "./videos.ts";
import type { LocalProject } from "./workspace.ts";

const cue = (text: string, kind: ScriptCue["kind"]): ScriptCue => ({ text, kind, leadIn: 0, pause: 0 });

/** Four chapters: the title; a heading and two paragraphs; a heading; a heading and two
 * paragraphs. */
const SCRIPT: ScriptCue[] = [
  cue("Title.", "title"),
  cue("One.", "heading"),
  cue("A one.", "paragraph"),
  cue("A two.", "paragraph"),
  cue("Two.", "heading"),
  cue("Three.", "heading"),
  cue("B one.", "paragraph"),
  cue("B two.", "paragraph"),
];
/** An estimate at 10 samples a second: the cues start at `starts`. Only the starts matter. */
const estimateOf = (starts: number[], chapters: Narration["chapters"]): Narration => ({
  sampleRate: 10,
  durationSeconds: (chapters.at(-1)?.endFrame ?? 0) / 10,
  cues: starts.map((startFrame) => ({
    text: "",
    startFrame,
    speechStartFrame: startFrame,
    endFrame: startFrame,
    words: [],
  })),
  chapters,
});
/** The chapters are 2, 6, 40 and 10 s. */
const ESTIMATE = estimateOf(
  [0, 20, 30, 50, 80, 480, 500, 540],
  [
    { firstCue: 0, startFrame: 0, endFrame: 20 },
    { firstCue: 1, startFrame: 20, endFrame: 80 },
    { firstCue: 4, startFrame: 80, endFrame: 480 },
    { firstCue: 5, startFrame: 480, endFrame: 580 },
  ],
);
/** The other project: its title only. */
const OTHER = estimateOf([0], [{ firstCue: 0, startFrame: 0, endFrame: 20 }]);

/** The diagnostic of a chapter that breaks. */
const broke = (index: number): Diagnostic => ({
  severity: "error",
  message: `chapter ${String(index)} broke`,
  location: { file: "demo.ts", line: 3, col: 5 },
  stack: [],
  related: [],
});

/** A build over two fake projects ("demo" and "other") and a fake narrator. `rendered` records
 * each draw: the chapter and its cue count. The narrator speaks each cue in 1 s, and "Two." in
 * 40 s; it waits on a held text until the test releases it. */
function setup(options: { fail?: number; store?: Map<string, Speech> } = {}) {
  const rendered: [number, number][] = [];
  const spoken: string[] = [];
  /** Each chapter's picture: a test edits it. */
  const pictures: string[] = [];
  const script: NarrationScript = { cues: [...SCRIPT] };
  const project = (slug: string, cues: () => ScriptCue[], estimate: Narration): LocalProject => ({
    slug,
    title: slug,
    chapters: estimate.chapters.length,
    script: () => ({ _tag: "Right", right: { script: { cues: [...cues()] }, estimate } }),
    render: (index, meta) => {
      if (index === options.fail) return { _tag: "Left", left: [broke(index)] };
      if (slug === "demo") rendered.push([index, meta.cues.length]);
      return { _tag: "Right", right: JSON.stringify({ fr: 15, layers: [], nm: pictures[index] ?? "" }) };
    },
  });
  const projects = [
    project("demo", () => script.cues, ESTIMATE),
    project("other", () => [cue("Other.", "title")], OTHER),
  ];
  const held = new Map<string, Promise<void>>();
  const releases = new Map<string, () => void>();
  const kept = options.store ?? new Map<string, Speech>();
  const capabilities = Capabilities.create<NarratorCapability | SpeechStoreCapability | WorkspaceCapability>({
    workspace: { projects: () => Promise.resolve({ _tag: "Right", right: projects }) },
    narrator: {
      onStatus: () => undefined,
      speak: async (text) => {
        await held.get(text);
        spoken.push(text);
        const seconds = text === "Two." ? 40 : 1;
        return {
          samples: new Float32Array(10 * seconds).fill(0.1),
          sampleRate: 10,
          words: [{ text, char: 0, start: 0, end: 1 }],
        };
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
    /** Watches `slug` at video second `at`; its states go to `state(slug)`. */
    watch: (slug: string, at = 0): void => {
      position = at;
      built.build.watch(slug, {
        changed: (state) => states.set(slug, state),
        position: () => position,
      });
    },
    /** The viewer seeks `slug` to video second `at`. */
    seek: (slug: string, at: number): void => {
      position = at;
      built.build.seek(slug, at);
    },
    /** The last state of `slug`. */
    state: (slug: string): BuildState => {
      const state = states.get(slug);
      if (!state) throw new Error(`${slug} is not watched`);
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
        { slug: "demo", title: "demo" },
        { slug: "other", title: "other" },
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
    script.cues[3] = cue("A three.", "paragraph");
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
