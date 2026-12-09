import { expect, test } from "vitest";

import { type Effect, type ItemId, items, reduce, start, type UiEvent, type UiState } from "./state.ts";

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

/** The focus effect on `target`. */
const focus = (target: ItemId | "settings"): Effect[] => [{ kind: "focus", target }];

/** A key of the open menu, with the focus on `at`. */
const key = (name: Extract<UiEvent, { type: "menu key" }>["key"], at: ItemId | null): UiEvent => ({
  type: "menu key",
  key: name,
  at,
});

/** The start state of a page that runs 2 voices: the menu has a Narrator row. */
const twoVoices = (): UiState =>
  reduce(start(), { type: "voice setting", choice: { picked: null, runnable: ["aula-voice", "phonon/hugh"] } }).state;

test("the start state: the menu closed, the captions on at medium size, the sound on at full volume", () => {
  expect(start()).toEqual({
    menu: { open: false },
    captions: { on: true, size: "medium" },
    muted: false,
    volume: 1,
    voices: { picked: null, runnable: [] },
  });
});

test("the captions button turns the captions off and on; each click keeps the setting", () => {
  const off = after(start(), { type: "captions click" });
  expect(off.state.captions).toEqual({ on: false, size: "medium" });
  expect(off.effects).toEqual([KEEP]);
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
    state: { ...start(), captions: { on: false, size: "small" } },
    effects: [],
  });
});

test("the keyboard alone opens the menu, turns the captions off there and closes it", () => {
  const { state, effects } = after(
    twoVoices(),
    // Enter on the settings button (a click): the menu opens on its first row.
    { type: "settings click" },
    // End: the last row, Captions. Enter: its submenu, with the focus on the checked item.
    key("End", "narrator"),
    { type: "menu click", item: "captions" },
    // Up: "Off". Enter: it is checked, and kept.
    key("ArrowUp", "show:on"),
    { type: "menu click", item: "show:off" },
    // Escape: the menu closes, and the focus is back on the settings button.
    key("Escape", "show:off"),
  );
  expect(effects).toEqual([
    focus("narrator"),
    focus("captions"),
    focus("show:on"),
    focus("show:off"),
    KEEP,
    focus("settings"),
  ]);
  expect(state.menu).toEqual({ open: false });
  expect(state.captions).toEqual({ on: false, size: "medium" });
  // The next open shows the main panel.
  expect(reduce(state, { type: "settings click" }).state.menu).toEqual({ open: true, panel: "main" });
});

test("items: none while the menu is closed; the rows of the main panel, with Narrator only for 2 voices or more; the submenu", () => {
  expect(items(start())).toEqual([]);
  expect(items(reduce(start(), { type: "settings click" }).state)).toEqual(["captions"]);
  const open = reduce(twoVoices(), { type: "settings click" }).state;
  expect(items(open)).toEqual(["narrator", "captions"]);
  expect(items(reduce(open, { type: "menu click", item: "captions" }).state)).toEqual([
    "back",
    "show:off",
    "show:on",
    "size:small",
    "size:medium",
    "size:large",
  ]);
});

test("the settings button: a click opens the menu on its first row, Down on its first row, Up on its last row; a click closes it", () => {
  const state = twoVoices();
  expect(reduce(state, { type: "settings click" })).toEqual({
    state: { ...state, menu: { open: true, panel: "main" } },
    effects: focus("narrator"),
  });
  expect(reduce(state, { type: "settings key", key: "ArrowDown" }).effects).toEqual(focus("narrator"));
  expect(reduce(state, { type: "settings key", key: "ArrowUp" }).effects).toEqual(focus("captions"));
  const open = reduce(state, { type: "settings click" }).state;
  expect(reduce(open, { type: "settings click" })).toEqual({ state, effects: focus("settings") });
});

