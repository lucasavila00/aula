// The settings menu, the dialog of the voices and the Info dialog (#987, #1203, #1281): React
// components in the player box, through a portal into `.player` (the player's container element),
// so they show in full screen and keep the place and the sheet and viewport-cover layouts of
// their Tailwind classes. The player island itself stays TypeScript/DOM (view.ts). The UI state
// (src/ui/state.ts) is the one store (the shell's `ui`): each component selects it and sends the same
// `UiEvent`s the hand-written rendering sent (`menu click`, `menu key`, `field input`, `field change`,
// `voice click`, `dialog closed`, `info closed`). The rows, notes, options and resets come from
// the tables of settings.ts (`MENU_ROWS`, `MENU_OPTIONS`): no row list, option list, id or label
// is copied here. The shell moves the focus that the state asks for (`focusPlayer` of view.ts),
// after React commits the render that shows the panel or the dialog.

import { useSelector } from "@tanstack/react-store";
import { type ReactNode, useRef } from "react";
import { createPortal } from "react-dom";

import { catalogLanguage, type NarrationCatalog, type NarrationLanguage, type Voice } from "@beff/aula";
import type { MusicMix } from "aula-music";
import { Icon } from "aula-ui/icon";

import { shortCommit } from "../build-tag.ts";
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
  voiceName,
} from "../ui/state.ts";
import type { Shell } from "../shell.ts";
import { useDialog } from "./dom-effects.ts";
import type { Pauses } from "aula-project";
import { fill, type UiStrings } from "../ui-catalog/index.ts";

/** The classes of a row of the settings menu. */
const MENU_BUTTON =
  "relative flex h-auto min-h-control w-full cursor-default items-center gap-aula-3 whitespace-nowrap rounded-none border-0 bg-transparent px-aula-4 py-0 text-left text-inherit hover:bg-menu-hover focus-visible:bg-menu-hover focus-visible:-outline-offset-2";
/** The classes of a dialog of the player (the voices and Info): modal, in the colors of the menu. */
const DIALOG =
  "m-auto w-[min(480px,calc(100vw_-_var(--aula-space-4)*2))] max-h-[min(640px,calc(100vh_-_var(--aula-space-4)*2))] rounded-lg border-0 bg-menu p-0 text-[14px] text-fg backdrop:bg-caption-bg [&[open]]:flex [&[open]]:flex-col sheet:box-border sheet:h-dvh sheet:max-h-dvh sheet:w-screen sheet:max-w-screen sheet:rounded-none sheet:pt-[env(safe-area-inset-top,0px)] sheet:pr-[var(--aula-inset-right)] sheet:pb-[var(--aula-inset-bottom)] sheet:pl-[var(--aula-inset-left)]";
/** The mark of the current choice before a value or a row of the voices dialog. */
const CURRENT_MARK = "before:absolute before:left-aula-4 before:text-focus before:[content:'✓'_/_'']";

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

/** The name of the voice `id` in the menu and in the dialog of the voices: none before the app
 * reads the catalog of the site list, which comes with the list of the videos. */
const shownName = (state: UiState, id: string): string => (state.catalog == null ? "" : voiceName(state, id));

/** The text of the value of each setting in the menu: the label of its option in the table of the
 * settings, or its own text (the captions, the pauses, the mix and the narrator). */
const texts = (strings: UiStrings, state: UiState): { [K in SettingName]: (value: SettingValues[K]) => string } => ({
  narrator: (voice) => shownName(state, voice),
  captions: (value) => captionsText(strings, value),
  captionColors: (colors) => valueLabel(strings, MENU_OPTIONS.colors[0].options, colors),
  captionWords: (on) => valueLabel(strings, MENU_OPTIONS.words[0].options, on),
  speed: (speed) => labelOf(MENU_OPTIONS.speed[0].options, speed),
  pauses: pausesText,
  mix: (value) => mixText(strings, value),
  mode: (mode) => valueLabel(strings, MENU_OPTIONS.mode[0].options, mode),
});

/** The text of the value `value` of the setting `name`, in the language of `text`. */
function valueText<K extends SettingName>(
  strings: UiStrings,
  state: UiState,
  name: K,
  value: SettingValues[K],
): string {
  return texts(strings, state)[name](value);
}

