import type { Narrator } from "@beff/aula-narration";
import { describe, expect, test } from "vitest";

import { type NarratorPanel, narratorChoice } from "./choice.ts";
import type { NarratorOption } from "./options.ts";

/** The browser of the tests: the options do not use it. */
const ENV = null;

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** A timer that never runs: no step is slow. */
const NO_TIMER = { after: () => quiet };

/** A narrator option that runs when `runs`, with a narrator that speaks silence. `made` counts
 * the narrators that it makes; `status` sends a step. */
function option(key: string, runs: boolean) {
  const counts = { made: 0 };
  let status: (step: string) => void = quiet;
  const narrator: Narrator = {
    id: `${key}-voice`,
    speak: () => Promise.resolve({ samples: new Float32Array(1), sampleRate: 10, words: [] }),
    time: () => Promise.resolve({ samples: 1, sampleRate: 10, words: [] }),
    onStatus: (changed) => {
      status = changed;
    },
  };
  const made: NarratorOption<null> = {
    key,
    label: `The ${key}`,
    size: `${key} needs 1 MB`,
    available: () => Promise.resolve(runs ? null : "needs a thing"),
    make: () => {
      counts.made++;
      return narrator;
    },
  };
  return { option: made, counts, status: (step: string) => status(step) };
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
function watch(choice: ReturnType<typeof narratorChoice>): () => NarratorPanel {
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
    const choice = narratorChoice([off.option, first.option, second.option], ENV, store, NO_TIMER);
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
    const choice = narratorChoice([first.option, second.option], ENV, memory().store, NO_TIMER);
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
    const choice = narratorChoice([first.option, second.option], ENV, store, NO_TIMER);
    expect(await choice.choose("second")).toBe(true);
    expect(await choice.choose("second")).toBe(false);
    expect(kept.value).toBe("second");
    expect((await choice.current()).id).toBe("second-voice");
    const next = narratorChoice([first.option, second.option], ENV, store, NO_TIMER);
    expect((await next.current()).id).toBe("second-voice");
  });

  test("a kept choice that does not run here gives the default; a narrator that does not run cannot be chosen", async () => {
    const off = option("off", false);
    const on = option("on", true);
    const choice = narratorChoice([off.option, on.option], ENV, memory("off").store, NO_TIMER);
    expect((await choice.current()).id).toBe("on-voice");
    expect(await choice.choose("off")).toBe(false);
  });

  test("a kept choice of a removed narrator gives the default", async () => {
    const first = option("first", true);
    const second = option("second", true);
    const { kept, store } = memory("a-removed-narrator");
    const choice = narratorChoice([first.option, second.option], ENV, store, NO_TIMER);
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
    const choice = narratorChoice([first.option, second.option], ENV, memory().store, NO_TIMER);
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
    expect(steps).toEqual(["downloading the narrator, 12 of 29 MB", ""]);
    // The same narrator again: made one time.
    await choice.current();
    expect(first.counts.made).toBe(1);
  });

  test("with no narrator that runs here, the speech fails with what each one needs", async () => {
    const off = option("off", false);
    const choice = narratorChoice([off.option], ENV, memory().store, NO_TIMER);
    const panel = watch(choice);
    const narrator = await choice.current();
    await expect(narrator.speak("Hello.", 1)).rejects.toThrow("No narrator runs here: The off needs a thing.");
    await settle();
    expect(panel().rows).toEqual([]);
  });
});
