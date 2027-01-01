import { DEFAULT_MIX } from "aula-engine";
import { expect, test } from "vitest";

import { type Choice, type Speed, VIDEO, type VideoTheme, viewer } from "../../src/settings.ts";
import {
  COUNTDOWN,
  controlsShown,
  type UiEffect,
  isItem,
  type ItemId,
  pageMode,
  reduce,
  rowShown,
  setting,
  shownVoice,
  startState,
  type UiEvent,
  type UiState,
} from "../../src/ui/state.ts";
import { MAEVE, THEME } from "../fixtures/settings.ts";
import { started, voices } from "../fixtures/voices.ts";

const KEEP: UiEffect[] = [{ kind: "keep", setting: "captions" }];
const KEEP_NARRATOR: UiEffect = { kind: "keep", setting: "narrator" };

/** The state after each of `events`, from `state`, and the effects of each event. */
const after = (state: UiState, ...events: UiEvent[]): { state: UiState; effects: UiEffect[][] } => {
  const effects: UiEffect[][] = [];
  for (const event of events) {
    const next = reduce(state, event);
    state = next.state;
    effects.push([...next.effects]);
  }
  return { state, effects };
};

/** The focus effect on `target`. */
const focus = (target: ItemId | "settings"): UiEffect[] => [{ kind: "focus", target }];

/** A key of the open menu, with the focus on `at`. */
const key = (name: Extract<UiEvent, { type: "menu key" }>["key"], at: ItemId | null | undefined): UiEvent => ({
  type: "menu key",
  key: name,
  at,
});

/** The milliseconds that the controls show after the last move, touch or key. */
const AWAKE_MS = 3000;

/** The items of the panel of the menu that shows, in order: those that the Down key moves the focus to, from the first to
 * the last. None while the menu is closed. */
const items = (state: UiState): ItemId[] => {
  const found: ItemId[] = [];
  /** The item that the Down key gives the focus from `at`; nothing: the menu is closed, or the first item is next. */
  const below = (at: ItemId | null | undefined): ItemId | null | undefined => {
    const effect = reduce(state, key("ArrowDown", at)).effects.find(({ kind }) => kind === "focus");
    return effect?.kind === "focus" && isItem(effect.target) && effect.target !== found[0] ? effect.target : null;
  };
  for (let at = below(null); at != null; at = below(at)) found.push(at);
  return found;
};

/** The voices of a video that starts with Maeve, with the kept choice `narrator`. */
const offerMaeve = (narrator: Choice<string>): UiEvent => ({
  type: "offer narrators",
  offered: MAEVE,
  narrator,
});

/** The kept settings: the captions at the video's value and the speed `speed`. */
const kept = (speed: Choice<Speed>): UiEvent => ({
  type: "kept",
  settings: {
    narrator: VIDEO,
    captions: VIDEO,
    captionColors: VIDEO,
    captionWords: VIDEO,
    autoplay: VIDEO,
    speed,
    volume: VIDEO,
    mix: VIDEO,
    resolution: VIDEO,
    mode: VIDEO,
  },
});

/** The state of a page on a video that starts with Maeve, with the kept narrator `narrator`. */
const onMaeve = (narrator: Choice<string>): UiState =>
  after(started("en"), kept(VIDEO), offerMaeve(narrator), { type: "video", name: "intro", theme: THEME }).state;

test("the start state: the menu closed, each setting at the video's value (the captions on at medium size, the speed 1), the sound on at full volume, no dialog and no context menu, the controls shown, the Chapters tab selected", () => {
  expect(started("en")).toEqual({
    menu: { open: false },
    settings: {
      narrator: VIDEO,
      captions: VIDEO,
      captionColors: VIDEO,
      captionWords: VIDEO,
      autoplay: VIDEO,
      speed: VIDEO,
      volume: VIDEO,
      mix: VIDEO,
      resolution: VIDEO,
      mode: VIDEO,
    },
    language: "en",
    offered: null,
    hostMode: false,
    speaks: true,
    page: "full",
    videoValues: {
      narrator: "",
      captions: { on: true, size: "medium" },
      captionColors: "white-on-dark",
      captionWords: false,
      autoplay: true,
      speed: 1,
      volume: { level: 1, muted: false },
      mix: DEFAULT_MIX,
      resolution: 1,
      mode: "light",
    },
    dialog: false,
    info: false,
    context: null,
    video: null,
    toast: null,
    ids: 0,
    controls: {
      input: "mouse",
      playing: false,
      awake: false,
      until: 0,
      timer: false,
      over: false,
      dragging: false,
      focused: false,
    },
    tab: "chapters",
    article: null,
    canFullscreen: false,
    chosen: false,
    autoplay: { next: null, offered: false, ended: false, shows: true, stopped: false, countdown: null },
  });
});

