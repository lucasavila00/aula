import { expect, test } from "vitest";

import { type Choice, type Speed, VIDEO, type VideoTheme, viewer } from "../../src/settings.ts";
import {
  AWAKE_MS,
  banner,
  controlsShown,
  type UiEffect,
  type ItemId,
  items,
  pageColors,
  pageMode,
  type ListPanel,
  reduce,
  rowShown,
  setting,
  start as startOn,
  type Step,
  type TabKey,
  type UiEvent,
  type UiState,
  voiceChoice,
} from "../../src/ui/state.ts";
import { CATALOG, pageVoices, started as start } from "../fixtures/catalog.ts";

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

/** The start state after the kept settings: the menu has a Narrator row. */
const twoVoices = (): UiState =>
  reduce(start("en"), {
    type: "kept",
    settings: {
      narrator: VIDEO,
      captions: VIDEO,
      captionColors: VIDEO,
      captionWords: VIDEO,
      speed: VIDEO,
      pauses: VIDEO,
      mix: VIDEO,
      mode: VIDEO,
    },
  }).state;

/** The kept settings: the captions at the video's value, the narrator `narrator` and the speed
 * `speed`. */
const kept = (narrator: Choice<string>, speed: Choice<Speed>): UiEvent => ({
  type: "kept",
  settings: {
    narrator,
    captions: VIDEO,
    captionColors: VIDEO,
    captionWords: VIDEO,
    speed,
    pauses: VIDEO,
    mix: VIDEO,
    mode: VIDEO,
  },
});

/** The fields of the theme of a video that recommends `narrator`, with the default captions; null
 * for a video that the build has not loaded. */
const themeOf = (narrator: string | null | undefined): VideoTheme | null | undefined =>
  narrator == null
    ? null
    : {
        narrator,
        captions: { on: true, size: "medium", colors: "white-on-dark" },
        pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
        mode: "viewer",
        page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
        background: "#0F1318",
      };

/** The state of an isolated page on fixtures/voice-phonon (it recommends Maeve), with the kept
 * narrator `narrator`. */
const onMaeve = (narrator?: Choice<string> | null | undefined): UiState =>
  after(start("en"), kept(narrator == null ? VIDEO : narrator, VIDEO), {
    type: "video",
    name: "voice-phonon",
    theme: themeOf("phonon/maeve"),
  }).state;

/** The id of the pick that downloads in `state`. */
const pickId = (state: UiState): number => {
  if (state.picking == null) throw new Error("no pick downloads");
  return state.picking.id;
};

test("the start state: the menu closed, each setting at the video's value (the captions on at medium size, the speed 1, aula-voice), the sound on at full volume, no dialog and no context menu, the controls shown, the Chapters tab selected", () => {
  expect(start("en")).toEqual({
    menu: { open: false },
    settings: {
      narrator: VIDEO,
      captions: VIDEO,
      captionColors: VIDEO,
      captionWords: VIDEO,
      speed: VIDEO,
      pauses: VIDEO,
      mix: VIDEO,
      mode: VIDEO,
    },
    language: "en",
    voices: pageVoices("en"),
    hostNarrator: null,
    page: "full",
    catalog: CATALOG,
    videoValues: {
      narrator: "aula/emma",
      captions: { on: true, size: "medium" },
      captionColors: "white-on-dark",
      captionWords: false,
      speed: 1,
      pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
      mix: CATALOG.mix,
      mode: "light",
    },
    muted: false,
    volume: 1,
    dialog: false,
    info: false,
    context: null,
    video: null,
    look: null,
    answered: [],
    picking: null,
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
    manyVideos: true,
    playlist: false,
    canFullscreen: false,
    chosen: false,
  });
});

test("the button and 'Show' of the menu are one setting: each changes what the other shows", () => {
  const { state, effects } = after(start("en"), { type: "menu click", item: "show:off" });
  expect(setting(state, "captions").on).toBe(false);
  expect(effects).toEqual([KEEP]);
  // The button after "Off" of the menu turns them on.
  expect(setting(reduce(state, { type: "captions click" }).state, "captions").on).toBe(true);
  // "On" of the menu after the button.
  const on = after(start("en"), { type: "captions click" }, { type: "menu click", item: "show:on" });
  expect(on.state).toEqual({
    ...start("en"),
    settings: { ...start("en").settings, captions: viewer({ on: true, size: "medium" }) },
  });
  expect(on.effects).toEqual([KEEP, KEEP]);
});

