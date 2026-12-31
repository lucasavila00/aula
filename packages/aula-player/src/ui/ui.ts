// The loop of the UI (#1049): an event goes through `reduce`, the page shows the new state, and the
// edge does the effects. An effect with a result (`prepare`) sends a new event with the id of its
// pick, so the result of an old pick changes nothing.

import { createStore, type Store } from "@tanstack/store";

import { keepChoice } from "../settings.ts";
import { Writes } from "../writes.ts";
import type { UiEdge } from "./edge.ts";
import { render, type UiDom } from "./render.ts";
import { level, type UiEffect, reduce, setting, type UiEvent, type UiState } from "./state.ts";

export interface Ui {
  /** The state that shows: the one copy, which the side column reads too (src/pages/side.tsx). */
  readonly store: Store<UiState>;
  /** The state that shows now. */
  readonly state: UiState;
  /** Gives `event` to the state, shows the new state and does its effects. */
  send(event: UiEvent): void;
}

/** The UI on `dom`, from `state`: it shows `state` now. */
export function createUi(dom: UiDom, edge: UiEdge, state: UiState): Ui {
  const writes = new Writes();
  const store = createStore(state);
  /** Does `effect` of the state that shows through `edge`. */
  const run = (effect: UiEffect): void => {
    const shown = store.state;
    switch (effect.kind) {
      case "keep":
        keepChoice(edge.settings, effect.setting, shown.settings[effect.setting]);
        return;
      case "speed":
        edge.useSpeed(setting(shown, "speed"));
        return;
      case "mix":
        edge.useMix(setting(shown, "mix"));
        return;
      case "focus":
        edge.focus(effect.target);
        return;
      case "volume":
        edge.volume(level(shown));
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
      case "use voice":
        edge.useVoice(effect.voice);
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
      case "countdown": {
        const from = edge.now();
        // The clock gives the seconds: a browser runs the timers of a hidden tab late.
        const wait = (): void => {
          edge.after(1000, () => {
            if (store.state.autoplay.countdown?.id !== effect.id) return;
            ui.send({ type: "countdown", id: effect.id, passed: edge.now() - from });
            wait();
          });
        };
        wait();
        return;
      }
      case "choose":
        edge.choose(effect.name);
        return;
      case "blur":
        edge.blur();
        return;
      default:
        effect satisfies never;
    }
  };
  const ui: Ui = {
    store,
    get state() {
      return store.state;
    },
    send(event) {
      const { state: next, effects } = reduce(store.state, event);
      // The state first: the render can send an event at once (`showModal` moves the focus, and
      // the `focusin` of the player is an event), which must reduce from this state.
      store.setState(() => next);
      render(dom, store.state, writes);
      for (const effect of effects) run(effect);
    },
  };
  render(dom, state, writes);
  return ui;
}
