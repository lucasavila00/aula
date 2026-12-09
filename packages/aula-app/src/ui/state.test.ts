import { voices as allVoices } from "@beff/aula-core";
import { expect, test } from "vitest";

import type { KeptNarrator } from "../settings.ts";
import {
  banner,
  type Effect,
  type ItemId,
  items,
  keptNarrator,
  reduce,
  start,
  type UiEvent,
  type UiState,
} from "./state.ts";

const KEEP: Effect[] = [{ kind: "keep", setting: "captions" }];
const KEEP_NARRATOR: Effect = { kind: "keep", setting: "narrator" };
const FOCUS_SETTINGS: Effect = { kind: "focus", target: "settings" };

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
  reduce(start(), {
    type: "kept",
    captions: { on: true, size: "medium" },
    narrator: { _tag: "recommended" },
    runnable: ["aula-voice", "phonon/hugh"],
  }).state;

/** The kept settings of an isolated page (each voice runs): the captions at their default, and the
 * narrator `narrator`. */
const kept = (narrator: KeptNarrator = { _tag: "recommended" }): UiEvent => ({
  type: "kept",
  captions: { on: true, size: "medium" },
  narrator,
  runnable: allVoices,
});

/** The state of an isolated page on examples/voice-phonon (it recommends Maeve), with the kept
 * narrator `narrator`. */
const onMaeve = (narrator?: KeptNarrator): UiState =>
  after(start(), kept(narrator), { type: "video", name: "voice-phonon", recommended: "phonon/maeve" }).state;

/** The id of the pick that downloads in `state`. */
const pickId = (state: UiState): number => {
  if (state.picking === null) throw new Error("no pick downloads");
  return state.picking.id;
};

/** `state` after a pick of Hugh whose download fails. */
const fail = (state: UiState): UiState => {
  const picked = reduce(state, { type: "voice click", picked: "phonon/hugh" }).state;
  return reduce(picked, { type: "prepare failed", id: pickId(picked), message: "x" }).state;
};

