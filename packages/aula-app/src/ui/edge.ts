// The browser, behind one interface (#1049): the UI loop (ui.ts) does each effect of the state
// (state.ts) only through a `UiEdge`. Tests give a plain fake.

import type { Voice } from "@beff/aula-core";
import type { VoiceChoice } from "@beff/aula-project";

import type { SettingStore } from "../settings.ts";

/** The voice of the app: the player, the build and the downloads of the voices (app.ts). */
export interface VoiceEdge {
  /** Downloads and checks the files of `voice`. It rejects with what failed: the file and the
   * cause. */
  prepare(voice: Voice, signal: AbortSignal): Promise<void>;
  /** Stops the indicator of the load of a voice. */
  cancelLoad(): void;
  /** The player waits for the first sound of `voice` at its place; null: it waits no more. */
  expect(voice: Voice | null): void;
  /** The build makes the video again with `choice`, from the place that plays. */
  useVoice(choice: VoiceChoice): void;
}

export interface UiEdge extends VoiceEdge {
  /** The store of the kept settings: the page's `localStorage`. */
  settings: SettingStore;
  /** Gives the focus to `element`. */
  focus(element: HTMLElement): void;
  /** Calls `then` after `ms` milliseconds: the time of a toast. */
  after(ms: number, then: () => void): void;
}

/** The edge of the page: `settings` is its `localStorage`, the timers are the ones of `window`, and
 * `voice` is the app's. */
export function browserEdge(settings: SettingStore, window: Pick<Window, "setTimeout">, voice: VoiceEdge): UiEdge {
  return {
    settings,
    focus: (element) => {
      element.focus();
    },
    after: (ms, then) => {
      window.setTimeout(then, ms);
    },
    prepare: (spoken, signal) => voice.prepare(spoken, signal),
    cancelLoad: () => {
      voice.cancelLoad();
    },
    expect: (spoken) => {
      voice.expect(spoken);
    },
    useVoice: (choice) => {
      voice.useVoice(choice);
    },
  };
}