test("the button and 'Show' of the menu are one setting: each changes what the other shows", () => {
  const { state, effects } = after(started("en"), { type: "menu click", item: "show:off" });
  expect(setting(state, "captions").on).toBe(false);
  expect(effects).toEqual([KEEP]);
  // The button after "Off" of the menu turns them on.
  expect(setting(reduce(state, { type: "captions click" }).state, "captions").on).toBe(true);
  // "On" of the menu after the button.
  const on = after(started("en"), { type: "captions click" }, { type: "menu click", item: "show:on" });
  expect(on.state).toEqual({
    ...started("en"),
    settings: { ...started("en").settings, captions: viewer({ on: true, size: "medium" }) },
  });
  expect(on.effects).toEqual([KEEP, KEEP]);
});

test("the Highlight spoken word submenu: On and Off are the viewer's value, and 'Auto' the video's; each is kept", () => {
  const keep = [{ kind: "keep", setting: "captionWords" }];
  const on = after(started("en"), { type: "menu click", item: "words" }, { type: "menu click", item: "words:on" });
  expect(on.state.settings.captionWords).toEqual(viewer(true));
  expect(setting(on.state, "captionWords")).toBe(true);
  expect(on.effects.at(-1)).toEqual(keep);
  const off = reduce(on.state, { type: "menu click", item: "words:off" });
  expect(off.state.settings.captionWords).toEqual(viewer(false));
  const reset = reduce(on.state, { type: "menu click", item: "reset:words" });
  expect(reset.state.settings.captionWords).toEqual(VIDEO);
  expect(setting(reset.state, "captionWords")).toBe(false);
  expect(reset.effects).toEqual(keep);
});

test("the Caption colours submenu (#1159): a pick is the viewer's value, the reset the video's; it is kept; it opens on its checked item", () => {
  const yellow = after(
    started("en"),
    { type: "menu click", item: "colors" },
    { type: "menu click", item: "colors:yellow-on-dark" },
  );
  expect(yellow.effects).toEqual([focus("colors:white-on-dark"), [{ kind: "keep", setting: "captionColors" }]]);
  expect(setting(yellow.state, "captionColors")).toBe("yellow-on-dark");
  expect(reduce(yellow.state, { type: "menu click", item: "back:colors" }).effects).toEqual(focus("colors"));
  expect(reduce(yellow.state, { type: "menu click", item: "reset:colors" }).state.settings.captionColors).toEqual(
    VIDEO,
  );
});

test("a pick of a size sets the size, and shows the captions", () => {
  const { state, effects } = after(
    started("en"),
    { type: "captions click" },
    { type: "menu click", item: "size:large" },
  );
  expect(setting(state, "captions")).toEqual({ on: true, size: "large" });
  expect(effects).toEqual([KEEP, KEEP]);
  // "Off" keeps the size.
  expect(setting(reduce(state, { type: "menu click", item: "show:off" }).state, "captions")).toEqual({
    on: false,
    size: "large",
  });
  expect(setting(reduce(state, { type: "menu click", item: "size:small" }).state, "captions")).toEqual({
    on: true,
    size: "small",
  });
});

test("items: none while the menu is closed; the rows of the main panel; the Advanced submenu; the submenus", () => {
  expect(items(started("en"))).toEqual([]);
  expect(items(reduce(started("en"), { type: "settings click" }).state)).toEqual([
    "captions",
    "speed",
    "resolution",
    "advanced",
  ]);
  const open = reduce(started("en"), { type: "settings click" }).state;
  expect(items(reduce(open, { type: "menu click", item: "advanced" }).state)).toEqual([
    "back:advanced",
    "words",
    "colors",
    "mix",
    "mode",
    "info",
  ]);
  expect(items(reduce(open, { type: "menu click", item: "colors" }).state)).toEqual([
    "back:colors",
    "reset:colors",
    "colors:white-on-dark",
    "colors:yellow-on-dark",
  ]);
  expect(items(reduce(open, { type: "menu click", item: "words" }).state)).toEqual([
    "back:words",
    "reset:words",
    "words:off",
    "words:on",
  ]);
  expect(items(reduce(open, { type: "menu click", item: "captions" }).state)).toEqual([
    "back:captions",
    "reset:captions",
    "show:off",
    "show:on",
    "size:small",
    "size:medium",
    "size:large",
  ]);
  expect(items(reduce(open, { type: "menu click", item: "speed" }).state)).toEqual([
    "back:speed",
    "reset:speed",
    "speed:1",
    "speed:1.25",
    "speed:1.5",
    "speed:1.75",
    "speed:2",
    "speed:2.5",
    "speed:3",
  ]);
  expect(items(reduce(open, { type: "menu click", item: "mix" }).state)).toEqual([
    "back:mix",
    "reset:mix",
    "mix:level",
    "mix:pulse",
    "mix:piano",
    "mix:pad",
    "mix:bass",
    "mix:card",
    "mix:hold",
    "mix:lead",
    "mix:delay",
    "mix:release",
  ]);
});

