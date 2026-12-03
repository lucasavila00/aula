import { Capabilities } from "@beff/diy";
import type { ScriptCue } from "@beff/aula-narration";
import type { Diagnostic } from "@beff/aula/text";
import { describe, expect, test } from "vitest";

import type { BuildState, VoiceCapability } from "./video-types.ts";
import { localVideos, type WorkspaceCapability } from "./videos.ts";
import type { LocalProject } from "./workspace.ts";

const cue = (text: string, kind: ScriptCue["kind"]): ScriptCue => ({
  text,
  words: text.split(" "),
  kind,
  leadIn: 0,
  pause: 0,
  speed: 1,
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

/** A build over two fake projects ("demo", and "other" in the section "Extras") and a fake narrator. `rendered` records
 * each draw: the chapter and its cue count. The narrator speaks each cue in 1 s, and "Two." in
 * 40 s; it waits on a held text until the test releases it. */
function setup(options: { fail?: number; wait?: number } = {}) {
  const rendered: [number, number][] = [];
  const spoken: string[] = [];
  /** Each chapter's picture: a test edits it. */
  const pictures: string[] = [];
  const script: ScriptCue[][] = SCRIPT.map((c) => [...c]);
  const project = (name: string, cues: () => ScriptCue[][], section?: string): LocalProject => ({
    name,
    title: name,
    ...(section === undefined ? {} : { section }),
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
  const projects = [project("demo", () => script), project("other", () => [[cue("Other.", "title")]], "Extras")];
  const held = new Map<string, Promise<void>>();
  const releases = new Map<string, () => void>();
  /** The listener of the steps of the model's download. */
  let step: (status: string) => void = quiet;
  /** The count of the loads of the workspace's projects. */
  const loads = { count: 0 };
  const capabilities = Capabilities.create<VoiceCapability | WorkspaceCapability>({
    workspace: {
      projects: () => {
        loads.count++;
        return Promise.resolve({ _tag: "Right", right: projects });
      },
    },
    voice: {
      time: (words) => Promise.resolve({ samples: CLOCK[words.join(" ")] ?? 10, sampleRate: 10, words: null }),
      speak: async (words) => {
        const text = words.join(" ");
        await held.get(text);
        spoken.push(text);
        const seconds = text === "Two." ? 40 : 1;
        return {
          samples: new Float32Array(10 * seconds).fill(0.1),
          sampleRate: 10,
          words: words.map((word) => ({ text: word, start: 0, end: 1 })),
        };
      },
      onDownload: (changed) => {
        step = changed;
      },
    },
  });
  const built = localVideos(capabilities);
  /** The last state of each watched video. */
  const states = new Map<string, BuildState>();
  return {
    loads,
    rendered,
    spoken,
    pictures,
    script,
    built,
    /** The narrator posts the step `status` of its download. */
    step: (status: string): void => {
      step(status);
    },
    /** Watches `name`; its states go to `state(name)`. */
    watch: (name: string): void => {
      built.build.watch(name, { changed: (state) => states.set(name, state) });
    },
    /** The viewer seeks `name` to video second `at`. */
    seek: (name: string, at: number): void => {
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
  test("lists the projects, each with its section; a seek builds its chapter next, then the rest in order", async () => {
    const { rendered, built, watch, seek, state, hold, release } = setup();
    hold("Title.");
    expect(await built.build.list()).toEqual({
      _tag: "Right",
      right: [
        { name: "demo", title: "demo" },
        { name: "other", title: "other", section: "Extras" },
      ],
    });
    watch("demo");
    await settle();
    expect(state("demo").timeline.map((c) => c.start)).toEqual([0, 2, 8, 48]);
    seek("demo", 8.5);
    release("Title.");
    await settle();
    // The samples of the narration, at its rate: no WAV file.
    expect(state("demo").chapters[3]).toMatchObject({ rate: 10, revision: 0 });
    expect(state("demo").chapters[3]?.samples).toBeInstanceOf(Float32Array);
    // Each chapter is drawn once, when it is complete.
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

  test("the projects load one time for each change of the files: a list, then an edit", async () => {
    const { loads, built, watch, seek } = setup();
    await built.build.list();
    watch("demo");
    await settle();
    expect(loads.count).toBe(1);
    // A watch of another video and a watch again: the kept projects.
    watch("other");
    watch("demo");
    seek("demo", 3);
    await settle();
    expect(loads.count).toBe(1);
    built.refresh(0);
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

  test("the status line: the build's step, with the model's download or the cue inside it", async () => {
    const { watch, state, hold, release, step } = setup();
    hold("Title.");
    hold("A one.");
    watch("demo");
    await settle();
    expect(state("demo").status).toBe("Narrating chapter 1 of 4: cue 1 of 1");
    step("downloading the narrator, 12 of 34 MB");
    expect(state("demo").status).toBe("Narrating chapter 1 of 4: downloading the narrator, 12 of 34 MB");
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

  test("a chapter is published once, when all its cues are narrated", async () => {
    const { rendered, watch, state, hold, release } = setup();
    hold("A two.");
    watch("demo");
    await settle();
    const half = state("demo");
    expect(half.timeline[1]).toEqual({ title: "One", start: 1, complete: false });
    expect(half.chapters[1]).toBeUndefined();
    // Until it is built, a chapter's length is the narrator's clock.
    expect(half.timeline.map((c) => c.start)).toEqual([0, 1, 7, 47]);
    expect(half.ready).toEqual([[0, 1]]);
    release("A two.");
    await settle();
    expect(rendered).toEqual([
      [0, 1],
      [1, 3],
      [2, 1],
      [3, 3],
    ]);
    const done = state("demo");
    expect(done.building).toBe(false);
    expect(done.chapters.map((c) => c?.revision)).toEqual([0, 0, 0, 0]);
    expect(done.timeline.map((c) => c.start)).toEqual([0, 1, 4, 44]);
    expect(done.timeline[1]?.complete).toBe(true);
  });

  test("an edit while a chapter is narrated: the chapter is published once, with the edit", async () => {
    const { built, watch, state, script, spoken, hold, release } = setup();
    hold("A one.");
    watch("demo");
    await settle();
    expect(state("demo").chapters[1]).toBeUndefined();
    (script[1] ?? [])[2] = cue("A three.", "paragraph");
    built.refresh(0);
    release("A one.");
    await settle();
    const done = state("demo");
    expect(done.building).toBe(false);
    expect(done.chapters.map((c) => c?.revision)).toEqual([0, 0, 0, 0]);
    expect(spoken).toContain("A three.");
    expect(spoken).not.toContain("A two.");
    expect(done.chapters[1]?.samples.length).toBe(30);
  });

  test("an edit of a picture of a complete chapter: only that chapter is replaced, with a new revision", async () => {
    const { rendered, pictures, built, watch, state } = setup();
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    rendered.length = 0;
    pictures[2] = "edited";
    built.refresh(0);
    await settle();
    const after = state("demo");
    expect(after.building).toBe(false);
    // Every cue is narrated again, and every chapter is drawn again.
    expect(rendered).toEqual([
      [0, 1],
      [1, 3],
      [2, 1],
      [3, 3],
    ]);
    expect(after.chapters.map((c) => c?.revision)).toEqual([0, 0, 1, 0]);
    expect(after.chapters.map((c, i) => c === before[i])).toEqual([true, true, false, true]);
  });

  test("an edit that changes nothing narrates again and publishes nothing", async () => {
    const { built, watch, state, spoken } = setup();
    watch("demo");
    await settle();
    const before = state("demo").chapters;
    spoken.length = 0;
    built.refresh(0);
    await settle();
    const after = state("demo");
    expect(after.building).toBe(false);
    expect(spoken).toHaveLength(8);
    expect(after.chapters.map((c, i) => c === before[i])).toEqual([true, true, true, true]);
  });

  test("an edit narrates every chapter of the watched video again, and only that video", async () => {
    const { built, watch, state, spoken, script } = setup();
    watch("other");
    await settle();
    watch("demo");
    await settle();
    expect(spoken).toEqual(["Other.", "Title.", "One.", "A one.", "A two.", "Two.", "Three.", "B one.", "B two."]);
    spoken.length = 0;
    (script[1] ?? [])[2] = cue("A three.", "paragraph");
    built.refresh(0);
    await settle();
    // The build keeps no speech: every cue is spoken again, the title card too. The other video
    // is narrated again when it is watched.
    expect(spoken).toEqual(["Title.", "One.", "A one.", "A three.", "Two.", "Three.", "B one.", "B two."]);
    // Only the edited chapter is replaced: the speech of the others is the same.
    expect(state("demo").chapters.map((c) => c?.revision)).toEqual([0, 1, 0, 0]);
    expect(state("demo").building).toBe(false);
  });

  test("an edit after playback with no seek narrates from the chapter at the player's position", async () => {
    const { rendered, built, watch, state } = setup();
    watch("demo");
    await settle();
    expect(state("demo").timeline.map((c) => c.start)).toEqual([0, 1, 4, 44]);
    rendered.length = 0;
    // The video played from the start to second 45, in chapter 3. No seek came.
    built.refresh(45);
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([3, 0, 1, 2]);
    expect(state("demo").building).toBe(false);
  });

  test("an edit after a seek and more playback narrates from the player's position, not from the seek", async () => {
    const { rendered, built, watch, seek, state } = setup();
    watch("demo");
    await settle();
    // A seek into chapter 1. Then the video played on, into chapter 2.
    seek("demo", 1.5);
    rendered.length = 0;
    built.refresh(10);
    await settle();
    expect(rendered.map(([index]) => index)).toEqual([2, 3, 0, 1]);
    expect(state("demo").building).toBe(false);
  });

  test("an edit during a pass starts the next pass at the player's position", async () => {
    const { rendered, built, watch, state, hold, release } = setup();
    hold("Title.");
    watch("demo");
    await settle();
    // The clock gives the starts 0, 2, 8 and 48: second 9 is in chapter 2.
    built.refresh(9);
    release("Title.");
    await settle();
    // The first pass ends chapter 0: its last cue was with the narrator. The next pass starts at
    // chapter 2.
    expect(rendered.map(([index]) => index)).toEqual([0, 2, 3, 0, 1]);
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
