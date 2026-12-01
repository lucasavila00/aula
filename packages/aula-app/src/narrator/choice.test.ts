import type { Narrator } from "@beff/aula-narration";
import { describe, expect, test } from "vitest";

import { buildNarrators } from "../build/narrators.ts";
import { type NarratorPanel, type NarratorState, narratorChoice } from "./choice.ts";
import type { NarratorOption } from "./options.ts";

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** A timer that never runs: no step is slow. */
const NO_TIMER = { after: () => quiet };

/** The narrators of the options, by their ids: the build worker opens them. */
const NARRATORS = new Map<string, Narrator>();

/** A narrator option that runs when `runs`, with a narrator that speaks silence. `made` counts
 * the narrators that it makes; `status` sends a step. */
function option(key: string, runs: boolean) {
  const counts = { made: 0 };
  let status: (step: string) => void = quiet;
  const id = `${key}-voice`;
  NARRATORS.set(id, {
    id,
    speak: () => Promise.resolve({ samples: new Float32Array(1), sampleRate: 10, words: [] }),
    time: () => Promise.resolve({ samples: 1, sampleRate: 10, words: [] }),
    onStatus: (changed) => {
      status = changed;
    },
  });
  const made: NarratorOption<null> = {
    key,
    label: `The ${key}`,
    size: `${key} needs 1 MB`,
    available: () => Promise.resolve(runs ? null : "needs a thing"),
    make: () => {
      counts.made++;
      return { id, link: { kind: "server" } };
    },
  };
  return { option: made, counts, status: (step: string) => status(step) };
}

/** The setting of the page over `options`, and the narrators of the build worker, connected as
 * the app connects them (with no messages between them). The build's side gives the chosen
 * narrator and its steps. */
function setting(options: NarratorOption<null>[], kept: { get(): string | null; set(key: string): void }) {
  let changed: (key: string, state: NarratorState) => void = quiet;
  const build = buildNarrators({
    open: ({ id }) => {
      const narrator = NARRATORS.get(id);
      if (!narrator) throw new Error(`no narrator ${id}`);
      return narrator;
    },
    timer: NO_TIMER,
    changed: (key, state) => {
      changed(key, state);
    },
  });
  const choice = narratorChoice(options, null, kept, {
    add: (key, made) => {
      build.add(key, made);
    },
    choose: (key, note) => {
      build.choose(key, note);
    },
    onState: (listener) => {
      changed = listener;
    },
  });
  return {
    ...choice,
    current: () => build.current(),
    onStatus: (listener: (step: string) => void) => build.onStatus(listener),
  };
}

/** A kept choice in memory. */
function memory(value: string | null = null) {
  const kept = { value };
  return {
    kept,
    store: {
      get: () => kept.value,
      set: (key: string) => {
        kept.value = key;
      },
    },
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

/** The last panel that the setting showed. */
function watch(choice: ReturnType<typeof setting>): () => NarratorPanel {
  let last: NarratorPanel | null = null;
  choice.panel((panel) => {
    last = panel;
  });
  return () => {
    if (!last) throw new Error("no panel yet");
    return last;
  };
}

describe("the narrator setting", () => {
  test("lists the narrators that run here; the default is the first of them, and it is not kept", async () => {
    const off = option("off", false);
    const first = option("first", true);
    const second = option("second", true);
    const { kept, store } = memory();
    const choice = setting([off.option, first.option, second.option], store);
    const panel = watch(choice);
    expect((await choice.current()).id).toBe("first-voice");
    await settle();
    expect(panel()).toEqual({
      rows: [
        { key: "first", label: "The first", state: "first needs 1 MB", chosen: true },
        { key: "second", label: "The second", state: "second needs 1 MB", chosen: false },
      ],
      note: "",
    });
    expect(kept.value).toBeNull();
    // A narrator that the person does not choose is not made.
    expect(second.counts.made).toBe(0);
  });

  test("the chosen narrator is made when the page opens, and a new one at the choice, so that each starts to load", async () => {
    const first = option("first", true);
    const second = option("second", true);
    const choice = setting([first.option, second.option], memory().store);
    await settle();
    // Before the page asks for a speech.
    expect(first.counts.made).toBe(1);
    expect(second.counts.made).toBe(0);
    expect(await choice.choose("second")).toBe(true);
    expect(second.counts.made).toBe(1);
    // The page asks for the narrator: it is the one made at the choice.
    expect((await choice.current()).id).toBe("second-voice");
    expect(second.counts.made).toBe(1);
  });

  test("a choice is kept, and a kept choice is the narrator of the next visit", async () => {
    const first = option("first", true);
    const second = option("second", true);
    const { kept, store } = memory();
    const choice = setting([first.option, second.option], store);
    expect(await choice.choose("second")).toBe(true);
    expect(await choice.choose("second")).toBe(false);
    expect(kept.value).toBe("second");
    expect((await choice.current()).id).toBe("second-voice");
    const next = setting([first.option, second.option], store);
    expect((await next.current()).id).toBe("second-voice");
  });

  test("a kept choice that does not run here gives the default; a narrator that does not run cannot be chosen", async () => {
    const off = option("off", false);
    const on = option("on", true);
    const choice = setting([off.option, on.option], memory("off").store);
    expect((await choice.current()).id).toBe("on-voice");
    expect(await choice.choose("off")).toBe(false);
  });

  test("a kept choice of a removed narrator gives the default", async () => {
    const first = option("first", true);
    const second = option("second", true);
    const { kept, store } = memory("a-removed-narrator");
    const choice = setting([first.option, second.option], store);
    const panel = watch(choice);
    expect((await choice.current()).id).toBe("first-voice");
    await settle();
    expect(panel().rows.map((row) => row.chosen)).toEqual([true, false]);
    expect(panel().note).toBe("");
    // The page keeps the old key until the person chooses.
    expect(kept.value).toBe("a-removed-narrator");
  });

  test("each narrator shows its step, then Ready. after its first speech; the build sees the steps of the chosen one", async () => {
    const first = option("first", true);
    const second = option("second", true);
    const choice = setting([first.option, second.option], memory().store);
    const panel = watch(choice);
    const steps: string[] = [];
    choice.onStatus((step) => steps.push(step));
    const narrator = await choice.current();
    first.status("downloading the narrator, 12 of 29 MB");
    await settle();
    expect(panel().rows[0]?.state).toBe("Downloading the narrator, 12 of 29 MB…");
    first.status("");
    await narrator.speak("Hello.", 1);
    await settle();
    expect(panel().rows[0]?.state).toBe("Ready.");
    // The step of the chosen narrator at the choice (none yet), then each change.
    expect(steps).toEqual(["", "downloading the narrator, 12 of 29 MB", ""]);
    // The same narrator again: made one time.
    await choice.current();
    expect(first.counts.made).toBe(1);
  });

  test("with no narrator that runs here, the speech fails with what each one needs", async () => {
    const off = option("off", false);
    const choice = setting([off.option], memory().store);
    const panel = watch(choice);
    const narrator = await choice.current();
    await expect(narrator.speak("Hello.", 1)).rejects.toThrow("No narrator runs here: The off needs a thing.");
    await settle();
    expect(panel().rows).toEqual([]);
  });
});