test("Up, Down, Home and End move the focus in the panel that shows; Up and Down wrap", () => {
  const main = reduce(started("en"), { type: "settings click" }).state;
  expect(reduce(main, key("ArrowDown", "captions")).effects).toEqual(focus("speed"));
  expect(reduce(main, key("ArrowDown", "speed")).effects).toEqual(focus("resolution"));
  expect(reduce(main, key("ArrowDown", "resolution")).effects).toEqual(focus("advanced"));
  expect(reduce(main, key("ArrowDown", "advanced")).effects).toEqual(focus("captions"));
  expect(reduce(main, key("ArrowUp", "captions")).effects).toEqual(focus("advanced"));
  expect(reduce(main, key("ArrowUp", "advanced")).effects).toEqual(focus("resolution"));
  // Left and "Back" of Resolution go back to the main panel, on the Resolution row.
  const resolution = reduce(main, key("ArrowRight", "resolution")).state;
  for (const back of [key("ArrowLeft", "resolution:1"), { type: "menu click", item: "back:resolution" } as const])
    expect(reduce(resolution, back)).toEqual({ state: main, effects: focus("resolution") });
  const sub = reduce(main, { type: "menu click", item: "captions" }).state;
  expect(reduce(sub, key("Home", "size:medium")).effects).toEqual(focus("back:captions"));
  expect(reduce(sub, key("End", "back:captions")).effects).toEqual(focus("size:large"));
  expect(reduce(sub, key("ArrowDown", "show:on")).effects).toEqual(focus("size:small"));
  expect(reduce(sub, key("ArrowDown", "size:large")).effects).toEqual(focus("back:captions"));
  // No item with the focus: Down goes to the first item, Up to the last.
  expect(reduce(sub, key("ArrowDown", null)).effects).toEqual(focus("back:captions"));
  expect(reduce(sub, key("ArrowUp", null)).effects).toEqual(focus("size:large"));
  // A move keeps the panel and the menu open.
  expect(reduce(sub, key("ArrowDown", "back:captions")).state).toEqual(sub);
});

test("the Advanced row: Right and a click open its submenu on its first row; its rows open their submenus; Left and 'Back' go back one level, to the row", () => {
  const main = reduce(started("en"), { type: "settings click" }).state;
  const right = reduce(main, key("ArrowRight", "advanced"));
  expect(right.state.menu).toEqual({ open: true, panel: "advanced" });
  expect(right.effects).toEqual(focus("words"));
  expect(reduce(main, { type: "menu click", item: "advanced" })).toEqual(right);
  // Up and Down move in the Advanced submenu, and wrap.
  expect(reduce(right.state, key("ArrowDown", "mode")).effects).toEqual(focus("info"));
  expect(reduce(right.state, key("ArrowDown", "info")).effects).toEqual(focus("back:advanced"));
  expect(reduce(right.state, key("ArrowUp", "words")).effects).toEqual(focus("back:advanced"));
  // Left and "Back" of Advanced go back to the main panel, on the Advanced row.
  for (const back of [key("ArrowLeft", "words"), { type: "menu click", item: "back:advanced" } as const])
    expect(reduce(right.state, back)).toEqual({ state: main, effects: focus("advanced") });
  // A row of Advanced opens its submenu; Left and "Back" there go back to Advanced, on that row.
  const words = reduce(right.state, key("ArrowRight", "words"));
  expect(words.state.menu).toEqual({ open: true, panel: "words" });
  expect(words.effects).toEqual(focus("words:off"));
  for (const back of [key("ArrowLeft", "words:off"), { type: "menu click", item: "back:words" } as const])
    expect(reduce(words.state, back)).toEqual({ state: right.state, effects: focus("words") });
  const mix = reduce(right.state, { type: "menu click", item: "mix" });
  expect(reduce(mix.state, key("ArrowLeft", "mix:level"))).toEqual({ state: right.state, effects: focus("mix") });
  const mode = reduce(right.state, { type: "menu click", item: "mode" });
  expect(mode.state.menu).toEqual({ open: true, panel: "mode" });
  expect(reduce(mode.state, { type: "menu click", item: "back:mode" })).toEqual({
    state: right.state,
    effects: focus("mode"),
  });
  // Escape in a submenu of Advanced closes the menu; the next open shows the main panel.
  const closed = reduce(words.state, key("Escape", "words:off"));
  expect(closed).toEqual({ state: { ...main, menu: { open: false } }, effects: focus("settings") });
  expect(reduce(closed.state, { type: "settings click" }).state.menu).toEqual({ open: true, panel: "main" });
});