test("the Highlight spoken word submenu: On and Off are the viewer's value, and 'Auto: the video's value' the video's; each is kept", () => {
  const keep = [{ kind: "keep", setting: "captionWords" }];
  const on = after(start("en"), { type: "menu click", item: "words" }, { type: "menu click", item: "words:on" });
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
    start("en"),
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
  const { state, effects } = after(start("en"), { type: "captions click" }, { type: "menu click", item: "size:large" });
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

test("items: none while the menu is closed; the rows of the main panel, with the Narrator row; the Advanced submenu; the submenus", () => {
  expect(items(start("en"))).toEqual([]);
  expect(items(reduce(start("en"), { type: "settings click" }).state)).toEqual([
    "captions",
    "narrator",
    "speed",
    "advanced",
    "info",
  ]);
  const open = reduce(twoVoices(), { type: "settings click" }).state;
  expect(items(open)).toEqual(["captions", "narrator", "speed", "advanced", "info"]);
  expect(items(reduce(open, { type: "menu click", item: "advanced" }).state)).toEqual([
    "back:advanced",
    "words",
    "colors",
    "pauses",
    "mix",
    "mode",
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
  ]);
  expect(items(reduce(open, { type: "menu click", item: "pauses" }).state)).toEqual([
    "back:pauses",
    "reset:pauses",
    "pause:paragraph",
    "pause:sentence",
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
  const main = reduce(twoVoices(), { type: "settings click" }).state;
  expect(reduce(main, key("ArrowDown", "captions")).effects).toEqual(focus("narrator"));
  expect(reduce(main, key("ArrowDown", "narrator")).effects).toEqual(focus("speed"));
  expect(reduce(main, key("ArrowDown", "speed")).effects).toEqual(focus("advanced"));
  expect(reduce(main, key("ArrowDown", "advanced")).effects).toEqual(focus("info"));
  expect(reduce(main, key("ArrowDown", "info")).effects).toEqual(focus("captions"));
  expect(reduce(main, key("ArrowUp", "captions")).effects).toEqual(focus("info"));
  expect(reduce(main, key("ArrowUp", "info")).effects).toEqual(focus("advanced"));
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
  const main = reduce(twoVoices(), { type: "settings click" }).state;
  const right = reduce(main, key("ArrowRight", "advanced"));
  expect(right.state.menu).toEqual({ open: true, panel: "advanced" });
  expect(right.effects).toEqual(focus("words"));
  expect(reduce(main, { type: "menu click", item: "advanced" })).toEqual(right);
  // Up and Down move in the Advanced submenu, and wrap.
  expect(reduce(right.state, key("ArrowDown", "mode")).effects).toEqual(focus("back:advanced"));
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
  const pauses = reduce(right.state, { type: "menu click", item: "pauses" });
  expect(pauses.effects).toEqual(focus("pause:paragraph"));
  expect(reduce(pauses.state, { type: "menu click", item: "back:pauses" })).toEqual({
    state: right.state,
    effects: focus("pauses"),
  });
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
    narrator: "phonon/maeve",
    captions: { on: false, size: "large", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#0F1318",
  };
  const { state, effects } = after(start("en"), kept(VIDEO, VIDEO), { type: "video", name: "quiet", theme });
  expect(effects).toEqual([[], []]);
  expect(setting(state, "captions")).toEqual({ on: false, size: "large" });
  expect(setting(state, "speed")).toBe(1);
  expect(setting(state, "narrator")).toBe("phonon/maeve");
  // The next video gives its own value; the viewer's value holds for each video.
  const next = reduce(state, { type: "video", name: "loud", theme: themeOf("aula/emma") }).state;
  expect(setting(next, "captions")).toEqual({ on: true, size: "medium" });
  const picked = reduce(state, { type: "menu click", item: "size:small" }).state;
  expect(
    setting(reduce(picked, { type: "video", name: "loud", theme: themeOf("aula/emma") }).state, "captions"),
  ).toEqual({
    on: true,
    size: "small",
  });
});

test("'Auto: the video's value' of the Captions and the Speed submenus sets the video's value, and keeps it (its key goes)", () => {
  const theme: VideoTheme = {
    narrator: "aula/emma",
    captions: { on: false, size: "small", colors: "white-on-dark" },
    pauses: { paragraphPauseSeconds: 2, sentencePauseSeconds: 1 },
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    background: "#0F1318",
  };
  const state = after(
    start("en"),
    kept(VIDEO, viewer(2)),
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

test("the kept speed is the speed of the state, with no effect", () => {
  const read = reduce(start("en"), kept(VIDEO, viewer(1.75)));
  expect(setting(read.state, "speed")).toBe(1.75);
  expect(read.effects).toEqual([]);
});

test("Tab and a click out of the menu close it, with no move of the focus; Escape gives the focus to the settings button", () => {
  const sub = after(start("en"), { type: "settings click" }, { type: "menu click", item: "captions" }).state;
  expect(reduce(sub, key("Tab", "show:on"))).toEqual({ state: start("en"), effects: [] });
  expect(reduce(sub, { type: "outside click" })).toEqual({ state: start("en"), effects: [] });
  expect(reduce(sub, key("Escape", "show:on"))).toEqual({ state: start("en"), effects: focus("settings") });
  // A click out of a closed menu, and a key while it is closed, change nothing.
  expect(reduce(start("en"), { type: "outside click" })).toEqual({ state: start("en"), effects: [] });
  expect(reduce(start("en"), key("Escape", null))).toEqual({ state: start("en"), effects: [] });
});

test("the kept settings are the state, with no effect: the app read them from the store", () => {
  const { state, effects } = after(start("en"), {
    type: "kept",
    settings: {
      narrator: viewer("phonon/hugh"),
      captions: viewer({ on: false, size: "small" }),
      captionColors: VIDEO,
      captionWords: viewer(true),
      speed: VIDEO,
      pauses: VIDEO,
      mix: VIDEO,
      mode: VIDEO,
    },
  });
  expect(effects).toEqual([[]]);
  expect(setting(state, "captions")).toEqual({ on: false, size: "small" });
  expect(setting(state, "captionWords")).toBe(true);
  // The first build of the page uses this setting: it asks for no other voice.
  expect(voiceChoice(state)).toEqual({ picked: "phonon/hugh" });
  expect(state.settings.narrator).toEqual(viewer("phonon/hugh"));
  expect(voiceChoice(after(start("en"), kept(VIDEO, VIDEO)).state)).toEqual({ picked: null });
});

test("the Narrator row shows on a page with a voice to pick: at the start, and after the kept settings", () => {
  expect(rowShown(start("en"), "narrator")).toBe(true);
  expect(rowShown(twoVoices(), "narrator")).toBe(true);
  expect(items(reduce(twoVoices(), { type: "settings click" }).state)).toContain("narrator");
});

/** The video two-columns of aula/emma on the player `page`, with the voices aula/emma and
 * cloud-aura2/pandora, and cloud-aura2/pandora picked. */
const onCloudVoice = (page: "full" | "lite"): UiState =>
  after(
    startOn("en", ["aula/emma", "cloud-aura2/pandora"], page, CATALOG, null),
    kept(viewer("cloud-aura2/pandora"), VIDEO),
    {
      type: "video",
      name: "two-columns",
      theme: themeOf("aula/emma"),
    },
  ).state;

test("the narrator of the host starts the player and is 'Use recommended' for every video; a kept voice wins; with none, the video's voice", () => {
  const cloud = (narrator: Choice<string>, hostNarrator: string | null | undefined): UiState =>
    after(
      startOn("en", ["aula/emma", "cloud-aura2/pandora", "phonon/maeve"], "full", CATALOG, hostNarrator),
      kept(narrator, VIDEO),
      { type: "video", name: "voice-phonon", theme: themeOf("phonon/maeve") },
    ).state;
  const first = cloud(VIDEO, "cloud-aura2/pandora");
  expect(first.videoValues.narrator).toBe("cloud-aura2/pandora");
  expect(voiceChoice(first)).toEqual({ picked: "cloud-aura2/pandora" });
  expect(banner(first)).toBeNull();
  // "Use recommended" changes at once: no download of the video's Phonon voice.
  const used = after(cloud(viewer("aula/emma"), "cloud-aura2/pandora"), { type: "voice click", picked: null });
  expect(used.effects[0]).toContainEqual({ kind: "expect", voice: "cloud-aura2/pandora" });
  expect(used.effects[0]).toContainEqual({ kind: "use voice", choice: { picked: "cloud-aura2/pandora" } });
  expect(used.state.settings.narrator).toEqual(VIDEO);
  // The kept voice of a viewer wins, and the banner offers the narrator of the host.
  const maeve = cloud(viewer("phonon/maeve"), "cloud-aura2/pandora");
  expect(voiceChoice(maeve)).toEqual({ picked: "phonon/maeve" });
  expect(banner(maeve)).toEqual({ recommended: "cloud-aura2/pandora", picked: "phonon/maeve" });
  // With no narrator of the host, a voice of aula-cloud among the voices changes nothing.
  const none = cloud(VIDEO, null);
  expect(voiceChoice(none)).toEqual({ picked: null });
  expect(none.videoValues.narrator).toBe("phonon/maeve");
});

test("the player lite has no Narrator row and no banner, even with the video's voice on the page", () => {
  const full = onCloudVoice("full");
  expect(rowShown(full, "narrator")).toBe(true);
  expect(banner(full)).toEqual({ recommended: "aula/emma", picked: "cloud-aura2/pandora" });
  const lite = onCloudVoice("lite");
  expect(voiceChoice(lite)).toEqual({ picked: "cloud-aura2/pandora" });
  expect(rowShown(lite, "narrator")).toBe(false);
  expect(items(reduce(lite, { type: "settings click" }).state)).not.toContain("narrator");
  expect(banner(lite)).toBeNull();
});

test("'Use recommended' of a Phonon recommended voice downloads it, then keeps the default setting", () => {
  const picked = after(onMaeve(viewer("aula/emma")), { type: "voice click", picked: null });
  const id = pickId(picked.state);
  expect(picked.effects[0]).toContainEqual({ kind: "prepare", id, voice: "phonon/maeve" });
  const ready = reduce(picked.state, { type: "prepared", id });
  expect(ready.state.settings.narrator).toEqual(VIDEO);
  expect(ready.effects).toContainEqual(KEEP_NARRATOR);
});

test("Cancel during a pick stops it, and keeps the voice that played; its result then changes nothing", () => {
  const picked = after(onMaeve(), { type: "voice click", picked: "phonon/hugh" });
  const id = pickId(picked.state);
  const cancelled = reduce(picked.state, { type: "cancel click" });
  expect(cancelled.state.picking).toBeNull();
  expect(voiceChoice(cancelled.state).picked).toBeNull();
  expect(cancelled.effects).toEqual([{ kind: "cancel load" }, { kind: "expect", voice: null }]);
  expect(reduce(cancelled.state, { type: "prepared", id }).state).toEqual(cancelled.state);
});

test("Cancel during the load of the recommended voice plays the video with aula-voice, and keeps no setting", () => {
  const { state, effects } = after(onMaeve(), { type: "cancel click" });
  expect(voiceChoice(state).picked).toBe("aula/emma");
  expect(effects).toEqual([
    [
      { kind: "cancel load" },
      { kind: "expect", voice: "aula/emma" },
      { kind: "use voice", choice: { picked: "aula/emma" } },
    ],
  ]);
  // No `keep`: the stored setting stays "Use recommended", so a reload is back on it.
  expect(effects.flat().some((effect) => effect.kind === "keep")).toBe(false);
});

test("the banner shows a picked voice that is not the recommended voice, until the viewer answers for the video", () => {
  const state = onMaeve(viewer("aula/emma"));
  expect(banner(state)).toEqual({ recommended: "phonon/maeve", picked: "aula/emma" });
  // "Keep" hides it for this video, and keeps the setting as it is.
  const keep = reduce(state, { type: "banner keep click" });
  expect(banner(keep.state)).toBeNull();
  expect(keep.effects).toEqual([]);
  expect(voiceChoice(keep.state)).toEqual(voiceChoice(state));
  // A reload (a new state) shows it again, and so does another video.
  expect(banner(onMaeve(viewer("aula/emma")))).not.toBeNull();
  const other = reduce(keep.state, { type: "video", name: "another", theme: themeOf("phonon/maeve") }).state;
  expect(banner(other)).toEqual({ recommended: "phonon/maeve", picked: "aula/emma" });
});

test("'Use <recommended>' of the banner sets 'Use recommended', and the video plays the recommended voice", () => {
  const state = after(start("en"), kept(viewer("phonon/hugh"), VIDEO), {
    type: "video",
    name: "start-here",
    theme: themeOf("aula/emma"),
  }).state;
  expect(banner(state)).toEqual({ recommended: "aula/emma", picked: "phonon/hugh" });
  const use = reduce(state, { type: "banner use click" });
  expect(banner(use.state)).toBeNull();
  expect(use.state.settings.narrator).toEqual(VIDEO);
  expect(use.effects).toEqual([
    { kind: "expect", voice: "aula/emma" },
    KEEP_NARRATOR,
    { kind: "use voice", choice: { picked: null } },
  ]);
  // The next video has no banner: the setting is "Use recommended".
  expect(
    banner(reduce(use.state, { type: "video", name: "next-steps", theme: themeOf("aula/emma") }).state),
  ).toBeNull();
});

test("'Use aula-voice' under the indicator is the pick of aula-voice in the dialog, and answers the banner", () => {
  const use = reduce(onMaeve(viewer("phonon/hugh")), { type: "slow click" });
  expect(use.effects).toEqual([
    { kind: "expect", voice: "aula/emma" },
    KEEP_NARRATOR,
    { kind: "use voice", choice: { picked: "aula/emma" } },
  ]);
  expect(voiceChoice(use.state).picked).toBe("aula/emma");
  // The banner of #1038 does not show for this video: the viewer answered.
  expect(banner(use.state)).toBeNull();
});

test("no banner for the recommended voice, or for a project with none", () => {
  expect(banner(onMaeve(viewer("phonon/maeve")))).toBeNull();
  expect(banner(onMaeve())).toBeNull();
  const none = after(start("en"), kept(viewer("aula/emma"), VIDEO), {
    type: "video",
    name: "x",
    theme: themeOf(null),
  });
  expect(banner(none.state)).toBeNull();
  // A picked voice that is not the recommended one always has a banner, and its setting stays.
  const site = after(
    start("en"),
    {
      type: "kept",
      settings: {
        narrator: viewer("aula/emma"),
        captions: VIDEO,
        captionColors: VIDEO,
        captionWords: VIDEO,
        speed: VIDEO,
        pauses: VIDEO,
        mix: VIDEO,
        mode: VIDEO,
      },
    },
    { type: "video", name: "voice-phonon", theme: themeOf("phonon/maeve") },
  );
  expect(banner(site.state)).toEqual({ recommended: "phonon/maeve", picked: "aula/emma" });
  expect(voiceChoice(site.state).picked).toBe("aula/emma");
  expect(site.effects.flat()).toEqual([]);
});

test("a video with no recommended voice keeps the recommended voice of the build", () => {
  expect(after(onMaeve(), { type: "video", name: "x", theme: themeOf(null) }).state.videoValues.narrator).toBe(
    "phonon/maeve",
  );
});

test("a toast hides at the end of its time; the end of an older toast changes nothing", () => {
  const one = reduce(onMaeve(), { type: "lock failed" }).state;
  const two = reduce(one, { type: "lock failed" }).state;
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
    { type: "banner keep click" },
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
  new Clock(start("en"))
    .send({ type: "browser", touch, fullscreen: true, columns: false })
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
  const none = new Clock(start("en")).send({ type: "shortcut", key: " ", at: 0 });
  expect(none.effects).toEqual([]);
  expect(none.state.controls.timer).toBe(false);
  const noScreen = new Clock(start("en"))
    .send({ type: "browser", touch: true, fullscreen: false, columns: false })
    .send({ type: "chosen" })
    .send({ type: "shortcut", key: "f", at: 0 });
  expect(noScreen.effects).toEqual([]);
  expect(noScreen.state.canFullscreen).toBe(false);
});

/** The step of the key `pressed` on the tab `at`. */
const tabKey = (at: ListPanel, pressed: TabKey, state: UiState): Step =>
  reduce(state, { type: "tab key", key: pressed, at });

/** The tab that the key `pressed` on the tab `at` selects, and the effects. */
const tabStep = (at: ListPanel, pressed: TabKey): [ListPanel, readonly UiEffect[]] => {
  const { state, effects } = tabKey(at, pressed, start("en"));
  return [state.tab, effects];
};

test("the keys of the tab list select at once and move the focus between the two tabs of the video: Left and Right wrap, Home and End go to the ends", () => {
  expect(tabStep("chapters", "ArrowRight")).toEqual(["transcript", [{ kind: "focus", target: "tab:transcript" }]]);
  expect(tabStep("transcript", "ArrowRight")).toEqual(["chapters", [{ kind: "focus", target: "tab:chapters" }]]);
  expect(tabStep("chapters", "ArrowLeft")).toEqual(["transcript", [{ kind: "focus", target: "tab:transcript" }]]);
  expect(tabStep("transcript", "Home")).toEqual(["chapters", [{ kind: "focus", target: "tab:chapters" }]]);
  expect(tabStep("chapters", "End")).toEqual(["transcript", [{ kind: "focus", target: "tab:transcript" }]]);
});

/** The playlist box after the first "browser" event, in the wide layout (`columns`) or not. */
const startedOpen = (columns: boolean): boolean =>
  reduce(start("en"), { type: "browser", touch: false, fullscreen: true, columns }).state.playlist;

test("the playlist box starts open in the wide layout, and closed in the others", () => {
  expect(startedOpen(true)).toBe(true);
  expect(startedOpen(false)).toBe(false);
});

test("a list of one video has no playlist box: an open box closes", () => {
  const open = reduce(start("en"), { type: "playlist click" }).state;
  const one = reduce(open, { type: "videos", many: false }).state;
  expect(one.manyVideos).toBe(false);
  expect(one.playlist).toBe(false);
  expect(reduce(open, { type: "videos", many: true }).state.playlist).toBe(true);
});

test("the context menu opens at its point with the focus on Info, and closes with a click out of it or Escape; Info opens the Info dialog", () => {
  const opened = reduce(reduce(start("en"), { type: "settings click" }).state, { type: "context menu", x: 40, y: 30 });
  // The settings menu closes: one menu at a time.
  expect(opened.state.menu).toEqual({ open: false });
  expect(opened.state.context).toEqual({ x: 40, y: 30 });
  expect(opened.effects).toEqual([{ kind: "focus", target: "context" }]);
  expect(reduce(opened.state, { type: "outside click" }).state.context).toBeNull();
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
  const { state } = after(start("en"), kept(VIDEO, VIDEO), { type: "scheme", mode: "dark" });
  expect(pageMode(state)).toBe("dark");
  expect(pageMode(reduce(state, { type: "scheme", mode: "light" }).state)).toBe("light");
  // A video keeps the browser's mode as the Auto of the mode.
  const loaded = reduce(state, { type: "video", name: "v", theme: themeOf("aula/emma") }).state;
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

test("a video that forces a mode wins over the viewer's mode, and the menu has no Appearance row", () => {
  const dark = after(start("en"), kept(VIDEO, VIDEO), { type: "menu click", item: "mode:dark" }).state;
  const theme = themeOf("aula/emma");
  const forced = reduce(dark, { type: "video", name: "paper", theme: theme && { ...theme, mode: "light" } }).state;
  expect(pageMode(forced)).toBe("light");
  expect(forced.settings.mode).toEqual(viewer("dark"));
  /** The items of the Advanced submenu of `state`. */
  const advanced = (state: UiState): readonly ItemId[] =>
    items(after(state, { type: "settings click" }, { type: "menu click", item: "advanced" }).state);
  expect(advanced(forced)).not.toContain("mode");
  // The next video lets the viewer choose again.
  const free = reduce(forced, { type: "video", name: "next", theme }).state;
  expect(pageMode(free)).toBe("dark");
  expect(advanced(free)).toContain("mode");
});

test("the colours of the page follow the theme of the video: the accent of its mode, and the background of its picture (#1157)", () => {
  const loaded = after(start("en"), kept(VIDEO, VIDEO));
  expect(pageColors(loaded.state)).toBeNull();
  const base = themeOf("aula/emma");
  if (base == null) throw new Error("no theme");
  const paper: VideoTheme = {
    ...base,
    page: { accent: { light: "#B4432C", dark: "#F0A080" }, article: true, slides: true },
    background: "#F6F1E7",
  };
  const shown = after(loaded.state, { type: "video", name: "paper", theme: paper }).state;
  expect(pageColors(shown)).toEqual({ accent: "#B4432C", stage: "#F6F1E7" });
  const dark = reduce(shown, { type: "scheme", mode: "dark" }).state;
  expect(pageColors(dark)).toEqual({ accent: "#F0A080", stage: "#F6F1E7" });
  // The next video keeps the colours while it loads, then takes its own.
  const loading = reduce(dark, { type: "video", name: "next", theme: null }).state;
  expect(pageColors(loading)).toEqual({ accent: "#F0A080", stage: "#F6F1E7" });
  const next = reduce(loading, { type: "video", name: "next", theme: base }).state;
  expect(pageColors(next)).toEqual({ accent: "#8AB4F8", stage: "#0F1318" });
});
