import { expect, test } from "vitest";

import { type Effect, reduce, start, type UiEvent, type UiState } from "./state.ts";

const KEEP: Effect[] = [{ kind: "keep", setting: "captions" }];

/** The state after each of `events`, from `state`, and the effects of each event. */
const after = (state: UiState, ...events: UiEvent[]): { state: UiState; effects: Effect[][] } => {
  const effects: Effect[][] = [];
  for (const event of events) {
    const next = reduce(state, event);
    state = next.state;
    effects.push([...next.effects]);
  }
  return { state, effects };
};

test("the start state has the captions on, at medium size", () => {
  expect(start()).toEqual({ captions: { on: true, size: "medium" } });
});

test("the captions button turns the captions off and on; each click keeps the setting", () => {
  const off = after(start(), { type: "captions click" });
  expect(off).toEqual({ state: { captions: { on: false, size: "medium" } }, effects: [KEEP] });
  expect(reduce(off.state, { type: "captions click" })).toEqual({ state: start(), effects: KEEP });
});

test("the button and 'Show' of the menu are one setting: each changes what the other shows", () => {
  const { state, effects } = after(start(), { type: "menu click", item: "show:off" });
  expect(state.captions.on).toBe(false);
  expect(effects).toEqual([KEEP]);
  // The button after "Off" of the menu turns them on.
  expect(reduce(state, { type: "captions click" }).state.captions.on).toBe(true);
  // "On" of the menu after the button.
  const on = after(start(), { type: "captions click" }, { type: "menu click", item: "show:on" });
  expect(on.state).toEqual(start());
  expect(on.effects).toEqual([KEEP, KEEP]);
});

test("a pick of a size sets the size, and shows the captions", () => {
  const { state, effects } = after(start(), { type: "captions click" }, { type: "menu click", item: "size:large" });
  expect(state.captions).toEqual({ on: true, size: "large" });
  expect(effects).toEqual([KEEP, KEEP]);
  // "Off" keeps the size.
  expect(reduce(state, { type: "menu click", item: "show:off" }).state.captions).toEqual({ on: false, size: "large" });
  expect(reduce(state, { type: "menu click", item: "size:small" }).state.captions).toEqual({ on: true, size: "small" });
});

test("the kept captions are the state, with no effect: the app read them from the store", () => {
  expect(reduce(start(), { type: "kept", captions: { on: false, size: "small" } })).toEqual({
    state: { captions: { on: false, size: "small" } },
    effects: [],
  });
});

test("reduce does not change the state that it gets", () => {
  const state = start();
  reduce(state, { type: "captions click" });
  reduce(state, { type: "menu click", item: "size:large" });
  expect(state).toEqual({ captions: { on: true, size: "medium" } });
});