test("each setting with no kept key is the video's value: the captions of the theme of the video, the speed 1", () => {
  const theme: VideoTheme = {
    captions: { on: false, size: "large", colors: "white-on-dark" },
  };
  const { state, effects } = after(started("en"), kept(VIDEO), { type: "video", name: "quiet", theme });
  expect(effects).toEqual([[{ kind: "volume" }], []]);
  expect(setting(state, "captions")).toEqual({ on: false, size: "large" });
  expect(setting(state, "speed")).toBe(1);
  // The next video gives its own value; the viewer's value holds for each video.
  const next = reduce(state, { type: "video", name: "loud", theme: THEME }).state;
  expect(setting(next, "captions")).toEqual({ on: true, size: "medium" });
  const picked = reduce(state, { type: "menu click", item: "size:small" }).state;
  expect(setting(reduce(picked, { type: "video", name: "loud", theme: THEME }).state, "captions")).toEqual({
    on: true,
    size: "small",
  });
});

test("'Auto' of the Captions and the Speed submenus sets the video's value, and keeps it (its key goes)", () => {
  const theme: VideoTheme = {
    captions: { on: false, size: "small", colors: "white-on-dark" },
  };
  const state = after(
    started("en"),
    kept(viewer(2)),
    { type: "video", name: "quiet", theme },
    { type: "captions click" },
    { type: "settings click" },
    { type: "menu click", item: "captions" },
  ).state;
  expect(setting(state, "captions")).toEqual({ on: true, size: "small" });
  const captions = reduce(state, { type: "menu click", item: "reset:captions" });
  expect(captions.state.settings.captions).toEqual(VIDEO);
  expect(setting(captions.state, "captions")).toEqual({ on: false, size: "small" });
  expect(captions.effects).toEqual(KEEP);
  // The submenu stays open.
  expect(captions.state.menu).toEqual({ open: true, panel: "captions" });
  const speed = reduce(captions.state, { type: "menu click", item: "reset:speed" });
  expect(speed.state.settings.speed).toEqual(VIDEO);
  expect(setting(speed.state, "speed")).toBe(1);
  expect(speed.effects).toEqual([{ kind: "keep", setting: "speed" }, { kind: "speed" }]);
});

test("the kept speed is the speed of the state, with no effect of its own", () => {
  const read = reduce(started("en"), kept(viewer(1.75)));
  expect(setting(read.state, "speed")).toBe(1.75);
  expect(read.effects).toEqual([{ kind: "volume" }]);
});

test("Tab and a click out of the menu close it, with no move of the focus; Escape gives the focus to the settings button", () => {
  const sub = after(started("en"), { type: "settings click" }, { type: "menu click", item: "captions" }).state;
  expect(reduce(sub, key("Tab", "show:on"))).toEqual({ state: started("en"), effects: [] });
  expect(reduce(sub, { type: "outside click" })).toEqual({ state: started("en"), effects: [] });
  expect(reduce(sub, key("Escape", "show:on"))).toEqual({ state: started("en"), effects: focus("settings") });
  // A click out of a closed menu, and a key while it is closed, change nothing.
  expect(reduce(started("en"), { type: "outside click" })).toEqual({ state: started("en"), effects: [] });
  expect(reduce(started("en"), key("Escape", null))).toEqual({ state: started("en"), effects: [] });
});

test("the kept settings are the state, and the sound takes the kept volume: the app read them from the store", () => {
  const { state, effects } = after(started("en"), {
    type: "kept",
    settings: {
      narrator: VIDEO,
      captions: viewer({ on: false, size: "small" }),
      captionColors: VIDEO,
      captionWords: viewer(true),
      autoplay: VIDEO,
      speed: VIDEO,
      volume: viewer({ level: 0.5, muted: false }),
      mix: VIDEO,
      resolution: VIDEO,
      mode: VIDEO,
    },
  });
  expect(effects).toEqual([[{ kind: "volume" }]]);
  expect(setting(state, "volume")).toEqual({ level: 0.5, muted: false });
  expect(setting(state, "captions")).toEqual({ on: false, size: "small" });
  expect(setting(state, "captionWords")).toBe(true);
});

