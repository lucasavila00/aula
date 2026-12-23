// The settings menu (#987, #1203, #1281): a React component in the player box, through a portal into
// `.player` (the player's container element), so it shows in full screen and keeps the place and the
// sheet layout of its Tailwind classes. The dialogs are in dialogs.tsx. The player island itself stays TypeScript/DOM (view.ts). The UI state
// (src/ui/state.ts) is the one store (the shell's `ui`): each component selects it and sends the same
// `UiEvent`s the hand-written rendering sent (`menu click`, `menu key`, `field input`, `field change`). The rows, notes, options and resets come from
// the tables of settings.ts (`MENU_ROWS`, `MENU_OPTIONS`): no row list, option list, id or label
// is copied here. The shell moves the focus that the state asks for (`focusPlayer` of view.ts),
// after React commits the render that shows the panel.

import { useSelector } from "@tanstack/react-store";
import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";

import type { MusicMix } from "aula-music";
import { Icon } from "aula-ui/icon";

import type { KeptCaptions } from "../parsers.ts";
import {
  MENU_OPTIONS,
  MENU_ROWS,
  type MenuOption,
  type MenuRowId,
  type MenuSetting,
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
  shownName,
  type UiEvent,
  type UiState,
} from "../ui/state.ts";
import type { Shell } from "../shell.ts";
import type { DialogsShell } from "./dialogs.tsx";
import type { Pauses } from "aula-project";
import { fill, type UiStrings } from "../ui-catalog/index.ts";

/** The classes of a row of the settings menu. */
const MENU_BUTTON =
  "relative flex h-auto min-h-control w-full cursor-default items-center gap-aula-3 whitespace-nowrap rounded-none border-0 bg-transparent px-aula-4 py-0 text-left text-inherit hover:bg-menu-hover focus-visible:bg-menu-hover focus-visible:-outline-offset-2";
/** The mark of the current choice before a value. */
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

/** The text of the mix: its distance under the voice, "28 LU under the voice", in the
 * language of `text` (#1459). */
const mixText = (strings: UiStrings, { underVoiceLu }: MusicMix): string =>
  fill(strings.menu.level, { value: underVoiceLu });

/** The text of the value of each setting in the menu: the label of its option in the table of the
 * settings, or its own text (the captions, the pauses, the mix and the narrator). */
const texts = (strings: UiStrings, state: UiState): { [K in MenuSetting]: (value: SettingValues[K]) => string } => ({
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
function valueText<K extends MenuSetting>(
  strings: UiStrings,
  state: UiState,
  name: K,
  value: SettingValues[K],
): string {
  return texts(strings, state)[name](value);
}

/** The text of the video's value of the setting `name`. */
const videoText = (state: UiState, name: MenuSetting, strings: UiStrings): string =>
  valueText(strings, state, name, state.videoValues[name]);

/** The chevron of a row that opens a panel. */
const Chevron = () => <Icon name="caret-right" className="chevron size-[18px]" />;

/** The chevron of the Back row. */
const ChevronBack = () => <Icon name="caret-left" className="chevron size-[18px]" />;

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
        <NumberField state={state} send={send} id="mix:level" label={strings.menu.levelField} min={0} />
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

/** The dialogs of the player, in a file of their own: it loads when the viewer can open one. */
const Dialogs = lazy(async () => ({ default: (await import("./dialogs.tsx")).Dialogs }));

/** The settings menu, in the player box, and the dialogs. The shell moves the focus where the UI
 * state asks (`focusPlayer` of view.ts), after the commit that shows it. */
export function PlayerControls({ shell }: { shell: Pick<Shell, DialogsShell> }) {
  const state = useSelector(shell.ui.state, (now) => now, {
    compare: (before, after) =>
      before.menu === after.menu &&
      before.context === after.context &&
      before.settings === after.settings &&
      before.videoValues === after.videoValues &&
      before.dialog === after.dialog &&
      before.info === after.info &&
      before.look === after.look &&
      before.catalog === after.catalog,
  });
  /** The menu or a dialog opened one time: the file of the dialogs loads, and stays. */
  const [wanted, setWanted] = useState(false);
  if (!wanted && (state.menu.open || state.context != null || state.dialog || state.info)) setWanted(true);
  const send = (event: UiEvent): void => {
    shell.ui.send(event);
  };
  return (
    <>
      {createPortal(<SettingsMenu state={state} send={send} strings={shell.strings} />, shell.mounts.player)}
      {wanted ? (
        <Suspense>
          <Dialogs shell={shell} />
        </Suspense>
      ) : null}
    </>
  );
}