test("Up, Down, Home and End move the focus in the panel that shows; Up and Down wrap", () => {
  const main = reduce(twoVoices(), { type: "settings click" }).state;
  expect(reduce(main, key("ArrowDown", "narrator")).effects).toEqual(focus("captions"));
  expect(reduce(main, key("ArrowDown", "captions")).effects).toEqual(focus("narrator"));
  expect(reduce(main, key("ArrowUp", "narrator")).effects).toEqual(focus("captions"));
  expect(reduce(main, key("ArrowUp", "captions")).effects).toEqual(focus("narrator"));
  const sub = reduce(main, { type: "menu click", item: "captions" }).state;
  expect(reduce(sub, key("Home", "size:medium")).effects).toEqual(focus("back"));
  expect(reduce(sub, key("End", "back")).effects).toEqual(focus("size:large"));
  expect(reduce(sub, key("ArrowDown", "show:on")).effects).toEqual(focus("size:small"));
  expect(reduce(sub, key("ArrowDown", "size:large")).effects).toEqual(focus("back"));
  // No item with the focus: Down goes to the first item, Up to the last.
  expect(reduce(sub, key("ArrowDown", null)).effects).toEqual(focus("back"));
  expect(reduce(sub, key("ArrowUp", null)).effects).toEqual(focus("size:large"));
  // A move keeps the panel and the menu open.
  expect(reduce(sub, key("ArrowDown", "back")).state).toEqual(sub);
});

test("Right on the Captions row opens its submenu on the checked item; Left and 'Back' go back to the Captions row", () => {
  const main = reduce(twoVoices(), { type: "settings click" }).state;
  const right = reduce(main, key("ArrowRight", "captions"));
  expect(right.state.menu).toEqual({ open: true, panel: "captions" });
  expect(right.effects).toEqual(focus("show:on"));
  // With the captions off, the focus goes on "Off".
  const off = reduce(main, { type: "captions click" }).state;
  expect(reduce(off, key("ArrowRight", "captions")).effects).toEqual(focus("show:off"));
  // Right on another row, and Left on the main panel, do nothing.
  expect(reduce(main, key("ArrowRight", "narrator"))).toEqual({ state: main, effects: [] });
  expect(reduce(main, key("ArrowLeft", "captions"))).toEqual({ state: main, effects: [] });
  for (const back of [key("ArrowLeft", "size:small"), { type: "menu click", item: "back" } as const])
    expect(reduce(right.state, back)).toEqual({ state: main, effects: focus("captions") });
});

test("Tab and a click out of the menu close it, with no move of the focus; Escape gives the focus to the settings button", () => {
  const sub = after(start(), { type: "settings click" }, { type: "menu click", item: "captions" }).state;
  expect(reduce(sub, key("Tab", "show:on"))).toEqual({ state: start(), effects: [] });
  expect(reduce(sub, { type: "outside click" })).toEqual({ state: start(), effects: [] });
  expect(reduce(sub, key("Escape", "show:on"))).toEqual({ state: start(), effects: focus("settings") });
  // A click out of a closed menu, and a key while it is closed, change nothing.
  expect(reduce(start(), { type: "outside click" })).toEqual({ state: start(), effects: [] });
  expect(reduce(start(), key("Escape", null))).toEqual({ state: start(), effects: [] });
});

test("the Narrator row closes the menu and opens the dialog of the voices", () => {
  const open = reduce(twoVoices(), { type: "settings click" }).state;
  expect(reduce(open, { type: "menu click", item: "narrator" })).toEqual({
    state: twoVoices(),
    effects: [{ kind: "voices" }],
  });
});

test("mute: the level goes to 0 and back to the volume; a change of the volume turns the sound on", () => {
  const quiet = after(start(), { type: "volume", value: 0.4 }, { type: "mute click" });
  expect(quiet.state).toMatchObject({ muted: true, volume: 0.4 });
  expect(quiet.effects).toEqual([[{ kind: "volume", level: 0.4 }], [{ kind: "volume", level: 0 }]]);
  expect(reduce(quiet.state, { type: "mute click" }).effects).toEqual([{ kind: "volume", level: 0.4 }]);
  const louder = reduce(quiet.state, { type: "volume", value: 0.7 });
  expect(louder).toEqual({
    state: { ...quiet.state, muted: false, volume: 0.7 },
    effects: [{ kind: "volume", level: 0.7 }],
  });
});

test("the full screen button is an effect, with no change of the state", () => {
  expect(reduce(start(), { type: "fullscreen click" })).toEqual({ state: start(), effects: [{ kind: "fullscreen" }] });
});

test("reduce does not change the state that it gets", () => {
  const state = start();
  for (const event of [
    { type: "captions click" },
    { type: "menu click", item: "size:large" },
    { type: "settings click" },
    { type: "mute click" },
    { type: "volume", value: 0.2 },
  ] as const)
    reduce(state, event);
  expect(state).toEqual(start());
});