test("the Narrator row shows only when the video has two or more voices, and the Music row only when the browser speaks", () => {
  expect(rowShown(started("en"), "narrator")).toBe(false);
  expect(rowShown(onMaeve(VIDEO), "narrator")).toBe(true);
  const one = reduce(onMaeve(VIDEO), {
    type: "offer narrators",
    offered: { initial: "acme/maeve", voices: voices(["acme/maeve"]) },
    narrator: VIDEO,
  }).state;
  expect(rowShown(one, "narrator")).toBe(false);
  // The files of the sound have the music.
  const saved = startState("en", "full", false, false);
  expect(items(reduce(saved, { type: "menu click", item: "advanced" }).state)).toEqual([
    "back:advanced",
    "words",
    "colors",
    "mode",
    "info",
  ]);
});

test("on a page of a host with the setting of the mode, the page has the mode of the host, and the menu has no Appearance row", () => {
  const cloud = after(
    startState("en", "full", true, true),
    { type: "scheme", mode: "dark" },
    { type: "kept", settings: { ...started("en").settings, mode: viewer("light") } },
  ).state;
  expect([pageMode(cloud), rowShown(cloud, "mode")]).toEqual(["dark", false]);
  expect(pageMode(reduce(cloud, { type: "scheme", mode: "light" }).state)).toBe("light");
  expect(rowShown(started("en"), "mode")).toBe(true);
});

test("the player lite has a Narrator row, as the player full", () => {
  const lite = after(startState("en", "lite", false, true), offerMaeve(viewer("acme/zoey"))).state;
  expect(shownVoice(lite)).toBe("acme/zoey");
  expect(items(reduce(lite, { type: "settings click" }).state)).toContain("narrator");
});

test("a pick of a voice waits for it, is kept and plays; 'Use initial' is the initial voice of the video, and its key goes", () => {
  const hugh = after(onMaeve(VIDEO), { type: "voice click", picked: "acme/hugh" });
  expect(hugh.effects).toEqual([
    [{ kind: "expect", voice: "acme/hugh" }, KEEP_NARRATOR, { kind: "use voice", voice: "acme/hugh" }],
  ]);
  expect(shownVoice(hugh.state)).toBe("acme/hugh");
  const initial = after(hugh.state, { type: "voice click", picked: null });
  expect(initial.effects).toEqual([
    [{ kind: "expect", voice: "acme/maeve" }, KEEP_NARRATOR, { kind: "use voice", voice: "acme/maeve" }],
  ]);
  expect(initial.state.settings.narrator).toEqual(VIDEO);
});

test("a kept voice stays the voice of a video that starts with another voice (#2823)", () => {
  const { state } = after(onMaeve(viewer("aula/george")), { type: "video", name: "intro", theme: THEME });
  expect(state.videoValues.narrator).toBe("acme/maeve");
  expect(shownVoice(state)).toBe("aula/george");
});

test("a video that the build has not loaded keeps the initial voice of the page", () => {
  expect(after(onMaeve(VIDEO), { type: "video", name: "x", theme: null }).state.videoValues.narrator).toBe(
    "acme/maeve",
  );
});

test("a toast hides at the end of its time; the end of an older toast changes nothing", () => {
  const one = reduce(onMaeve(VIDEO), { type: "lock failed" }).state;
  const two = reduce(one, { type: "lock failed" }).state;
  expect(reduce(two, { type: "toast expired", id: one.toast?.id ?? -1 }).state.toast).toEqual(two.toast);
  expect(reduce(two, { type: "toast expired", id: two.toast?.id ?? -1 }).state.toast).toBeNull();
});

test("reduce does not change the state that it gets", () => {
  const state = onMaeve(VIDEO);
  const copy = structuredClone(state);
  for (const event of [
    { type: "captions click" },
    { type: "menu click", item: "size:large" },
    { type: "settings click" },
    { type: "mute click" },
    { type: "volume", value: 0.2 },
    { type: "voice click", picked: "acme/hugh" },
  ] as const)
    reduce(state, event);
  expect(state).toEqual(copy);
});

