// The settings menu, the dialog of the voices and the Info dialog (#987, #1203, #1281): React
// components in the player box, through a portal into `.player` (the player's container element),
// so they show in full screen and keep the place and the sheet and viewport-cover layouts that
// app.css encodes. The player island itself stays TypeScript/DOM (view.ts). The UI state
// (src/ui/state.ts) is the one store (`Shell.ui`): each component selects it and sends the same
// `UiEvent`s the hand-written rendering sent (`menu click`, `menu key`, `field change`,
// `voice click`, `dialog closed`, `info closed`). The rows, notes, options and resets come from
// the tables of settings.ts (`MENU_ROWS`, `MENU_OPTIONS`): no row list, option list, id or label
// is copied here. The focus requests of the state (`playerFocus` of the shell, as the side
// column's in side.tsx) move the focus after this render, when the panel or dialog that shows
// is in the DOM.

import { useSelector } from "@tanstack/react-store";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import {
  DEFAULT_NARRATION_LANGUAGE,
  NARRATION_LANGUAGES,
  NARRATORS,
  type NarrationLanguage,
  nonCommercial,
  type Voice,
  voices as allVoices,
} from "@beff/aula-core";
import type { MusicMix } from "@beff/aula-narration";

import { commitUrl, shortCommit } from "../build-tag.ts";
import { AULA_URL } from "../markup.ts";
import type { KeptCaptions } from "../parsers.ts";
import {
  MENU_OPTIONS,
  MENU_ROWS,
  type MenuOption,
  type MenuRowId,
  type SettingName,
  type SettingValues,
} from "../settings.ts";
import {
  fieldValue,
  isField,
  isItem,
  type ItemId,
  MENU_KEYS,
  type MenuKey,
  type Panel,
  rowShown,
  setting,
  type UiEvent,
  type UiState,
} from "../ui/state.ts";
import { useShell } from "./context.ts";
import { type Pauses, fill, type UiStrings } from "@beff/aula-video";

/** A row whose submenu is a group of options. */
type OptionsRow = keyof typeof MENU_OPTIONS;

/** True when `id` is a row of the menu. */
const isRow = (id: string): id is MenuRowId => id in MENU_ROWS;

/** The rows of the panel `panel`, in the order of the menu. */
const rowsIn = (panel: "main" | "advanced"): MenuRowId[] =>
  Object.keys(MENU_ROWS)
    .filter(isRow)
    .filter((row) => MENU_ROWS[row].panel === panel);

/** The option panels, in the order of the table. */
const OPTION_ROWS: readonly OptionsRow[] = Object.keys(MENU_OPTIONS).filter(
  (id): id is OptionsRow => id in MENU_OPTIONS,
);

/** The name of the menu with each panel: the label of its row, or "Settings" for the main panel
 * (#1459: in the language of the page, from its text). */
const panelName = (panel: Panel, strings: UiStrings): string =>
  panel === "main" ? strings.controls.settings : strings.menu.rows[panel];

/** The label of the row `id` in the language of `text` (#1459). */
const rowLabel = (strings: UiStrings, id: MenuRowId): string => strings.menu.rows[id];

/** The label of `option` in the language of `text` (#1459): the table's, else the option's own
 * (the speeds, the same in both languages). */
const optionLabel = (strings: UiStrings, option: MenuOption<unknown>): string => {
  const options: Readonly<Record<string, string>> = strings.menu.options;
  return options[option.id] ?? option.label;
};

/** The label of the option of `options` whose value is `value`, in the language of `text`. */
function valueLabel<T>(strings: UiStrings, options: readonly MenuOption<T>[], value: T): string {
  const found = options.find((option) => option.value === value);
  return found == null ? String(value) : optionLabel(strings, found);
}

/** True when `key` is a key of the open menu that the state handles. */
const isMenuKey = (key: string): key is MenuKey => MENU_KEYS.some((known) => known === key);

/** The id of the item `element` is in, or null. */
const itemOf = (element: Element | null | undefined): ItemId | null | undefined => {
  const id = element?.closest("[data-item]")?.getAttribute("data-item");
  if (id == null) return null;
  if (!isItem(id)) throw new Error(`the menu has an item that the UI does not know: ${id}`);
  return id;
};

