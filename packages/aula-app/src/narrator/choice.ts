// The narrator setting: the narrators of options.ts that this browser and this build can run,
// the one that the person chose, and the state of each (what it needs, its loading, ready).
//
// The page keeps the choice (`KeptChoice`, the browser's storage). With no kept choice, or a
// kept choice that does not run here, the narrator is the first one that runs here. The build
// reads the chosen narrator at the start of each pass, so a new choice takes effect after the
// current cue, when the app refreshes the build. The page makes the chosen narrator when it
// opens, and a new one at the choice: a narrator starts to load its model when it is made
// (options.ts), so its download runs while the page loads and builds the project, not after the
// person presses play. Nothing is kept between visits. The stored speech is keyed by `Narrator.id`:
// a cue is narrated again only when the chosen narrator has not spoken it.

import { type Narrator, type Speech, type StepTimer, stepSentence, watchSteps } from "@beff/aula-narration";

import type { ChosenNarrator } from "@beff/aula-project";
import type { NarratorOption } from "./options.ts";

/** The choice that the page keeps between visits: the key of an option. */
export interface KeptChoice {
  get(): string | null;
  set(key: string): void;
}

/** One narrator in the setting. */
interface NarratorRow {
  key: string;
  label: string;
  /** What it needs (`NarratorOption.size`), its current step as a sentence, or "Ready." after a
   * speech. */
  state: string;
  chosen: boolean;
}

/** What the setting shows. */
export interface NarratorPanel {
  rows: NarratorRow[];
  /** One short line when no narrator runs here; "" when there is nothing to say. */
  note: string;
}

/** The narrators that the setting can change. */
export interface NarratorChoice extends ChosenNarrator {
  /** Calls `show` with the setting now (after the check of what runs here) and after each change. */
  panel(show: (panel: NarratorPanel) => void): void;
  /** Chooses the option `key` and keeps it. False when it is the chosen one already, or when it
   * does not run here. */
  choose(key: string): Promise<boolean>;
}

/** A status listener that ignores the status. */
const quiet = (): void => undefined;

/** The setting over `options` (best first). `timer` tells when a step takes longer than usual
 * (@beff/aula-narration's steps.ts). */
export function narratorChoice<Env>(
  options: readonly NarratorOption<Env>[],
  env: Env,
  kept: KeptChoice,
  timer: StepTimer,
): NarratorChoice {
  /** The options that run here, and the reasons of the others. */
  const checked = Promise.all(options.map(async (option) => ({ option, reason: await option.available(env) })));
  const usable = checked.then((all) => all.flatMap(({ option, reason }) => (reason === null ? [option] : [])));
  let chosen: string | null = null;
  const made = new Map<string, Narrator>();
  const steps = new Map<string, string>();
  const ready = new Set<string>();
  let status: (status: string) => void = quiet;
  let show: ((panel: NarratorPanel) => void) | null = null;

  const pick = async (): Promise<NarratorOption<Env> | null> => {
    const runs = await usable;
    if (chosen === null) {
      const wanted = kept.get();
      chosen = (runs.find((option) => option.key === wanted) ?? runs[0])?.key ?? null;
    }
    return runs.find((option) => option.key === chosen) ?? null;
  };

  /** What the setting says of `option`: its step, "Ready." after a speech, or what it needs. */
  const state = (option: NarratorOption<Env>): string => {
    const step = steps.get(option.key) ?? "";
    if (step !== "") return stepSentence(step);
    return ready.has(option.key) ? "Ready." : option.size;
  };
  const panel = async (): Promise<NarratorPanel> => {
    const all = await checked;
    const current = await pick();
    const rows = all.flatMap(({ option, reason }) =>
      reason === null
        ? [{ key: option.key, label: option.label, state: state(option), chosen: option.key === current?.key }]
        : [],
    );
    const none = `No narrator runs here: ${all.map(({ option, reason }) => `${option.label} ${reason ?? ""}`).join("; ")}.`;
    return { rows, note: current === null ? none : "" };
  };
  const changed = (): void => {
    const to = show;
    if (to) void panel().then(to);
  };

  /** The narrator of `option`: made once, with its state kept for the setting. */
  const narrator = (option: NarratorOption<Env>): Narrator => {
    const known = made.get(option.key);
    if (known) return known;
    const inner = option.make(env);
    const watched = watchSteps(inner, timer, (step) => {
      steps.set(option.key, step);
      if (option.key === chosen) status(step);
      changed();
    });
    const speak = async (text: string, speed: number): Promise<Speech> => {
      const speech = await watched(text, speed);
      if (!ready.has(option.key)) {
        ready.add(option.key);
        changed();
      }
      return speech;
    };
    const outer: Narrator = {
      id: inner.id,
      speak,
      time: (text, speed) => inner.time(text, speed),
      onStatus: quiet,
    };
    made.set(option.key, outer);
    return outer;
  };

  // The chosen narrator starts to load now, with the page.
  void pick().then((option) => option && narrator(option));

  return {
    current: async () => {
      const option = await pick();
      if (option) return narrator(option);
      const { note } = await panel();
      return {
        id: "none",
        speak: () => Promise.reject(new Error(note)),
        time: () => Promise.reject(new Error(note)),
        onStatus: quiet,
      };
    },
    onStatus: (listener) => {
      status = listener;
    },
    panel: (listener) => {
      show = listener;
      changed();
    },
    choose: async (key) => {
      const runs = await usable;
      const current = await pick();
      if (key === current?.key || !runs.some((option) => option.key === key)) return false;
      chosen = key;
      kept.set(key);
      const option = runs.find((o) => o.key === key);
      if (option) narrator(option);
      status(steps.get(key) ?? "");
      changed();
      return true;
    },
  };
}
