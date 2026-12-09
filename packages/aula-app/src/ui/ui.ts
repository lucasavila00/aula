// The loop of the UI (#1049): an event goes through `reduce`, the page shows the new state, and the
// edge does the effects.

import { SETTINGS, writeSetting } from "../settings.ts";
import { Writes } from "../writes.ts";
import type { UiEdge } from "./edge.ts";
import { render, type UiDom } from "./render.ts";
import { type Effect, reduce, type UiEvent, type UiState } from "./state.ts";

export interface Ui {
  /** The state that shows. */
  readonly state: UiState;
  /** Gives `event` to the state, shows the new state and does its effects. */
  send(event: UiEvent): void;
}

/** Does `effect` of `state` through `edge`. */
function run(edge: UiEdge, state: UiState, effect: Effect): void {
  switch (effect.kind) {
    case "keep":
      writeSetting(edge.settings, SETTINGS[effect.setting], state[effect.setting]);
      return;
    case "focus":
      edge.focus(effect.target);
      return;
    case "volume":
      edge.volume(effect.level);
      return;
    case "fullscreen":
      edge.fullscreen();
      return;
    case "voices":
      edge.voices();
      return;
    default:
      effect satisfies never;
  }
}

/** The UI on `dom`, from `state`: it shows `state` now. */
export function createUi(dom: UiDom, edge: UiEdge, state: UiState): Ui {
  const writes = new Writes();
  let shown = state;
  render(dom, shown, writes);
  return {
    get state() {
      return shown;
    },
    send(event) {
      const { state: next, effects } = reduce(shown, event);
      shown = next;
      render(dom, shown, writes);
      for (const effect of effects) run(edge, shown, effect);
    },
  };
}