/** True or false when the item `item` is a radio item of a submenu (the Captions, the Caption
 * colours, the Highlight spoken word, the Speed, the Appearance) and is
 * checked in `state`; null for the other items. */
const checked = (state: UiState, item: ItemId): boolean | null | undefined => {
  const captions = setting(state, "captions");
  const speed = setting(state, "speed");
  if (item === "show:on") return captions.on;
  if (item === "show:off") return !captions.on;
  if (item.startsWith("size:")) return item === `size:${captions.size}`;
  if (item.startsWith("speed:")) return item === `speed:${speed}`;
  if (item.startsWith("colors:")) return item === `colors:${setting(state, "captionColors")}`;
  if (item === "words:on") return setting(state, "captionWords");
  if (item === "words:off") return !setting(state, "captionWords");
  if (item.startsWith("mode:")) return item === `mode:${setting(state, "mode")}`;
  return null;
};

/** The label of the option of `options` whose value is `value`. */
function labelOf<T>(options: readonly MenuOption<T>[], value: T): string {
  return options.find((option) => option.value === value)?.label ?? String(value);
}

/** The text of the captions: "On · Medium" or "Off", in the language of `text` (#1459). */
const captionsText = (strings: UiStrings, { on, size }: KeptCaptions): string =>
  on
    ? `${valueLabel(strings, MENU_OPTIONS.captions[0].options, on)} · ${valueLabel(strings, MENU_OPTIONS.captions[1].options, size)}`
    : valueLabel(strings, MENU_OPTIONS.captions[0].options, on);

/** The text of the pauses: "2 s · 1 s" (between paragraphs, then between sentences). */
const pausesText = ({ paragraphPauseSeconds, sentencePauseSeconds }: Pauses): string =>
  `${String(paragraphPauseSeconds)} s · ${String(sentencePauseSeconds)} s`;

/** The text of the mix: its level, "Level -12.6 dB", in the language of `text` (#1459). */
const mixText = (strings: UiStrings, { levelDb }: MusicMix): string => fill(strings.menu.level, { value: levelDb });

/** The text of the value of each setting in the menu: the label of its option in the table of the
 * settings, or its own text (the captions, the pauses, the mix and the narrator). */
const texts = (strings: UiStrings): { [K in SettingName]: (value: SettingValues[K]) => string } => ({
  narrator: (voice) => NARRATORS[voice].name,
  captions: (value) => captionsText(strings, value),
  captionColors: (colors) => valueLabel(strings, MENU_OPTIONS.colors[0].options, colors),
  captionWords: (on) => valueLabel(strings, MENU_OPTIONS.words[0].options, on),
  speed: (speed) => labelOf(MENU_OPTIONS.speed[0].options, speed),
  pauses: pausesText,
  mix: (value) => mixText(strings, value),
  mode: (mode) => valueLabel(strings, MENU_OPTIONS.mode[0].options, mode),
});

/** The text of the value `value` of the setting `name`, in the language of `text`. */
function valueText<K extends SettingName>(strings: UiStrings, name: K, value: SettingValues[K]): string {
  return texts(strings)[name](value);
}

/** The text of the video's value of the setting `name`. */
const videoText = (state: UiState, name: SettingName, strings: UiStrings): string =>
  valueText(strings, name, state.videoValues[name]);

/** The chevron of a row that opens a panel. */
const Chevron = () => (
  <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);

/** The chevron of the Back row. */
const ChevronBack = () => (
  <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M15 6l-6 6 6 6" />
  </svg>
);

/** The close cross of a dialog. */
const Close = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** Shows the setting `name` in its row of a panel of the menu: "Auto · <value>" for the video's
 * value, else the viewer's value alone, with a mark (`data-choice="viewer"`, app.css). The row
 * is one line: a value that is too long ends with "…" (app.css), so the full text is the name of
 * the row and its tooltip: "Narrator: Auto · aula-voice". */
function rowValue(
  state: UiState,
  id: MenuRowId,
  strings: UiStrings,
): { value: string; label: string; choice: string } | null | undefined {
  const entry = MENU_ROWS[id];
  if (!("setting" in entry)) return null;
  const name = entry.setting;
  const shown = valueText(strings, name, setting(state, name));
  const choice = state.settings[name]._tag;
  const value = choice === "video" ? fill(strings.menu.autoValue, { value: shown }) : shown;
  return { value, label: fill(strings.menu.rowValue, { label: rowLabel(strings, id), value }), choice };
}

