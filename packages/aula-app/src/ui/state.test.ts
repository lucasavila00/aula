import { voices as allVoices } from "@beff/aula-core";
import { expect, test } from "vitest";

import type { KeptNarrator } from "../settings.ts";
import { banner, type Effect, keptNarrator, reduce, start, type UiEvent, type UiState } from "./state.ts";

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

test("the start state has the captions on, at medium size, and 'Use recommended' with no runnable voice", () => {
  expect(start()).toMatchObject({
    captions: { on: true, size: "medium" },
    dialog: false,
    voices: { picked: null, runnable: [] },
    toast: null,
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
  const open = after(onMaeve(), { type: "narrator click" });
  expect(open.state.dialog).toBe(true);
  expect(open.effects).toEqual([[{ kind: "focus", target: "current voice" }]]);
  const closed = after(open.state, { type: "dialog closed" });
  expect(closed.state.dialog).toBe(false);
  expect(closed.effects).toEqual([[FOCUS_SETTINGS]]);
  // The browser's "close" after the dialog closed changes nothing.
  expect(reduce(closed.state, { type: "dialog closed" })).toEqual({ state: closed.state, effects: [] });
});

test("a pick of aula-voice closes the dialog, keeps the setting and builds with it at once: no download", () => {
  const { state, effects } = after(
    onMaeve(),
    { type: "narrator click" },
    { type: "voice click", picked: "aula-voice" },
  );
  expect(state.dialog).toBe(false);
  expect(state.voices.picked).toBe("aula-voice");
  expect(state.picking).toBeNull();
  expect(effects[1]).toEqual([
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
  reduce(state, { type: "captions click" });
  reduce(state, { type: "menu click", item: "size:large" });
  reduce(state, { type: "voice click", picked: "phonon/hugh" });
  reduce(state, { type: "cancel click" });
  reduce(state, { type: "keep click" });
  expect(state).toEqual(copy);
});
