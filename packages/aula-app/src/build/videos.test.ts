import { Capabilities } from "@beff/diy";
import type { NarrationScript, ScriptCue, Speech } from "@beff/aula-narration";
import type { Narration } from "@beff/aula/text";
import { describe, expect, test } from "vitest";

import type { NarratorCapability } from "../capabilities.ts";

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
      if (index === options.fail) return { _tag: "Left", left: `demo.ts:3:5: chapter ${String(index)} broke` };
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
      status: () => "",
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
  return {
    rendered,
    spoken,
    pictures,
    script,
    kept,
    built: localVideos(capabilities),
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
    const { rendered, built, hold, release } = setup();
    hold("Title.");
    expect(await built.videos.list()).toEqual({
      _tag: "Right",
      right: [
        { slug: "demo", title: "demo" },
        { slug: "other", title: "other" },
      ],
    });
    await built.build.watch("demo");
    await settle();
    const first = await built.build.progress("demo", 0);
    expect(first.chapters?.map((c) => c.start)).toEqual([0, 2, 8, 48]);
    await built.build.seek("demo", 8.5);
    release("Title.");
    const chapter = await built.videos.chapter("demo", 3);
    expect(new TextDecoder().decode(chapter?.wav.slice(0, 4))).toBe("RIFF");
    await settle();
    // Far from the position, a chapter is drawn once, when it is complete.
    expect(rendered).toEqual([
      [0, 1],
      [2, 1],
      [3, 3],
      [1, 3],
    ]);
    const done = await built.build.progress("demo", 8.5);
    expect(done.building).toBe(false);
    expect(done.published).toBe(4);
    expect(done.ready).toEqual([[0, done.duration]]);
  });

  test("a failing chapter ends the build with its diagnostic", async () => {
    const { built } = setup({ fail: 1 });
    await built.build.watch("demo");
    await settle();
    expect(await built.videos.chapter("demo", 2)).toBeNull();
    const done = await built.build.progress("demo", 0);
    expect(done.error).toBe("demo.ts:3:5: chapter 1 broke");
  });

  test("near the position, a chapter is drawn after each cue and grows with no new revision", async () => {
    const { rendered, built, hold, release } = setup();
    hold("A two.");
    await built.build.watch("demo");
    await settle();
    const partial = await built.build.progress("demo", 0);
    expect(partial.chapters?.[1]).toEqual({ title: "One", start: 1, ready: true, narrated: 2, complete: false });
    // The narrated part with the estimate of the last cue (3 s) is shorter than the estimate.
    expect(partial.chapters?.map((c) => c.start)).toEqual([0, 1, 7, 47]);
    // The ready span ends at the narrated end of the partial chapter.
    expect(partial.ready).toEqual([[0, 3]]);
    expect((await built.videos.chapter("demo", 1))?.complete).toBe(false);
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
    const done = await built.build.progress("demo", 0);
    expect(done.building).toBe(false);
    expect(done.changed).toBeUndefined();
    expect(done.chapters?.map((c) => c.start)).toEqual([0, 1, 4, 44]);
    expect((await built.videos.chapter("demo", 1))?.complete).toBe(true);
  });

  test("an edit of a later cue of a half-narrated chapter is growth: the revision stays", async () => {
    const { built, script, spoken, hold, release } = setup();
    hold("A one.");
    await built.build.watch("demo");
    await settle();
    expect((await built.build.progress("demo", 0)).chapters?.[1]).toMatchObject({ narrated: 1, complete: false });
    script.cues[3] = cue("A three.", "paragraph");
    built.refresh();
    release("A one.");
    await settle();
    const done = await built.build.progress("demo", 0);
    expect(done.building).toBe(false);
    expect(done.changed).toBeUndefined();
    expect(spoken).toContain("A three.");
    expect(spoken).not.toContain("A two.");
    expect(done.chapters?.[1]).toMatchObject({ narrated: 3, complete: true });
  });

  test("an edit of a picture of a complete chapter: only that chapter gets a new revision", async () => {
    const { rendered, pictures, built } = setup();
    await built.build.watch("demo");
    await settle();
    const before = await built.videos.chapter("demo", 1);
    expect((await built.build.progress("demo", 0)).changed).toBeUndefined();
    rendered.length = 0;
    pictures[2] = "edited";
    built.refresh();
    await settle();
    const after = await built.build.progress("demo", 0);
    expect(after.building).toBe(false);
    // The store has every cue: each chapter is drawn once.
    expect(rendered).toEqual([
      [0, 1],
      [1, 3],
      [2, 1],
      [3, 3],
    ]);
    expect(after.changed).toEqual({ type: "changed", revisions: [0, 0, 1, 0] });
    expect(await built.videos.chapter("demo", 1)).toBe(before);
  });

  test("an edit that changes nothing publishes nothing", async () => {
    const { built, spoken } = setup();
    await built.build.watch("demo");
    await settle();
    const before = await Promise.all([0, 1, 2, 3].map((i) => built.videos.chapter("demo", i)));
    spoken.length = 0;
    built.refresh();
    await settle();
    const after = await built.build.progress("demo", 0);
    expect(after.building).toBe(false);
    expect(after.changed).toBeUndefined();
    expect(spoken).toEqual([]);
    for (const [i, files] of before.entries()) expect(await built.videos.chapter("demo", i)).toBe(files);
  });

  test("a reload with every cue in the store narrates nothing and draws each chapter once", async () => {
    const first = setup();
    await first.built.build.watch("demo");
    await settle();
    const again = setup({ store: first.kept });
    await again.built.build.watch("demo");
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
    const { built, spoken, hold, release } = setup();
    hold("A one.");
    await built.build.watch("demo");
    await settle();
    await built.build.watch("other");
    await settle();
    release("A one.");
    await settle();
    expect((await built.build.progress("demo", 0)).building).toBe(false);
    expect(spoken).toEqual(["Title.", "One.", "Other.", "A one."]);
    expect((await built.build.progress("other", 0)).chapters?.[0]?.complete).toBe(true);
  });
});
