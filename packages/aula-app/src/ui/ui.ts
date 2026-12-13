// The loop of the UI (#1049): an event goes through `reduce`, the page shows the new state, and the
// edge does the effects. An effect with a result (`prepare`) sends a new event with the id of its
// pick, so the result of an old pick changes nothing.

import { createStore, type Store } from "@tanstack/store";

import { attempt } from "@beff/aula-video/pool";

import { keepChoice } from "../settings.ts";
import { uiStrings, type UiStrings } from "@beff/aula-video";
import { Writes } from "../writes.ts";
import type { UiEdge } from "./edge.ts";
import { render, type UiDom } from "./render.ts";
import { type Effect, reduce, setting, tuning, type UiEvent, type UiState } from "./state.ts";

export interface Ui {
  /** The state that shows: the one copy, which the side column reads too (src/pages/side.tsx). */
  readonly store: Store<UiState>;
  /** The state that shows now. */
  readonly state: UiState;
  /** Gives `event` to the state, shows the new state and does its effects. */
  send(event: UiEvent): void;
}

/** The UI on `dom`, from `state`: it shows `state` now. */
export function createUi(dom: UiDom, edge: UiEdge, state: UiState, strings: UiStrings = uiStrings("en")): Ui {
  const writes = new Writes();
  const store = createStore(state);
  /** The download of the pick that loads: an effect `cancel load` stops it. */
  let download: AbortController | null | undefined = null;
  /** Does `effect` of the state that shows through `edge`. */
  const run = (effect: Effect): void => {
    const shown = store.state;
    switch (effect.kind) {
      case "keep":
        keepChoice(edge.settings, effect.setting, shown.settings[effect.setting]);
        return;
      case "speed":
        edge.useSpeed(setting(shown, "speed"));
        return;
      case "tune":
        edge.useTuning(tuning(shown));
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
      case "crash":
        edge.crash(effect.message);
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
    store,
    get state() {
      return store.state;
    },
    send(event) {
      const { state: next, effects } = reduce(store.state, event);
      // The state first: the render can send an event at once (`showModal` moves the focus, and
      // the `focusin` of the player is an event), which must reduce from this state.
      store.setState(() => next);
      render(dom, store.state, writes, strings);
      for (const effect of effects) run(effect);
    },
  };
  render(dom, state, writes, strings);
  return ui;
}
