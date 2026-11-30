import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { NarratorCapability } from "../capabilities.ts";
import type { NarrationScript } from "@beff/aula-narration";

import type { ChapterStoreCapability, Estimate, NarratedChapter } from "./narration.ts";
import { localVideos, type WorkspaceCapability } from "./videos.ts";
import type { LocalProject } from "./workspace.ts";

const script: NarrationScript = {
  cues: [
    { text: "Title.", kind: "title", leadIn: 0.8, pause: 1.7 },
    { text: "One.", kind: "heading", leadIn: 1.4, pause: 1.1 },
    { text: "Two.", kind: "heading", leadIn: 1.4, pause: 1.1 },
    { text: "Three.", kind: "heading", leadIn: 1.4, pause: 0 },
  ],
};
const estimate: Estimate = {
  sample_rate: 10,
  chapters: [0, 1, 2, 3].map((i) => ({ first_cue: i, start_frame: 20 * i, end_frame: 20 * (i + 1) })),
};

/** A build over a fake project and narrator; `rendered` records the build order. */
function setup(fail?: number) {
  const rendered: number[] = [];
  /** Each chapter's picture: a test edits it. */
  const pictures: string[] = [];
  const project: LocalProject = {
    slug: "demo",
    title: "Demo",
    chapters: 4,
    script: () => ({ _tag: "Right", right: { script, estimate } }),
    render: (index) => {
      if (index === fail) return { _tag: "Left", left: `demo.ts:3:5: chapter ${String(index)} broke` };
      rendered.push(index);
      return { _tag: "Right", right: JSON.stringify({ fr: 15, layers: [], nm: pictures[index] ?? "" }) };
    },
  };
  let gate: (() => void) | null = null;
  const kept = new Map<string, NarratedChapter>();
  const capabilities = Capabilities.create<ChapterStoreCapability | NarratorCapability | WorkspaceCapability>({
    workspace: { projects: () => Promise.resolve({ _tag: "Right", right: [project] }) },
    narrator: {
      status: () => "",
      speak: async (text) => {
        // The first text waits until the test lets it go.
        if (text === "Title.") await new Promise<void>((resolve) => (gate = resolve));
        return { samples: new Float32Array(10), sampleRate: 10, words: [{ text, char: 0, start: 0, end: 1 }] };
      },
    },
    store: {
      get: (key) => Promise.resolve(kept.get(key) ?? null),
      put: (key, chapter) => {
        kept.set(key, chapter);
        return Promise.resolve();
      },
    },
  });
  return { rendered, pictures, built: localVideos(capabilities), open: () => gate?.() };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

describe("the app's build", () => {
  test("lists the projects; a seek builds its chapter next, then the rest in order", async () => {
    const { rendered, built, open } = setup();
    expect(await built.videos.list()).toEqual({ _tag: "Right", right: [{ slug: "demo", title: "Demo" }] });
    await built.build.watch("demo");
    await settle();
    const first = await built.build.progress("demo");
    expect(first.chapters?.map((c) => c.start)).toEqual([0, 2, 4, 6]);
    await built.build.seek("demo", 4.5);
    open();
    const chapter = await built.videos.chapter("demo", 3);
    expect(new TextDecoder().decode(chapter?.wav.slice(0, 4))).toBe("RIFF");
    await settle();
    expect(rendered).toEqual([0, 2, 3, 1]);
    const done = await built.build.progress("demo");
    expect(done.building).toBe(false);
    expect(done.published).toBe(4);
    expect(done.ready).toEqual([[0, done.duration]]);
  });

  test("a failing chapter ends the build with its diagnostic", async () => {
    const { built, open } = setup(1);
    await built.build.watch("demo");
    await settle();
    open();
    expect(await built.videos.chapter("demo", 2)).toBeNull();
    const done = await built.build.progress("demo");
    expect(done.error).toBe("demo.ts:3:5: chapter 1 broke");
  });

  test("after an edit, only the chapters whose picture differs get a new revision", async () => {
    const { rendered, pictures, built, open } = setup();
    await built.build.watch("demo");
    await settle();
    open();
    await built.videos.chapter("demo", 3);
    await settle();
    const before = await built.videos.chapter("demo", 1);
    expect((await built.build.progress("demo")).changed).toBeUndefined();
    rendered.length = 0;
    pictures[2] = "edited";
    built.refresh();
    await settle();
    const after = await built.build.progress("demo");
    expect(after.building).toBe(false);
    expect(rendered.toSorted((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    expect(after.changed).toEqual({ type: "changed", revisions: [0, 0, 1, 0] });
    expect(await built.videos.chapter("demo", 1)).toBe(before);
  });
});