test("the start state: the menu closed, the captions on at medium size, the sound on at full volume, 'Use recommended' with no runnable voice", () => {
  expect(start()).toEqual({
    menu: { open: false },
    captions: { on: true, size: "medium" },
    muted: false,
    volume: 1,
    voices: { picked: null, runnable: [] },
    dialog: false,
    recommended: "aula-voice",
    video: null,
    answered: [],
    picking: null,
    toast: null,
    ids: 0,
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

test("the Narrator row closes the menu and opens the dialog of the voices, on the voice of the setting", () => {
  const open = reduce(twoVoices(), { type: "settings click" }).state;
  expect(reduce(open, { type: "menu click", item: "narrator" })).toEqual({
    state: { ...twoVoices(), dialog: true },
    effects: [{ kind: "focus", target: "current voice" }],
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

test("the kept settings are the state, with no effect: the app read them from the store", () => {
  const { state, effects } = after(start(), {
    type: "kept",
    captions: { on: false, size: "small" },
    narrator: { _tag: "picked", narrator: "phonon/hugh" },
    runnable: allVoices,
  });
  expect(effects).toEqual([[]]);
  expect(state.captions).toEqual({ on: false, size: "small" });
  // The first build of the page uses this setting: it asks for no other voice.
  expect(state.voices).toEqual({ picked: "phonon/hugh", runnable: allVoices });
  expect(keptNarrator(state)).toEqual({ _tag: "picked", narrator: "phonon/hugh" });
  expect(after(start(), kept()).state.voices).toEqual({ picked: null, runnable: allVoices });
});

test("a kept voice that the page cannot run: the setting is 'Use recommended', its key goes, and a toast says so", () => {
  const { state, effects } = after(start(), {
    type: "kept",
    captions: { on: true, size: "medium" },
    narrator: { _tag: "picked", narrator: "phonon/hugh" },
    runnable: ["aula-voice"],
  });
  expect(state.voices).toEqual({ picked: null, runnable: ["aula-voice"] });
  expect(keptNarrator(state)).toEqual({ _tag: "recommended" });
  expect(state.toast?.text).toBe("The voice Hugh is not available here. The video uses its recommended voice.");
  expect(effects).toEqual([[KEEP_NARRATOR, { kind: "toast timer", id: state.toast?.id }]]);
});

test("the Narrator row opens the dialog on the voice of the setting; Escape closes it, and the focus goes back", () => {
  const open = after(onMaeve(), { type: "settings click" }, { type: "menu click", item: "narrator" });
  expect(open.state.dialog).toBe(true);
  expect(open.effects[1]).toEqual([{ kind: "focus", target: "current voice" }]);
  const closed = after(open.state, { type: "dialog closed" });
  expect(closed.state.dialog).toBe(false);
  expect(closed.effects).toEqual([[FOCUS_SETTINGS]]);
  // The browser's "close" after the dialog closed changes nothing.
  expect(reduce(closed.state, { type: "dialog closed" })).toEqual({ state: closed.state, effects: [] });
});

test("a pick of aula-voice closes the dialog, keeps the setting and builds with it at once: no download", () => {
  const { state, effects } = after(
    onMaeve(),
    { type: "settings click" },
    { type: "menu click", item: "narrator" },
    { type: "voice click", picked: "aula-voice" },
  );
  expect(state.dialog).toBe(false);
  expect(state.voices.picked).toBe("aula-voice");
  expect(state.picking).toBeNull();
  expect(effects[2]).toEqual([
    FOCUS_SETTINGS,
    { kind: "expect", voice: "aula-voice" },
    KEEP_NARRATOR,
    { kind: "use voice", choice: { picked: "aula-voice", runnable: allVoices } },
  ]);
  expect(keptNarrator(state)).toEqual({ _tag: "picked", narrator: "aula-voice" });
});

test("a pick of a Phonon voice downloads its files first; the setting changes when they are here", () => {
  const picked = after(onMaeve(), { type: "voice click", picked: "phonon/hugh" });
  const id = pickId(picked.state);
  expect(picked.state.picking).toEqual({ id, voice: "phonon/hugh", picked: "phonon/hugh" });
  expect(picked.state.voices.picked).toBeNull();
  expect(picked.effects).toEqual([
    [FOCUS_SETTINGS, { kind: "expect", voice: "phonon/hugh" }, { kind: "prepare", id, voice: "phonon/hugh" }],
  ]);
  const ready = reduce(picked.state, { type: "prepared", id });
  expect(ready.state.picking).toBeNull();
  expect(ready.state.voices.picked).toBe("phonon/hugh");
  expect(ready.effects).toEqual([
    KEEP_NARRATOR,
    { kind: "use voice", choice: { picked: "phonon/hugh", runnable: allVoices } },
  ]);
  // The last pick, aula-voice, needs no download.
  const back = reduce(ready.state, { type: "voice click", picked: "aula-voice" });
  expect(back.state.voices.picked).toBe("aula-voice");
  expect(back.effects.map((effect) => effect.kind)).toEqual(["focus", "expect", "keep", "use voice"]);
});

test("'Use recommended' of a Phonon recommended voice downloads it, then keeps the default setting", () => {
  const picked = after(onMaeve({ _tag: "picked", narrator: "aula-voice" }), { type: "voice click", picked: null });
  const id = pickId(picked.state);
  expect(picked.effects[0]).toContainEqual({ kind: "prepare", id, voice: "phonon/maeve" });
  const ready = reduce(picked.state, { type: "prepared", id });
  expect(keptNarrator(ready.state)).toEqual({ _tag: "recommended" });
  expect(ready.effects).toContainEqual(KEEP_NARRATOR);
});

test("a pick whose download fails keeps the voice that played, and a toast says what failed", () => {
  const before = onMaeve({ _tag: "picked", narrator: "aula-voice" });
  const picked = after(before, { type: "voice click", picked: "phonon/hugh" });
  const failed = reduce(picked.state, {
    type: "prepare failed",
    id: pickId(picked.state),
    message: "abc/voice.bin: HTTP 404",
  });
  expect(failed.state.voices).toEqual(before.voices);
  expect(failed.state.picking).toBeNull();
  expect(failed.state.toast?.text).toBe("The voice Hugh did not load: abc/voice.bin: HTTP 404");
  expect(failed.effects).toEqual([
    { kind: "cancel load" },
    { kind: "expect", voice: null },
    { kind: "toast timer", id: failed.state.toast?.id },
  ]);
});

test("the result of an old pick changes nothing: a newer pick stops its download", () => {
  const first = after(onMaeve(), { type: "voice click", picked: "phonon/hugh" });
  const old = pickId(first.state);
  const second = reduce(first.state, { type: "voice click", picked: "phonon/elodie-rose" });
  const id = pickId(second.state);
  expect(id).not.toBe(old);
  expect(second.effects.slice(0, 2)).toEqual([FOCUS_SETTINGS, { kind: "cancel load" }]);
  const late: UiEvent[] = [
    { type: "prepared", id: old },
    { type: "prepare failed", id: old, message: "cancelled" },
  ];
  for (const event of late) expect(reduce(second.state, event)).toEqual({ state: second.state, effects: [] });
  expect(reduce(second.state, { type: "prepared", id }).state.voices.picked).toBe("phonon/elodie-rose");
});

test("Cancel during a pick stops it, and keeps the voice that played; its result then changes nothing", () => {
  const picked = after(onMaeve(), { type: "voice click", picked: "phonon/hugh" });
  const id = pickId(picked.state);
  const cancelled = reduce(picked.state, { type: "cancel click" });
  expect(cancelled.state.picking).toBeNull();
  expect(cancelled.state.voices.picked).toBeNull();
  expect(cancelled.effects).toEqual([{ kind: "cancel load" }, { kind: "expect", voice: null }]);
  expect(reduce(cancelled.state, { type: "prepared", id }).state).toEqual(cancelled.state);
});

test("Cancel during the load of the recommended voice plays the video with aula-voice, and keeps no setting", () => {
  const { state, effects } = after(onMaeve(), { type: "cancel click" });
  expect(state.voices.picked).toBe("aula-voice");
  expect(effects).toEqual([
    [
      { kind: "cancel load" },
      { kind: "expect", voice: "aula-voice" },
      { kind: "use voice", choice: { picked: "aula-voice", runnable: allVoices } },
    ],
  ]);
  // No `keep`: the stored setting stays "Use recommended", so a reload is back on it.
  expect(effects.flat().some((effect) => effect.kind === "keep")).toBe(false);
});

test("the banner shows a picked voice that is not the recommended voice, until the viewer answers for the video", () => {
  const state = onMaeve({ _tag: "picked", narrator: "aula-voice" });
  expect(banner(state)).toEqual({ recommended: "phonon/maeve", picked: "aula-voice" });
  // "Keep" hides it for this video, and keeps the setting as it is.
  const keep = reduce(state, { type: "keep click" });
  expect(banner(keep.state)).toBeNull();
  expect(keep.effects).toEqual([]);
  expect(keep.state.voices).toEqual(state.voices);
  // A reload (a new state) shows it again, and so does another video.
  expect(banner(onMaeve({ _tag: "picked", narrator: "aula-voice" }))).not.toBeNull();
  const other = reduce(keep.state, { type: "video", name: "another", recommended: "phonon/maeve" }).state;
  expect(banner(other)).toEqual({ recommended: "phonon/maeve", picked: "aula-voice" });
});

test("'Use <recommended>' of the banner sets 'Use recommended', and the video plays the recommended voice", () => {
  const state = after(start(), kept({ _tag: "picked", narrator: "phonon/hugh" }), {
    type: "video",
    name: "start-here",
    recommended: "aula-voice",
  }).state;
  expect(banner(state)).toEqual({ recommended: "aula-voice", picked: "phonon/hugh" });
  const use = reduce(state, { type: "use recommended click" });
  expect(banner(use.state)).toBeNull();
  expect(keptNarrator(use.state)).toEqual({ _tag: "recommended" });
  expect(use.effects).toEqual([
    { kind: "expect", voice: "aula-voice" },
    KEEP_NARRATOR,
    { kind: "use voice", choice: { picked: null, runnable: allVoices } },
  ]);
  // The next video has no banner: the setting is "Use recommended".
  expect(banner(reduce(use.state, { type: "video", name: "next-steps", recommended: "aula-voice" }).state)).toBeNull();
});

test("no banner for the recommended voice, for a project with none, or for a recommended voice that the page cannot run", () => {
  expect(banner(onMaeve({ _tag: "picked", narrator: "phonon/maeve" }))).toBeNull();
  expect(banner(onMaeve())).toBeNull();
  const none = after(start(), kept({ _tag: "picked", narrator: "aula-voice" }), {
    type: "video",
    name: "x",
    recommended: null,
  });
  expect(banner(none.state)).toBeNull();
  const site = after(
    start(),
    {
      type: "kept",
      captions: { on: true, size: "medium" },
      narrator: { _tag: "picked", narrator: "aula-voice" },
      runnable: ["aula-voice"],
    },
    { type: "video", name: "voice-phonon", recommended: "phonon/maeve" },
  );
  expect(banner(site.state)).toBeNull();
  // The setting and its key stay.
  expect(site.state.voices.picked).toBe("aula-voice");
  expect(site.effects.flat()).toEqual([]);
});

test("a video with no recommended voice keeps the recommended voice of the build", () => {
  expect(after(onMaeve(), { type: "video", name: "x", recommended: null }).state.recommended).toBe("phonon/maeve");
});

test("a toast hides at the end of its time; the end of an older toast changes nothing", () => {
  const one = fail(onMaeve());
  const two = fail(one);
  expect(reduce(two, { type: "toast expired", id: one.toast?.id ?? -1 }).state.toast).toEqual(two.toast);
  expect(reduce(two, { type: "toast expired", id: two.toast?.id ?? -1 }).state.toast).toBeNull();
});

test("reduce does not change the state that it gets", () => {
  const state = onMaeve();
  const copy = structuredClone(state);
  for (const event of [
    { type: "captions click" },
    { type: "menu click", item: "size:large" },
    { type: "settings click" },
    { type: "mute click" },
    { type: "volume", value: 0.2 },
    { type: "voice click", picked: "phonon/hugh" },
    { type: "cancel click" },
    { type: "keep click" },
  ] as const)
    reduce(state, event);
  expect(state).toEqual(copy);
});