// The controls over the picture (#1039), with a fake clock: `Clock` keeps the state, the time and
// the timer of the controls. An `awake timer` effect sets the timer; `to` moves the time and ends
// the timer when its time comes, as the browser does.

class Clock {
  state: UiState;
  now = 0;
  /** The end of the timer that runs, or null. */
  private end: number | null | undefined = null;
  /** The effects of each event, other than the timer. */
  readonly effects: UiEffect[] = [];

  constructor(state: UiState) {
    this.state = state;
  }

  /** Gives `event` to the state: a timer effect sets the timer. */
  send(event: UiEvent): this {
    const next = reduce(this.state, event);
    this.state = next.state;
    for (const effect of next.effects) {
      if (effect.kind === "awake timer") {
        if (this.end != null) throw new Error("a second timer started while one runs");
        this.end = this.now + effect.ms;
      } else this.effects.push(effect);
    }
    return this;
  }

  /** Moves the time to `ms`, and ends the timer on its way. */
  to(ms: number): this {
    while (this.end != null && this.end <= ms) {
      this.now = this.end;
      this.end = null;
      this.send({ type: "awake end", at: this.now });
    }
    this.now = ms;
    return this;
  }

  /** The controls show. */
  get shown(): boolean {
    return controlsShown(this.state);
  }
}

/** A page with a mouse and full screen, where a video is chosen and plays. */
const playing = (touch: boolean): Clock =>
  new Clock(started("en"))
    .send({ type: "browser", touch, fullscreen: true })
    .send({ type: "chosen" })
    .send({ type: "playing", playing: true });

test("a move while the controls show moves the end of their time, with no new timer", () => {
  const clock = playing(false).send({ type: "mouse move", at: 0 });
  // Many moves: one timer runs (the clock throws on a second one).
  for (let at = 100; at <= 2000; at += 100) clock.to(at).send({ type: "mouse move", at });
  // The first timer ends at 3 s; the last move was at 2 s, so they show until 5 s.
  clock.to(AWAKE_MS + 1999);
  expect(clock.shown).toBe(true);
  clock.to(AWAKE_MS + 2000);
  expect(clock.shown).toBe(false);
  // After the end, a move starts a new timer.
  clock.send({ type: "mouse move", at: clock.now });
  expect(clock.shown).toBe(true);
  expect(clock.state.controls.timer).toBe(true);
});

test("the mouse leaves the player: the controls hide at once, and the end of the old timer changes nothing", () => {
  const clock = playing(false).send({ type: "mouse move", at: 0 });
  clock.to(1000).send({ type: "mouse leave" });
  expect(clock.shown).toBe(false);
  clock.to(AWAKE_MS);
  expect(clock.shown).toBe(false);
  expect(clock.state.controls.timer).toBe(false);
});

test("during play the controls stay while the mouse is over the bar, the menu or the dialog is open, the seek bar is dragged or the keyboard focus is in them", () => {
  const cases: [string, UiEvent, UiEvent][] = [
    ["over the bar", { type: "bar hover", over: true }, { type: "bar hover", over: false }],
    ["the menu", { type: "settings click" }, { type: "settings click" }],
    ["a drag", { type: "drag", on: true }, { type: "drag", on: false }],
    ["the keyboard focus", { type: "focus", visible: true }, { type: "focus", visible: false }],
  ];
  for (const [name, on, off] of cases) {
    const clock = playing(false).send({ type: "mouse move", at: 0 }).send(on);
    clock.to(10 * AWAKE_MS);
    expect([name, clock.shown]).toEqual([name, true]);
    clock.send(off);
    expect([name, clock.shown]).toEqual([name, false]);
  }
  const dialog = playing(false).send({ type: "settings click" }).send({ type: "menu click", item: "narrator" });
  expect(dialog.state.dialog).toBe(true);
  expect(dialog.shown).toBe(true);
  // A focus that is not `:focus-visible` (a click of the mouse) does not keep them.
  expect(playing(false).send({ type: "focus", visible: false }).shown).toBe(false);
});

test("a click of the mouse on the picture plays or pauses; a tap shows the controls when they hide and hides them when they show, and never plays or pauses", () => {
  const mouse = playing(false).send({ type: "stage click", at: 0 });
  expect(mouse.effects).toEqual([{ kind: "toggle" }]);
  const touch = playing(true);
  expect(touch.state.controls.input).toBe("touch");
  touch.send({ type: "pointer down", input: "touch", control: false, at: 0 }).send({ type: "stage click", at: 0 });
  expect(touch.shown).toBe(true);
  touch.to(500).send({ type: "pointer down", input: "touch", control: false, at: 500 });
  touch.send({ type: "stage click", at: 500 });
  expect(touch.shown).toBe(false);
  // The tap that hides them takes the focus out of them.
  expect(touch.effects).toEqual([{ kind: "blur" }]);
  touch.to(1000).send({ type: "stage click", at: 1000 });
  expect(touch.shown).toBe(true);
  touch.to(1000 + AWAKE_MS);
  expect(touch.shown).toBe(false);
});