/** The text of the video's value of the setting `name`. */
const videoText = (state: UiState, name: SettingName, strings: UiStrings): string =>
  valueText(strings, state, name, state.videoValues[name]);

/** The chevron of a row that opens a panel. */
const Chevron = () => <Icon name="caret-right" className="chevron size-[18px]" />;

/** The chevron of the Back row. */
const ChevronBack = () => <Icon name="caret-left" className="chevron size-[18px]" />;

/** The close cross of a dialog. */
const Close = () => <Icon name="close" className="size-5" />;

/** Shows the setting `name` in its row of a panel of the menu: "Auto · <value>" for the video's
 * value, else the viewer's value alone, with a mark (`data-choice="viewer"`). The row
 * is one line: a value that is too long ends with "…"), so the full text is the name of
 * the row and its tooltip: "Narrator: Auto · aula-voice". */
function rowValue(
  state: UiState,
  id: MenuRowId,
  strings: UiStrings,
): { value: string; label: string; choice: string } | null | undefined {
  const entry = MENU_ROWS[id];
  if (!("setting" in entry)) return null;
  const name = entry.setting;
  const shown = valueText(strings, state, name, setting(state, name));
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
      className={MENU_BUTTON}
      data-open={id}
      data-item={id}
      aria-describedby={"note" in entry ? `settings-note-${id}` : undefined}
      aria-label={shown?.label}
      title={shown?.label}
      data-choice={shown?.choice}
      hidden={!rowShown(state, id)}
    >
      <span className="name flex-none whitespace-nowrap">{rowLabel(strings, id)}</span>
      <span
        className={`value min-w-0 flex-auto overflow-hidden text-ellipsis whitespace-nowrap text-right text-fg-2 ${
          shown?.choice === "viewer"
            ? "before:mr-aula-1 before:text-[0.6em] before:align-middle before:text-focus before:[content:'●'_/_'']"
            : ""
        }`}
      >
        {shown?.value}
      </span>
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
      className={`${MENU_BUTTON} back mb-aula-1 border-b border-b-menu-hover font-semibold`}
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
    <p
      className="settings-note box-border m-0 w-0 min-w-full px-aula-4 text-[12px] text-fg-2"
      id={`settings-note-${id}`}
      aria-hidden="true"
    >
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
    <button type="button" role="menuitem" tabIndex={-1} className={MENU_BUTTON} data-item={`reset:${id}`}>
      {id === "mode"
        ? fill(strings.menu.resetBrowser, { value: shown })
        : fill(strings.menu.resetVideo, { value: shown })}
    </button>
  );
}

/** A number field of the Pauses or the Music submenu, controlled by the state. While the viewer
 * types, the state keeps the text (`field input`) and the field shows it; leaving the field or
 * Enter applies its number (`field change`). A step (the stepper, an arrow key or the wheel: an
 * `input` event with no `inputType`) applies at once. Otherwise the field shows the number of its
 * setting. */
