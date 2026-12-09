// The loop of the UI (#1049): an event goes through `reduce`, the page shows the new state, and the
// edge does the effects. An effect with a result (`prepare`) sends a new event with the id of its
// pick, so the result of an old pick changes nothing.

import { attempt } from "@beff/aula-project/pool";

import { SETTINGS, writeSetting } from "../settings.ts";
import { Writes } from "../writes.ts";
import type { UiEdge } from "./edge.ts";
import { render, type UiDom } from "./render.ts";
import { type Effect, keptNarrator, reduce, type UiEvent, type UiState } from "./state.ts";

/** How long the toast shows. */
export const TOAST_MS = 8000;

export interface Ui {
  /** The state that shows. */
  readonly state: UiState;
  /** Gives `event` to the state, shows the new state and does its effects. */
  send(event: UiEvent): void;
}

/** The UI on `dom`, from `state`: it shows `state` now. */
export function createUi(dom: UiDom, edge: UiEdge, state: UiState): Ui {
  const writes = new Writes();
  let shown = state;
  /** The download of the pick that loads: an effect `cancel load` stops it. */
  let download: AbortController | null = null;
  /** Does `effect` of the state that shows through `edge`. */
  const run = (effect: Effect): void => {
    switch (effect.kind) {
      case "keep":
        if (effect.setting === "captions") writeSetting(edge.settings, SETTINGS.captions, shown.captions);
        else writeSetting(edge.settings, SETTINGS.narrator, keptNarrator(shown));
        return;
      case "focus": {
        const target =
          effect.target === "settings" ? dom.settings : dom.voiceList.querySelector<HTMLElement>("[aria-current=true]");
        if (target === null) throw new Error("the dialog of the voices shows no voice of the setting");
        edge.focus(target);
        return;
      }
      case "expect":
        edge.expect(effect.voice);
        return;
      case "prepare": {
        const { id } = effect;
        download = new AbortController();
        void attempt(edge.prepare(effect.voice, download.signal)).then((result) => {
          ui.send(
            result._tag === "Right"
              ? { type: "prepared", id }
              : { type: "prepare failed", id, message: result.left.message },
          );
        });
        return;
      }
      case "cancel load":
        download?.abort();
        download = null;
        edge.cancelLoad();
        return;
      case "use voice":
        edge.useVoice(effect.choice);
        return;
      default:
        edge.after(TOAST_MS, () => {
          ui.send({ type: "toast expired", id: effect.id });
        });
    }
  };
  const ui: Ui = {
    get state() {
      return shown;
    },
    send(event) {
      const { state: next, effects } = reduce(shown, event);
      shown = next;
      render(dom, shown, writes);
      for (const effect of effects) run(effect);
    },
  };
  render(dom, shown, writes);
  return ui;
}