test("a touch on a control keeps the controls for 3 s more; a mouse that points takes the input back", () => {
  const clock = playing(true).send({ type: "stage click", at: 0 });
  clock.to(2000).send({ type: "pointer down", input: "touch", control: true, at: 2000 });
  clock.to(2000 + AWAKE_MS - 1);
  expect(clock.shown).toBe(true);
  clock.to(2000 + AWAKE_MS);
  expect(clock.shown).toBe(false);
  clock.send({ type: "pointer down", input: "mouse", control: false, at: clock.now });
  expect(clock.state.controls.input).toBe("mouse");
  expect(clock.shown).toBe(false);
  clock.send({ type: "mouse move", at: clock.now });
  expect(clock.shown).toBe(true);
});

test("the shortcut keys do nothing before a video is chosen; F does nothing where the browser has no full screen", () => {
  const none = new Clock(started("en")).send({ type: "shortcut", key: " ", at: 0 });
  expect(none.effects).toEqual([]);
  expect(none.state.controls.timer).toBe(false);
  const noScreen = new Clock(started("en"))
    .send({ type: "browser", touch: true, fullscreen: false })
    .send({ type: "chosen" })
    .send({ type: "shortcut", key: "f", at: 0 });
  expect(noScreen.effects).toEqual([]);
  expect(noScreen.state.canFullscreen).toBe(false);
});

test("the context menu opens at its point with the focus on Info, and closes with a click out of it or Escape; Info opens the Info dialog", () => {
  const opened = reduce(reduce(started("en"), { type: "settings click" }).state, {
    type: "context menu",
    x: 40,
    y: 30,
  });
  // The settings menu closes: one menu at a time.
  expect(opened.state.menu).toEqual({ open: false });
  expect(opened.state.context).toEqual({ x: 40, y: 30 });
  expect(opened.effects).toEqual([{ kind: "focus", target: "context" }]);
  expect(reduce(opened.state, { type: "outside click" }).state.context).toBeNull();
  expect(reduce(opened.state, { type: "settings click" }).state).toEqual({ ...opened.state, context: null });
  const escaped = reduce(opened.state, { type: "context closed" });
  expect(escaped).toEqual({
    state: { ...opened.state, context: null },
    effects: [{ kind: "focus", target: "settings" }],
  });
  const info = reduce(opened.state, { type: "info click" });
  expect(info.state.context).toBeNull();
  expect(info.state.info).toBe(true);
});

test("the Appearance row (#1214): Auto follows the browser's mode; a pick keeps the viewer's mode; the reset is Auto again, and its key goes", () => {
  const { state } = after(started("en"), kept(VIDEO), { type: "scheme", mode: "dark" });
  expect(pageMode(state)).toBe("dark");
  expect(pageMode(reduce(state, { type: "scheme", mode: "light" }).state)).toBe("light");
  // A video keeps the browser's mode as the Auto of the mode.
  const loaded = reduce(state, { type: "video", name: "v", theme: THEME }).state;
  expect(pageMode(loaded)).toBe("dark");
  const open = reduce(reduce(loaded, { type: "settings click" }).state, { type: "menu click", item: "mode" });
  expect(open.effects).toEqual(focus("mode:dark"));
  expect(items(open.state)).toEqual(["back:mode", "reset:mode", "mode:light", "mode:dark"]);
  const light = reduce(open.state, { type: "menu click", item: "mode:light" });
  expect(light.effects).toEqual([{ kind: "keep", setting: "mode" }]);
  expect(light.state.settings.mode).toEqual(viewer("light"));
  // The viewer's mode holds when the browser's mode changes.
  expect(pageMode(reduce(light.state, { type: "scheme", mode: "dark" }).state)).toBe("light");
  const reset = reduce(light.state, { type: "menu click", item: "reset:mode" });
  expect(reset.effects).toEqual([{ kind: "keep", setting: "mode" }]);
  expect(reset.state.settings.mode).toEqual(VIDEO);
  expect(pageMode(reset.state)).toBe("dark");
});