function NumberField({
  state,
  send,
  id,
  label,
  min,
}: {
  state: UiState;
  send: (event: UiEvent) => void;
  id: ItemId;
  label: string;
  min?: number | null | undefined;
}) {
  if (!isField(id)) throw new Error(`the menu has no field ${id}`);
  const typed = state.menu.typed?.field === id ? state.menu.typed : null;
  /** Applies the typed text of this field, if any. */
  const apply = (field: HTMLInputElement): void => {
    if (typed != null) send({ type: "field change", field: id, value: field.valueAsNumber });
  };
  return (
    <label className="field flex min-h-control items-center gap-aula-3 px-aula-4">
      <span className="name flex-none whitespace-nowrap">{label}</span>
      <input
        className="ml-auto w-[6em] flex-none rounded-(--aula-radius-s) border border-menu-hover bg-transparent px-aula-2 py-aula-1 text-right text-inherit focus-visible:outline-offset-0"
        type="number"
        tabIndex={-1}
        data-item={id}
        value={typed == null ? String(fieldValue(state, id)) : typed.text}
        min={min == null ? undefined : min}
        step="0.1"
        onChange={(event) => {
          const native = event.nativeEvent;
          const typing = "inputType" in native && typeof native.inputType === "string" && native.inputType !== "";
          if (typing) send({ type: "field input", field: id, text: event.currentTarget.value });
          else send({ type: "field change", field: id, value: event.currentTarget.valueAsNumber });
        }}
        onBlur={(event) => {
          apply(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") apply(event.currentTarget);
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
        <div key={group.label} role="group" aria-label={groupLabel(index)} className="flex flex-col">
          {groups.length > 1 ? (
            <span
              className="settings-group px-aula-4 pt-aula-3 pb-aula-1 text-[12px] tracking-[0.04em] text-fg-2 uppercase"
              aria-hidden="true"
            >
              {groupLabel(index)}
            </span>
          ) : null}
          {group.options.map((option) => {
            const on = checked(state, option.id) ?? false;
            return (
              <button
                key={option.id}
                type="button"
                role="menuitemradio"
                tabIndex={-1}
                aria-checked={on}
                data-item={option.id}
                className={`${MENU_BUTTON} pl-9 ${on ? CURRENT_MARK : ""}`}
              >
                {optionLabel(strings, option)}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The submenu of the pauses: a field for each pause, in seconds. */
function PausesPanel({
  state,
  send,
  hidden,
  strings,
}: {
  state: UiState;
  send: (event: UiEvent) => void;
  hidden: boolean;
  strings: UiStrings;
}) {
  return (
    <div className="panel" data-panel="pauses" hidden={hidden}>
      <Back id="pauses" strings={strings} />
      <Note id="pauses" strings={strings} />
      <Reset state={state} id="pauses" strings={strings} />
      <div role="group" aria-label={rowLabel(strings, "pauses")} className="flex flex-col">
        <NumberField state={state} send={send} id="pause:paragraph" label={strings.menu.betweenParagraphs} min={0} />
        <NumberField state={state} send={send} id="pause:sentence" label={strings.menu.betweenSentences} min={0} />
      </div>
    </div>
  );
}

/** The submenu of the music: the level, the duck of each instrument and the times of the duck. */
function MixPanel({
  state,
  send,
  hidden,
  strings,
}: {
  state: UiState;
  send: (event: UiEvent) => void;
  hidden: boolean;
  strings: UiStrings;
}) {
  return (
    <div className="panel" data-panel="mix" hidden={hidden}>
      <Back id="mix" strings={strings} />
      <Note id="mix" strings={strings} />
      <Reset state={state} id="mix" strings={strings} />
      <div role="group" aria-label={strings.menu.levelGroup} className="flex flex-col">
        <NumberField state={state} send={send} id="mix:level" label={strings.menu.levelField} />
      </div>
      <div role="group" aria-label={strings.menu.duckGroup} className="flex flex-col">
        <span
          className="settings-group px-aula-4 pt-aula-3 pb-aula-1 text-[12px] tracking-[0.04em] text-fg-2 uppercase"
          aria-hidden="true"
        >
          {strings.menu.duckGroup}
        </span>
        <NumberField state={state} send={send} id="mix:pulse" label={strings.menu.pulse} />
        <NumberField state={state} send={send} id="mix:piano" label={strings.menu.piano} />
        <NumberField state={state} send={send} id="mix:pad" label={strings.menu.pad} />
        <NumberField state={state} send={send} id="mix:bass" label={strings.menu.bass} />
        <NumberField state={state} send={send} id="mix:card" label={strings.menu.titleCard} />
      </div>
      <div role="group" aria-label={strings.menu.duckTimes} className="flex flex-col">
        <span
          className="settings-group px-aula-4 pt-aula-3 pb-aula-1 text-[12px] tracking-[0.04em] text-fg-2 uppercase"
          aria-hidden="true"
        >
          {strings.menu.duckTimes}
        </span>
        <NumberField state={state} send={send} id="mix:hold" label={strings.menu.hold} min={0} />
        <NumberField state={state} send={send} id="mix:lead" label={strings.menu.lead} min={0} />
        <NumberField state={state} send={send} id="mix:delay" label={strings.menu.releaseDelay} min={0} />
        <NumberField state={state} send={send} id="mix:release" label={strings.menu.release} min={0} />
      </div>
    </div>
  );
}

/** The settings menu: the main panel (with Info last), the Advanced panel, and the submenu of each
 * row. It is always in the DOM (the menu shows it with `data-open`, as it showed it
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
  const shown: Panel = state.menu.open ? state.menu.panel : "main";
  return (
    // oxlint-disable-next-line jsx-a11y-js/interactive-supports-focus -- the menu's items take the focus (a roving focus, tabindex -1 on each item, as the menu button pattern of WAI-ARIA has it); the menu only hears their clicks and keys
    <div
      className="settings-menu absolute right-aula-3 bottom-[calc(var(--aula-bar-height)_+_var(--aula-space-1))] z-10 max-h-[min(380px,var(--aula-player-height,60vh)_-_var(--aula-bar-height)_-_var(--aula-space-4))] w-max min-w-[220px] max-w-[min(360px,calc(100vw_-_var(--aula-space-3)*2))] overflow-y-auto rounded-lg bg-menu py-aula-2 text-[14px] text-fg invisible [contain:layout_paint] data-[open=true]:visible sheet:fixed sheet:inset-x-0 sheet:bottom-0 sheet:w-auto sheet:min-w-0 sheet:max-w-none sheet:max-h-[70dvh] sheet:rounded-t-lg sheet:rounded-b-none sheet:pt-aula-2 sheet:pr-[var(--aula-inset-right)] sheet:pb-[calc(var(--aula-space-2)_+_var(--aula-inset-bottom))] sheet:pl-[var(--aula-inset-left)]"
      id="settings-menu"
      role="menu"
      // A click is a `menu click` of its item.
      onClick={(event) => {
        const id = itemOf(event.target instanceof Element ? event.target : null);
        if (id != null) send({ type: "menu click", item: id });
      }}
      // A key of the menu is a `menu key` with the item that has the focus (Tab keeps its
      // default action).
      onKeyDown={(event) => {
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
        const menu = event.currentTarget;
        const focused = menu.ownerDocument.activeElement;
        send({ type: "menu key", key, at: focused && menu.contains(focused) ? itemOf(focused) : null });
      }}
      aria-label={panelName(shown, strings)}
      aria-describedby={shown === "main" ? undefined : `settings-note-${shown}`}
      data-open={state.menu.open ? "true" : undefined}
    >
      <div className="panel" data-panel="main" hidden={shown !== "main"}>
        {rowsIn("main").map((id) => (
          <MenuRow key={id} state={state} id={id} strings={strings} />
        ))}
        <button
          type="button"
          role="menuitem"
          aria-haspopup="dialog"
          tabIndex={-1}
          data-item="info"
          className={MENU_BUTTON}
        >
          <span className="name flex-none whitespace-nowrap">{strings.menu.info}</span>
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
      <PausesPanel state={state} send={send} hidden={shown !== "pauses"} strings={strings} />
      <MixPanel state={state} send={send} hidden={shown !== "mix"} strings={strings} />
    </div>
  );
}

/** The heading of a group of voices, by the locale of its voices (`Voice.locale`): the one data
 * table a heading is looked up in, in the language of the page (#1459). */
const GROUP_HEADINGS: Readonly<Record<string, (strings: UiStrings) => string>> = {
  "en-GB": (strings) => strings.menu.british,
  "en-US": (strings) => strings.menu.american,
  "pt-BR": (strings) => strings.menu.brazilian,
  "es-419": (strings) => strings.menu.spanishLatinAmerica,
  "es-MX": (strings) => strings.menu.spanishLatinAmerica,
  "es-ES": (strings) => strings.menu.spanishSpain,
};

/** The groups of the voices in the dialog of the voices, in order, for a video in `language`:
 * one group for each heading of the locales of the language in the engine's catalog. The aula,
 * Phonon and cloud voices of a locale are listed in its group. No branch on a language tag: a new
 * group is a catalog row and a heading row. */
interface VoiceGroup {
  language: string;
  heading: string;
  include: (voice: Voice) => boolean;
}

function voiceGroups(catalog: NarrationCatalog, language: NarrationLanguage, strings: UiStrings): VoiceGroup[] {
  const groups = new Map<string, { id: string; heading: string; locales: Set<string> }>();
  for (const locale of catalogLanguage(catalog, language).locales) {
    const headingOf = GROUP_HEADINGS[locale];
    if (headingOf == null) throw new Error(`the voices of ${locale} have no heading`);
    const heading = headingOf(strings);
    const found = groups.get(heading);
    if (found != null) found.locales.add(locale);
    else groups.set(heading, { id: locale, heading, locales: new Set([locale]) });
  }
  return [...groups.values()].map((group) => ({
    language: group.id,
    heading: group.heading,
    include: (voice: Voice) => group.locales.has(voice.locale),
  }));
}

/** One row of the dialog of the voices: "" is "Use initial". A voice shows its id after its
 * name, the value that `theme.narration.narrator` and `--voice` take. */
function VoiceRow({
  picked,
  label,
  description,
  current,
  onPick,
}: {
  picked: string | null | undefined;
  label: string;
  description: string;
  current: boolean;
  onPick: (picked: string | null | undefined) => void;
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
      className={`relative flex min-h-control w-full cursor-pointer flex-col gap-0.5 rounded-none border-0 bg-transparent py-aula-2 pr-aula-4 pl-9 text-left text-inherit hover:bg-menu-hover focus-visible:bg-menu-hover focus-visible:-outline-offset-2 ${
        current ? CURRENT_MARK : ""
      }`}
    >
      <span className="voice-name overflow-hidden text-ellipsis whitespace-nowrap">
        {label}
        {picked == null ? null : <span className="voice-id text-[12px] text-fg-2"> {picked}</span>}
      </span>
      {described == null ? null : (
        <span className="voice-description text-[12px] text-fg-2" id={described}>
          {description}
        </span>
      )}
    </button>
  );
}

/** The React props of a native `dialog` that call `closed` when the browser closes it (Escape,
 * or a programmatic close from the state, which the state then ignores) and on a click on the
 * dialog itself (its backdrop). */
const closing = (closed: () => void) => ({
  onClose: closed,
  onClick: (event: { target: EventTarget; currentTarget: EventTarget }) => {
    if (event.target === event.currentTarget) closed();
  },
});

/** The dialog of the voices that the Narrator row opens: "Use initial (<name>)", then a
 * section for each group (British English with aula-voice first, then American English), with
 * each voice of the table: its name, its gender ("non-commercial" too for a Phonon 40M voice,
 * #1438), its id and its description. The row of the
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
  useDialog(ref, state.dialog);
  const initial = state.videoValues.narrator;
  const current = state.settings.narrator._tag === "video" ? "" : state.settings.narrator.value;
  const sections: ReactNode[] = [];
  if (state.pre != null)
    sections.push(
      <section key="host">
        {state.pre.map(({ id, name, description }) => (
          <VoiceRow
            key={id}
            picked={id}
            label={name}
            description={description}
            current={id === current}
            onPick={(picked) => {
              send({ type: "voice click", picked });
            }}
          />
        ))}
      </section>,
    );

  // A video shows the voices of its language (#1429, #1438): the aula voices and the Phonon
  // voices of that language.
  // The catalog comes with the list of the videos: before it, the dialog lists no voice.
  const groups = state.catalog == null ? [] : voiceGroups(state.catalog, state.language, strings);
  for (const [index, group] of groups.entries()) {
    // The voices of the page (`PageData.voices`): with `aula site --copy-cdn`, only the voices
    // that the site bundles (#1560).
    const shown = (state.catalog?.voices ?? []).filter(
      (voice) =>
        group.include(voice) && state.voices.includes(voice.id) && !state.pre?.some((row) => row.id === voice.id),
    );
    if (shown.length === 0) continue;
    const others = shown.filter((v) => v.provider !== "aula");
    const sorted = [
      ...shown.filter((v) => v.provider === "aula"),
      ...others.filter((v) => v.gender === "female"),
      ...others.filter((v) => v.gender !== "female"),
    ];
    sections.push(
      <section key={group.language} aria-labelledby={`voices-group-${String(index)}`}>
        <h3
          id={`voices-group-${String(index)}`}
          className="m-0 px-aula-4 pt-aula-3 pb-aula-1 text-[12px] font-normal tracking-[0.04em] text-fg-2 uppercase"
        >
          {group.heading}
        </h3>
        {sorted.map((voice) => {
          const { id, name, gender, description } = voice;
          return (
            <VoiceRow
              key={id}
              picked={id}
              label={fill(voice.notice != null ? strings.menu.voiceLabelNonCommercial : strings.menu.voiceLabel, {
                name,
                gender: gender === "female" ? strings.menu.female : strings.menu.male,
              })}
              description={description}
              current={id === current}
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
    <dialog
      ref={ref}
      className={`voices ${DIALOG}`}
      aria-labelledby="voices-title"
      {...closing(() => {
        send({ type: "dialog closed" });
      })}
    >
      <div className="voices-head flex items-center border-b border-b-menu-hover py-aula-2 pr-aula-2 pl-aula-4">
        <h2 id="voices-title" className="m-0 flex-1 text-[16px] font-semibold">
          {strings.menu.narrator}
        </h2>
        <button
          type="button"
          className="voices-close grid size-control min-h-control cursor-pointer place-items-center rounded-m border-0 bg-transparent p-0 text-inherit hover:bg-menu-hover focus-visible:bg-menu-hover"
          aria-label={strings.menu.close}
          onClick={() => {
            send({ type: "dialog closed" });
          }}
        >
          <Close />
        </button>
      </div>
      <div className="voices-list overflow-y-auto pb-aula-2">
        {state.voices.includes(initial) && (
          <VoiceRow
            picked={null}
            label={fill(strings.menu.useInitial, { name: shownName(state, initial) })}
            description=""
            current={current === ""}
            onPick={(picked) => {
              send({ type: "voice click", picked });
            }}
          />
        )}
        {sections}
      </div>
    </dialog>
  );
}

/** The Info dialog (#1203): the "Made with aula" line, then the build tag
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
  voice: string | null | undefined;
  send: (event: UiEvent) => void;
  strings: UiStrings;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useDialog(ref, open);
  return (
    <dialog
      ref={ref}
      className={`info ${DIALOG}`}
      aria-labelledby="info-title"
      {...closing(() => {
        send({ type: "info closed" });
      })}
    >
      <div className="info-head flex items-center border-b border-b-menu-hover py-aula-2 pr-aula-2 pl-aula-4">
        <h2 id="info-title" className="m-0 flex-1 text-[16px] font-semibold">
          {strings.menu.info}
        </h2>
        <button
          type="button"
          className="info-close grid size-control min-h-control cursor-pointer place-items-center rounded-m border-0 bg-transparent p-0 text-inherit hover:bg-menu-hover focus-visible:bg-menu-hover"
          aria-label={strings.menu.close}
          onClick={() => {
            send({ type: "info closed" });
          }}
        >
          <Close />
        </button>
      </div>
      <p className="made-with m-0 px-aula-4 pt-aula-4 leading-[1.5]">{strings.menu.madeWith}</p>
      <p className="build-tag m-0 p-aula-4 leading-[1.5] tabular-nums">
        {tag}
        {commit === "" ? null : (
          <>
            {" · "}
            {shortCommit(commit)}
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

/** The settings menu and its dialogs, in the player box. The shell moves the focus where the UI
 * state asks (`focusPlayer` of view.ts), after the commit that shows it (the dialog's
 * `useDialog` opens it first). */
/** What the settings menu and its dialogs use. */
export type DialogsShell = "mounts" | "ui" | "strings" | "build";

export function PlayerDialogs({ shell }: { shell: Pick<Shell, DialogsShell> }) {
  const state = useSelector(shell.ui.state, (now) => now, {
    compare: (before, after) =>
      before.menu === after.menu &&
      before.settings === after.settings &&
      before.videoValues === after.videoValues &&
      before.dialog === after.dialog &&
      before.info === after.info &&
      before.look === after.look &&
      before.catalog === after.catalog,
  });
  const voice = useSelector(shell.build.voice, (value) => value);
  const send = (event: UiEvent): void => {
    shell.ui.send(event);
  };
  return createPortal(
    <>
      <SettingsMenu state={state} send={send} strings={shell.strings} />
      <VoicesDialog state={state} send={send} strings={shell.strings} />
      <InfoDialog
        open={state.info}
        tag={shell.build.tag}
        commit={shell.build.commit}
        voice={voice}
        send={send}
        strings={shell.strings}
      />
    </>,
    shell.mounts.player,
  );
}
