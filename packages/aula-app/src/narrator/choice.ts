// The narrator setting of the page: the narrators of options.ts that this browser and this build
// can run, the one that the person chose, and the state of each (what it needs, its loading,
// ready).
//
// The page keeps the choice (`KeptChoice`, the browser's storage). With no kept choice, or a
// kept choice that does not run here, the narrator is the first one that runs here. The page
// makes the chosen narrator when it opens, and a new one at the choice: a narrator in the browser
// starts its worker when it is made (options.ts), so its download runs while the page loads and
// builds the project, not after the person presses play. The page gives each narrator that it
// makes, and the choice, to the build worker (`NarratorBuild`): the build worker speaks with the
// narrator (src/build/narrators.ts) and gives back the state of each narrator for the setting.

import { stepSentence } from "@beff/aula-narration";

import type { MadeNarrator, NarratorOption } from "./options.ts";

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

/** The state of a narrator in the build worker: its step ("" when there is none) and whether it
 * spoke. */
export interface NarratorState {
  step: string;
  ready: boolean;
}

/** The build worker's side of the narrators. */
export interface NarratorBuild {
  /** Gives the build a narrator that the page made, by the key of its option. */
  add(key: string, made: MadeNarrator): void;
  /** The chosen narrator: the key of an option that the page gave, or null when no narrator runs
   * here, with `note`, the reason. A build reads it at the start of each pass. */
  choose(key: string | null, note: string): void;
  /** Calls `changed` after each change of the state of a narrator that the page gave. */
  onState(changed: (key: string, state: NarratorState) => void): void;
}

/** The narrators that the setting can change. */
export interface NarratorChoice {
  /** Calls `show` with the setting now (after the check of what runs here) and after each change. */
  panel(show: (panel: NarratorPanel) => void): void;
  /** Chooses the option `key` and keeps it. False when it is the chosen one already, or when it
   * does not run here. */
  choose(key: string): Promise<boolean>;
}

/** The setting over `options` (best first), whose narrators speak in `build`. */
export function narratorChoice<Env>(
  options: readonly NarratorOption<Env>[],
  env: Env,
  kept: KeptChoice,
  build: NarratorBuild,
): NarratorChoice {
  /** The options that run here, and the reasons of the others. */
  const checked = Promise.all(options.map(async (option) => ({ option, reason: await option.available(env) })));
  const usable = checked.then((all) => all.flatMap(({ option, reason }) => (reason === null ? [option] : [])));
  let chosen: string | null = null;
  const made = new Set<string>();
  const states = new Map<string, NarratorState>();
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
    const now = states.get(option.key);
    if (now !== undefined && now.step !== "") return stepSentence(now.step);
    return now?.ready === true ? "Ready." : option.size;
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
  build.onState((key, now) => {
    states.set(key, now);
    changed();
  });

  /** Makes the narrator of `option` one time, and gives it to the build. */
  const make = (option: NarratorOption<Env>): void => {
    if (made.has(option.key)) return;
    made.add(option.key);
    build.add(option.key, option.make(env));
  };

  // The chosen narrator starts to load now, with the page.
  // A choice of the person before this point made and gave its own narrator.
  void pick().then(async (option) => {
    if (!option) build.choose(null, (await panel()).note);
    else if (chosen === option.key && !made.has(option.key)) {
      make(option);
      build.choose(option.key, "");
    }
  });

  return {
    panel: (listener) => {
      show = listener;
      changed();
    },
    choose: async (key) => {
      const runs = await usable;
      const current = await pick();
      const option = runs.find((o) => o.key === key);
      if (key === current?.key || !option) return false;
      chosen = key;
      kept.set(key);
      make(option);
      build.choose(key, "");
      changed();
      return true;
    },
  };
}