/** The end of a video with the next video "rates": the countdown runs. */
const counting = (): UiState =>
  after(started("en"), { type: "next", name: "rates", known: true }, { type: "ended", ended: true }).state;
const left = (state: UiState): number | null | undefined => state.autoplay.countdown?.left;

test("at the end of a video, the countdown goes by the clock, and its end opens the next video one time", () => {
  const start = reduce(reduce(started("en"), { type: "next", name: "rates", known: true }).state, {
    type: "ended",
    ended: true,
  });
  expect(left(start.state)).toBe(COUNTDOWN);
  const id = start.state.autoplay.countdown?.id ?? 0;
  expect(start.effects).toEqual([{ kind: "countdown", id }]);
  expect(left(reduce(start.state, { type: "countdown", id, passed: 1004 }).state)).toBe(9);
  // A hidden tab: the timer came late.
  expect(left(reduce(start.state, { type: "countdown", id, passed: 7300 }).state)).toBe(3);
  const over = reduce(start.state, { type: "countdown", id, passed: 60_000 });
  expect(over.effects).toEqual([{ kind: "choose", name: "rates" }]);
  expect(left(over.state)).toBeUndefined();
  expect(reduce(over.state, { type: "countdown", id, passed: 61_000 })).toEqual({ state: over.state, effects: [] });
});

test("the countdown needs a next video, the end of the video and the setting", () => {
  const ended: UiEvent = { type: "ended", ended: true };
  expect(left(after(started("en"), ended).state)).toBeUndefined();
  expect(left(after(started("en"), { type: "next", name: "rates", known: true }).state)).toBeUndefined();
  // The page can say later what comes next.
  expect(left(after(started("en"), ended, { type: "next", name: "rates", known: true }).state)).toBe(COUNTDOWN);
  const off = after(started("en"), { type: "autoplay click" }, { type: "next", name: "rates", known: true }, ended);
  expect(off.effects[0]).toEqual([{ kind: "keep", setting: "autoplay" }]);
  expect(setting(off.state, "autoplay")).toBe(false);
  expect(left(off.state)).toBeUndefined();
  expect(left(reduce(off.state, { type: "autoplay click" }).state)).toBe(COUNTDOWN);
});

test("Cancel, a text that the viewer writes and a video that opens stop the countdown until the next end; the switch and a move back stop it too", () => {
  const cancel = reduce(counting(), { type: "cancel click" });
  expect(left(cancel.state)).toBeUndefined();
  expect(cancel.effects).toEqual([{ kind: "focus", target: "next" }]);
  const again: UiEvent[] = [
    { type: "ended", ended: false },
    { type: "ended", ended: true },
  ];
  for (const event of [{ type: "cancel click" }, { type: "write click" }, { type: "opens" }] satisfies UiEvent[]) {
    const { state } = after(counting(), event, { type: "settings click" }, { type: "settings click" });
    expect([event.type, left(state)]).toEqual([event.type, undefined]);
    expect([event.type, left(after(state, ...again).state)]).toEqual([event.type, COUNTDOWN]);
  }
  expect(left(reduce(counting(), { type: "autoplay click" }).state)).toBeUndefined();
  expect(left(reduce(counting(), { type: "ended", ended: false }).state)).toBeUndefined();
});

test("while a menu, a dialog or another view is open, no countdown runs; when it closes, a new one starts", () => {
  for (const [open, close] of [
    [{ type: "settings click" }, { type: "outside click" }],
    [{ type: "menu click", item: "narrator" }, { type: "dialog closed" }],
    [{ type: "info click" }, { type: "info closed" }],
    [{ type: "context menu", x: 1, y: 1 }, { type: "context closed" }],
    [
      { type: "player view", shows: false },
      { type: "player view", shows: true },
    ],
  ] satisfies [UiEvent, UiEvent][]) {
    const first = counting();
    const during = reduce(first, open).state;
    expect([open.type, left(during)]).toEqual([open.type, undefined]);
    const { state } = reduce(during, close);
    expect([open.type, left(state)]).toEqual([open.type, COUNTDOWN]);
    expect(state.autoplay.countdown?.id).not.toBe(first.autoplay.countdown?.id);
  }
});

test("the switch stays while the page does not know the next video yet", () => {
  const shows = after(
    started("en"),
    { type: "next", name: "rates", known: true },
    { type: "next", name: null, known: false },
  );
  expect(shows.state.autoplay).toMatchObject({ next: null, offered: true });
  expect(reduce(shows.state, { type: "next", name: null, known: true }).state.autoplay.offered).toBe(false);
});