/** A row of a panel of the settings menu: its label, its value (a row with a setting), and the
 * submenu (or, for the narrator, the dialog) that it opens. A row with a submenu describes itself
 * with the note of that submenu (#1266). */
function MenuRow({ state, id, strings }: { state: UiState; id: MenuRowId; strings: UiStrings }) {
  const entry = MENU_ROWS[id];
  const dialog = id === "narrator";
  const shown = rowValue(state, id, strings);
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup={dialog ? "dialog" : "menu"}
      tabIndex={-1}
      data-open={id}
      data-item={id}
      aria-describedby={"note" in entry ? `settings-note-${id}` : undefined}
      aria-label={shown?.label}
      title={shown?.label}
      data-choice={shown?.choice}
      hidden={!rowShown(state, id)}
    >
      <span className="name">{rowLabel(strings, id)}</span>
      <span className="value">{shown?.value}</span>
      <Chevron />
    </button>
  );
}

/** The Back row of the submenu `id`. */
function Back({ id, strings }: { id: MenuRowId; strings: UiStrings }) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className="back"
      data-item={`back:${id}`}
      aria-label={fill(strings.menu.backTo, { label: rowLabel(strings, id) })}
    >
      <ChevronBack />
      {rowLabel(strings, id)}
    </button>
  );
}

/** The note at the top of the submenu `id` (#1266): what the setting does. It is not a menu item,
 * so Up and Down skip it; `aria-hidden` keeps it out of the menu's children, and the row that
 * opens the submenu and the menu itself read it through `aria-describedby`. */
function Note({ id, strings }: { id: MenuRowId; strings: UiStrings }) {
  const entry = MENU_ROWS[id];
  const notes: Readonly<Record<string, string>> = strings.menu.notes;
  return "note" in entry ? (
    <p className="settings-note" id={`settings-note-${id}`} aria-hidden="true">
      {notes[id] ?? entry.note}
    </p>
  ) : null;
}

/** The reset ("Auto: …") row of the submenu `id`: the mode's Auto is the browser's mode (#1214);
 * each other setting's Auto is the video's value. */
function Reset({ state, id, strings }: { state: UiState; id: MenuRowId; strings: UiStrings }) {
  const entry = MENU_ROWS[id];
  if (!("setting" in entry)) return null;
  const shown = videoText(state, entry.setting, strings);
  return (
    <button type="button" role="menuitem" tabIndex={-1} data-item={`reset:${id}`}>
      {id === "mode"
        ? fill(strings.menu.resetBrowser, { value: shown })
        : fill(strings.menu.resetVideo, { value: shown })}
    </button>
  );
}

/** A number field of the Pauses or the Music submenu. Its number is the value of its setting in
 * the state; while the viewer types, the state does not change (its change, on leaving the field
 * or with Enter, sends `field change`), so the field keeps its typed text: a new number from the
 * state writes it only when the field does not have the focus, and leaving the field writes the
 * number of the state (as the hand-written render did). */
function NumberField({
  state,
  id,
  label,
  min,
}: {
  state: UiState;
  id: ItemId;
  label: string;
  min?: number | null | undefined;
}) {
  if (!isField(id)) throw new Error(`the menu has no field ${id}`);
  const value = String(fieldValue(state, id));
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const field = ref.current;
    if (field != null && field !== field.ownerDocument.activeElement) field.value = value;
  }, [value]);
  return (
    <label className="field">
      <span className="name">{label}</span>
      <input
        ref={ref}
        type="number"
        tabIndex={-1}
        data-item={id}
        defaultValue={value}
        min={min == null ? undefined : min}
        step="0.1"
        onBlur={(event) => {
          event.currentTarget.value = value;
        }}
      />
    </label>
  );
}

