// The loop of the UI (#1049): an event goes through `reduce`, the page shows the new state, and the
// edge does the effects. An effect with a result (`prepare`) sends a new event with the id of its
// pick, so the result of an old pick changes nothing.

import { attempt } from "@beff/aula-video/pool";

import { SETTINGS, writeSetting } from "../settings.ts";
import { Writes } from "../writes.ts";
import type { UiEdge } from "./edge.ts";
import { render, type UiDom } from "./render.ts";
import { type Effect, keptNarrator, reduce, type UiEvent, type UiState } from "./state.ts";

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
        else if (effect.setting === "captionWords")
          writeSetting(edge.settings, SETTINGS.captionWords, { on: shown.captionWords });
        else if (effect.setting === "speed") writeSetting(edge.settings, SETTINGS.speed, { speed: shown.speed });
        else writeSetting(edge.settings, SETTINGS.narrator, keptNarrator(shown));
        return;
      case "speed":
        edge.useSpeed(shown.speed);
        return;
      case "focus":
        edge.focus(effect.target);
        return;
      case "volume":
        edge.volume(effect.level);
        return;
      case "fullscreen":
        // At the start of full screen, a phone held upright is asked to turn (fill-screen.ts).
        void edge.fullscreen().then((turn) => {
          if (turn) ui.send({ type: "lock failed" });
        });
        return;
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
      case "toast timer":
        edge.after(effect.ms, () => {
          ui.send({ type: "toast expired", id: effect.id });
        });
        return;
      case "toggle":
        edge.toggle();
        return;
      case "jump":
        edge.jump(effect.seconds);
        return;
      case "awake timer":
        edge.after(effect.ms, () => {
          ui.send({ type: "awake end", at: edge.now() });
        });
        return;
      case "blur":
        edge.blur();
        return;
      default:
        effect satisfies never;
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
