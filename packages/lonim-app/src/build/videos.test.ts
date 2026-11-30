import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { NarratorCapability } from "../capabilities.ts";
import type { ChapterStoreCapability, Estimate, NarrationScript } from "./narration.ts";
import { localVideos, type WorkspaceCapability } from "./videos.ts";
import type { LocalProject } from "./workspace.ts";

const script: NarrationScript = {
  cues: [
    { text: "Title.", kind: "title" },
    { text: "One.", kind: "heading" },
    { text: "Two.", kind: "heading" },
    { text: "Three.", kind: "heading" },
  ],
};
const estimate: Estimate = {
  sample_rate: 10,
  chapters: [0, 1, 2, 3].map((i) => ({ first_cue: i, start_frame: 20 * i, end_frame: 20 * (i + 1) })),
};

/** A build over a fake project and narrator; `rendered` records the build order. */
function setup(fail?: number) {
  const rendered: number[] = [];
  const project: LocalProject = {
    slug: "demo",
    title: "Demo",
    chapters: 4,
    script: () => ({ script, estimate }),
    render: (index) => {
      if (index === fail) throw new Error(`demo.ts:3:5: chapter ${String(index)} broke`);
      rendered.push(index);
      return JSON.stringify({ fr: 15, layers: [] });
    },
  };
  let gate: (() => void) | null = null;
  const capabilities = Capabilities.create<ChapterStoreCapability | NarratorCapability | WorkspaceCapability>({
    workspace: { projects: () => Promise.resolve([project]) },
    narrator: {
      status: () => "",
      speak: async (text) => {
        // The first text waits until the test lets it go.
        if (text === "Title.") await new Promise<void>((resolve) => (gate = resolve));
        return { samples: new Float32Array(10), sampleRate: 10, words: [{ text, char: 0, start: 0, end: 1 }] };
      },
    },
    store: { get: () => Promise.resolve(null), put: () => Promise.resolve() },
  });
  return { rendered, built: localVideos(capabilities), open: () => gate?.() };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

describe("the app's build", () => {
  test("lists the projects; a seek builds its chapter next, then the rest in order", async () => {
    const { rendered, built, open } = setup();
    expect(await built.videos.list()).toEqual([{ slug: "demo", title: "Demo" }]);
    await built.build.watch("demo");
    await settle();
    const first = await built.build.progress("demo");
    expect(first.chapters?.map((c) => c.start)).toEqual([0, 2, 4, 6]);
    await built.build.seek("demo", 4.5);
    open();
    const chapter = await built.videos.chapter("demo", 3);
    expect(new TextDecoder().decode(chapter.wav.slice(0, 4))).toBe("RIFF");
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
    await expect(built.videos.chapter("demo", 2)).rejects.toThrow(/not built/);
    const done = await built.build.progress("demo");
    expect(done.error).toBe("demo.ts:3:5: chapter 1 broke");
  });
});