/** The submenu of the row `id`: Back, its note, the reset, and its groups of options. */
function OptionsPanel({
  state,
  id,
  hidden,
  strings,
}: {
  state: UiState;
  id: OptionsRow;
  hidden: boolean;
  strings: UiStrings;
}) {
  const groups = MENU_OPTIONS[id];
  const groupLabel = (index: number): string =>
    id === "captions" ? (index === 0 ? strings.menu.groups.show : strings.menu.groups.size) : rowLabel(strings, id);
  return (
    <div className="panel" data-panel={id} hidden={hidden}>
      <Back id={id} strings={strings} />
      <Note id={id} strings={strings} />
      <Reset state={state} id={id} strings={strings} />
      {groups.map((group, index) => (
        <div key={group.label} role="group" aria-label={groupLabel(index)}>
          {groups.length > 1 ? (
            <span className="settings-group" aria-hidden="true">
              {groupLabel(index)}
            </span>
          ) : null}
          {group.options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={checked(state, option.id) ?? false}
              data-item={option.id}
            >
              {optionLabel(strings, option)}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The submenu of the pauses: a field for each pause, in seconds. */
function PausesPanel({ state, hidden, strings }: { state: UiState; hidden: boolean; strings: UiStrings }) {
  return (
    <div className="panel" data-panel="pauses" hidden={hidden}>
      <Back id="pauses" strings={strings} />
      <Note id="pauses" strings={strings} />
      <Reset state={state} id="pauses" strings={strings} />
      <div role="group" aria-label={rowLabel(strings, "pauses")}>
        <NumberField state={state} id="pause:paragraph" label={strings.menu.betweenParagraphs} min={0} />
        <NumberField state={state} id="pause:sentence" label={strings.menu.betweenSentences} min={0} />
      </div>
    </div>
  );
}

/** The submenu of the music: the level, the duck of each instrument and the times of the duck. */
function MixPanel({ state, hidden, strings }: { state: UiState; hidden: boolean; strings: UiStrings }) {
  return (
    <div className="panel" data-panel="mix" hidden={hidden}>
      <Back id="mix" strings={strings} />
      <Note id="mix" strings={strings} />
      <Reset state={state} id="mix" strings={strings} />
      <div role="group" aria-label={strings.menu.levelGroup}>
        <NumberField state={state} id="mix:level" label={strings.menu.levelField} />
      </div>
      <div role="group" aria-label={strings.menu.duckGroup}>
        <span className="settings-group" aria-hidden="true">
          {strings.menu.duckGroup}
        </span>
        <NumberField state={state} id="mix:pulse" label={strings.menu.pulse} />
        <NumberField state={state} id="mix:piano" label={strings.menu.piano} />
        <NumberField state={state} id="mix:pad" label={strings.menu.pad} />
        <NumberField state={state} id="mix:bass" label={strings.menu.bass} />
        <NumberField state={state} id="mix:card" label={strings.menu.titleCard} />
      </div>
      <div role="group" aria-label={strings.menu.duckTimes}>
        <span className="settings-group" aria-hidden="true">
          {strings.menu.duckTimes}
        </span>
        <NumberField state={state} id="mix:hold" label={strings.menu.hold} min={0} />
        <NumberField state={state} id="mix:lead" label={strings.menu.lead} min={0} />
        <NumberField state={state} id="mix:delay" label={strings.menu.releaseDelay} min={0} />
        <NumberField state={state} id="mix:release" label={strings.menu.release} min={0} />
      </div>
    </div>
  );
}

/** The settings menu: the main panel (with Info last), the Advanced panel, and the submenu of each
 * row. It is always in the DOM (app.css shows it with `data-open` on the menu, as it showed it
 * with the expanded settings button): the stage needs no layout when it opens or closes, and the
 * panel that shows while it is closed is the main one, so the next open shows it. A click is a
 * `menu click` of its item; a key of the menu is a `menu key` with the item that has the focus
 * (Tab keeps its default action); a number field's change is a `field change` with its number. */
function SettingsMenu({
  state,
  send,
  strings,
}: {
  state: UiState;
  send: (event: UiEvent) => void;
  strings: UiStrings;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const shown: Panel = state.menu.open ? state.menu.panel : "main";
  useEffect(() => {
    const menu = ref.current;
    if (menu == null) return undefined;
    // The menu's own listeners, native as the hand-written menu's were: a click is a `menu
    // click` of its item, a key of the menu is a `menu key` with the item that has the focus
    // (Tab keeps its default action), and a number field's `change` (on leaving it, or with
    // Enter) is a `field change` with its number.
    const onChange = (event: Event): void => {
      const id = itemOf(event.target instanceof HTMLInputElement ? event.target : null);
      if (id == null || !isField(id) || !(event.target instanceof HTMLInputElement)) return;
      send({ type: "field change", field: id, value: event.target.valueAsNumber });
    };
    const onClick = (event: MouseEvent): void => {
      const id = itemOf(event.target instanceof Element ? event.target : null);
      if (id != null) send({ type: "menu click", item: id });
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      const { key } = event;
      if (!isMenuKey(key)) return;
      // In a number field, Left, Right, Home and End move in its text.
      if (
        event.target instanceof HTMLInputElement &&
        key !== "ArrowUp" &&
        key !== "ArrowDown" &&
        key !== "Escape" &&
        key !== "Tab"
      )
        return;
      if (key !== "Tab") event.preventDefault();
      const focused = menu.ownerDocument.activeElement;
      send({ type: "menu key", key, at: focused && menu.contains(focused) ? itemOf(focused) : null });
    };
    menu.addEventListener("change", onChange);
    menu.addEventListener("click", onClick);
    menu.addEventListener("keydown", onKeyDown);
    return () => {
      menu.removeEventListener("change", onChange);
      menu.removeEventListener("click", onClick);
      menu.removeEventListener("keydown", onKeyDown);
    };
  }, [send]);
  return (
    <div
      ref={ref}
      className="settings-menu"
      id="settings-menu"
      role="menu"
      aria-label={panelName(shown, strings)}
      aria-describedby={shown === "main" ? undefined : `settings-note-${shown}`}
      data-open={state.menu.open ? "true" : undefined}
    >
      <div className="panel" data-panel="main" hidden={shown !== "main"}>
        {rowsIn("main").map((id) => (
          <MenuRow key={id} state={state} id={id} strings={strings} />
        ))}
        <button type="button" role="menuitem" aria-haspopup="dialog" tabIndex={-1} data-item="info">
          <span className="name">{strings.menu.info}</span>
        </button>
      </div>
      <div className="panel" data-panel="advanced" hidden={shown !== "advanced"}>
        <Back id="advanced" strings={strings} />
        <Note id="advanced" strings={strings} />
        {rowsIn("advanced").map((id) => (
          <MenuRow key={id} state={state} id={id} strings={strings} />
        ))}
      </div>
      {OPTION_ROWS.map((id) => (
        <OptionsPanel key={id} state={state} id={id} hidden={shown !== id} strings={strings} />
      ))}
      <PausesPanel state={state} hidden={shown !== "pauses"} strings={strings} />
      <MixPanel state={state} hidden={shown !== "mix"} strings={strings} />
    </div>
  );
}

/** The heading of a group of voices, by the catalogue locale of its voices (`NarratorInfo.language`):
 * the one data table a heading is looked up in, in the language of the page (#1459). A locale with
 * no row has no heading and its group is skipped (the fallback below covers it). */
const GROUP_HEADINGS: Readonly<Record<string, (strings: UiStrings) => string>> = {
  "en-gb": (strings) => strings.menu.british,
  "en-us": (strings) => strings.menu.american,
  "pt-br": (strings) => strings.menu.brazilian,
  "es-mx": (strings) => strings.menu.spanishLatinAmerica,
  "es-es": (strings) => strings.menu.spanishSpain,
};

/** The groups of the voices in the dialog of the voices, in order, for a video in `language`:
 * one group for each catalogue locale that speaks it (`NARRATION_LANGUAGES[language]`
 * of `@beff/aula-core`), with its heading above. aula-voice speaks every language (#1429) and is
 * listed once, in the first group (its own declared locale is the first of English; for a language
 * whose voices are another locale it joins that first group). A language whose locales have no
 * heading row falls back to the default language's groups, as `uiStrings` falls back to the
 * English catalog. No branch on a language tag: a new group is a registry row and a
 * heading row. */
interface VoiceGroup {
  language: string;
  heading: string;
  include: (voice: Voice) => boolean;
}

function voiceGroups(language: NarrationLanguage, strings: UiStrings): VoiceGroup[] {
  // A tag with no registry row (only reachable past the hosts parser, which requires a declared
  // language) shows the default language's groups, as `uiStrings` shows its catalog.
  const row = NARRATION_LANGUAGES[language] ?? NARRATION_LANGUAGES[DEFAULT_NARRATION_LANGUAGE];
  const { voiceLanguages } = row;
  const groups = voiceLanguages.flatMap((tag, index) => {
    const headingOf = GROUP_HEADINGS[tag];
    if (headingOf == null) return [];
    return [
      {
        language: tag,
        heading: headingOf(strings),
        include: (voice: Voice) =>
          NARRATORS[voice].language === tag || (index === 0 && NARRATORS[voice].provider === "aula"),
      },
    ];
  });
  return groups.length ? groups : voiceGroups(DEFAULT_NARRATION_LANGUAGE, strings);
}

/** One row of the dialog of the voices: "" is "Use recommended". */
function VoiceRow({
  picked,
  label,
  description,
  current,
  onPick,
}: {
  picked: Voice | null | undefined;
  label: string;
  description: string;
  current: boolean;
  onPick: (picked: Voice | null | undefined) => void;
}) {
  const described = description === "" ? undefined : `voice-description-${(picked ?? "").replace("/", "-")}`;
  return (
    <button
      type="button"
      data-voice={picked ?? ""}
      aria-label={label}
      aria-describedby={described}
      aria-current={current ? "true" : undefined}
      onClick={() => {
        onPick(picked);
      }}
    >
      <span className="voice-name">{label}</span>
      {described == null ? null : (
        <span className="voice-description" id={described}>
          {description}
        </span>
      )}
    </button>
  );
}

/** Keeps a native `dialog`, open and closed with `open` (modal: the rest of the page is inert
 * while it shows), and calls `closed` when the browser closes it (Escape, or a programmatic
 * close from the state, which the state then ignores) and on a click on the dialog itself (its
 * backdrop). The listeners are native, as the hand-written dialogs' were. */
function useDialog(ref: { current: HTMLDialogElement | null | undefined }, open: boolean, closed: () => void): void {
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog == null) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open, ref]);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog == null) return undefined;
    const onClose = (): void => {
      closed();
    };
    const onClick = (event: MouseEvent): void => {
      if (event.target === dialog) closed();
    };
    dialog.addEventListener("close", onClose);
    dialog.addEventListener("click", onClick);
    return () => {
      dialog.removeEventListener("close", onClose);
      dialog.removeEventListener("click", onClick);
    };
  }, [closed, ref]);
}

/** The dialog of the voices that the Narrator row opens: "Use recommended (<name>)", then a
 * section for each group (British English with aula-voice first, then American English), with
 * each voice of the table: its name, its gender ("non-commercial" too for a Phonon 40M voice,
 * #1438) and its description. The row of the
 * setting is the current one. A pick closes the dialog (the state); "Close", a click on the
 * backdrop or Escape closes it. */
function VoicesDialog({
  state,
  send,
  strings,
}: {
  state: UiState;
  send: (event: UiEvent) => void;
  strings: UiStrings;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useDialog(ref, state.dialog, () => {
    send({ type: "dialog closed" });
  });
  const recommended = state.videoValues.narrator;
  const current = state.settings.narrator._tag === "video" ? "" : state.settings.narrator.value;
  const sections: ReactNode[] = [];
  // A video shows the voices of its language (#1429, #1438): `aula/aula`, the aula-voice of the
  // language, and the Phonon voices of that language.
  const groups = voiceGroups(state.language, strings);
  for (const [index, group] of groups.entries()) {
    const shown = allVoices.filter(group.include);
    if (shown.length === 0) continue;
    // Female voices first, as the demo of Phonon lists them.
    const sorted = [
      ...shown.filter((v) => NARRATORS[v].gender === "female"),
      ...shown.filter((v) => NARRATORS[v].gender !== "female"),
    ];
    sections.push(
      <section key={group.language} aria-labelledby={`voices-group-${String(index)}`}>
        <h3 id={`voices-group-${String(index)}`}>{group.heading}</h3>
        {sorted.map((voice) => {
          const { name, gender, description } = NARRATORS[voice];
          return (
            <VoiceRow
              key={voice}
              picked={voice}
              label={fill(nonCommercial(voice) ? strings.menu.voiceLabelNonCommercial : strings.menu.voiceLabel, {
                name,
                gender: gender === "female" ? strings.menu.female : strings.menu.male,
              })}
              description={description}
              current={voice === current}
              onPick={(picked) => {
                send({ type: "voice click", picked });
              }}
            />
          );
        })}
      </section>,
    );
  }
  return (
    <dialog ref={ref} className="voices" aria-labelledby="voices-title">
      <div className="voices-head">
        <h2 id="voices-title">{strings.menu.narrator}</h2>
        <button
          type="button"
          className="voices-close"
          aria-label={strings.menu.close}
          onClick={() => {
            send({ type: "dialog closed" });
          }}
        >
          <Close />
        </button>
      </div>
      <div className="voices-list">
        <VoiceRow
          picked={null}
          label={fill(strings.menu.useRecommended, { name: NARRATORS[recommended].name })}
          description=""
          current={current === ""}
          onPick={(picked) => {
            send({ type: "voice click", picked });
          }}
        />
        {sections}
      </div>
    </dialog>
  );
}

/** The Info dialog (#1203): the "Made with aula" line with the aula link, then the build tag
 * (the versions of aula and aula-voice, and the commit of a Pages build) with the voice that
 * speaks the video. "Close", a click on the backdrop or Escape closes it. */
function InfoDialog({
  open,
  tag,
  commit,
  voice,
  send,
  strings,
}: {
  open: boolean;
  tag: string;
  commit: string;
  voice: Voice | null | undefined;
  send: (event: UiEvent) => void;
  strings: UiStrings;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useDialog(ref, open, () => {
    send({ type: "info closed" });
  });
  return (
    <dialog ref={ref} className="info" aria-labelledby="info-title">
      <div className="info-head">
        <h2 id="info-title">{strings.menu.info}</h2>
        <button
          type="button"
          className="info-close"
          aria-label={strings.menu.close}
          onClick={() => {
            send({ type: "info closed" });
          }}
        >
          <Close />
        </button>
      </div>
      <p className="made-with">
        {strings.menu.madeWith}{" "}
        <a href={AULA_URL} target="_blank" rel="noopener noreferrer">
          {strings.menu.howToMake}
        </a>
      </p>
      <p className="build-tag">
        {tag}
        {commit === "" ? null : (
          <>
            {" · "}
            <a href={commitUrl(commit)} target="_blank" rel="noopener noreferrer">
              {shortCommit(commit)}
            </a>
          </>
        )}
        {voice == null ? null : (
          <>
            {" · "}
            <span className="playing-voice">{fill(strings.menu.voiceTag, { voice })}</span>
          </>
        )}
      </p>
    </dialog>
  );
}

/** The settings menu and its dialogs, in the player box. The focus goes where the UI state asks,
 * after the render that shows it (the dialog's own effect opens it first): the settings button,
 * a menu item, the current voice of the dialog, or the Info item of the context menu. */
export function PlayerDialogs() {
  const shell = useShell();
  const state = useSelector(shell.ui, (ui) => ui, {
    compare: (before, after) =>
      before.menu === after.menu &&
      before.settings === after.settings &&
      before.videoValues === after.videoValues &&
      before.dialog === after.dialog &&
      before.info === after.info &&
      before.look === after.look,
  });
  const focus = useSelector(shell.playerFocus, (value) => value);
  const voice = useSelector(shell.playingVoice, (value) => value);
  const send = useCallback(
    (event: UiEvent): void => {
      shell.send(event);
    },
    [shell],
  );
  useLayoutEffect(() => {
    if (focus == null) return;
    const { target } = focus;
    /** The element of the focus `target`, if the player has it. */
    function targetElement(): HTMLElement | null | undefined {
      if (target === "settings") return shell.player.querySelector<HTMLElement>(".settings-button");
      if (target === "current voice")
        return shell.player.querySelector<HTMLElement>('.voices-list [aria-current="true"]');
      if (target === "context") return shell.player.querySelector<HTMLElement>(".context-menu [role=menuitem]");
      return shell.player.querySelector<HTMLElement>(`[data-item="${target}"]`);
    }
    const element = targetElement();
    if (element == null) throw new Error(`the page has no element for the focus target ${target}`);
    element.focus();
  }, [focus, shell.player]);
  return createPortal(
    <>
      <SettingsMenu state={state} send={send} strings={shell.strings} />
      <VoicesDialog state={state} send={send} strings={shell.strings} />
      <InfoDialog
        open={state.info}
        tag={shell.buildTag.tag}
        commit={shell.buildTag.commit}
        voice={voice}
        send={send}
        strings={shell.strings}
      />
    </>,
    shell.player,
  );
}
