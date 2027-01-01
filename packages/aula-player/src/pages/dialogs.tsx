// The dialogs of the player: the voices and Info (#987, #1203). They are Kumo's `LayerDialog` in the
// box `.dialogs` of the player box, so they show in full screen. The UI state (src/ui/state.ts) opens and
// closes them (`dialog` and `info`); Kumo has the rest: the focus stays in the open dialog, and Escape,
// the cross and a click beside it ask the state to close it. The dialog of the voices opens with the
// focus on the current voice, and each dialog gives the focus back to the settings button, which opened
// it, unless the person moved the focus while the dialog closed. settings.tsx loads this file when the
// viewer can open a dialog: a page that only plays a video does not download it.

import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { LayerDialog, Text } from "@cloudflare/kumo";
import { CheckIcon } from "@phosphor-icons/react";
import { focusAfterDialog } from "aula-ui/dialog-focus";
import { type ReactNode, type Ref, useRef } from "react";

import { factsOf } from "../build-facts.ts";
import type { Offered } from "../page-start.ts";
import type { Shell } from "../shell.ts";
import { fill } from "aula-ui/ui-catalog";
import type { UiStrings } from "../ui-catalog/index.ts";
import { shownName, type UiEvent, type UiState, voiceFacts } from "../ui/state.ts";

/** The heading of each group of voices in the dialog of the voices, in order, by the locale of its voices
 * (`PlayerVoice.locale`), in the language of the page (#1459). A speech server can have a voice with another locale:
 * its group comes after these, with the name that the browser gives the locale. */
const GROUPS: Readonly<Record<string, (strings: UiStrings) => string>> = {
  "en-GB": (strings) => strings.menu.british,
  "en-US": (strings) => strings.menu.american,
  "pt-BR": (strings) => strings.menu.brazilian,
  "es-419": (strings) => strings.menu.spanishLatinAmerica,
};

/** One row of the dialog of the voices: "" is "Use initial". A voice shows its id after its
 * name, the value that `theme.narration.narrator` takes. `currentRef` gets the current row. */
function VoiceRow({
  picked,
  label,
  description,
  current,
  currentRef,
  onPick,
}: {
  picked: string | null | undefined;
  label: string;
  description: string;
  current: boolean;
  currentRef: Ref<HTMLButtonElement>;
  onPick: (picked: string | null | undefined) => void;
}) {
  const described = description === "" ? undefined : `voice-description-${(picked ?? "").replace("/", "-")}`;
  return (
    <button
      {...(current ? { ref: currentRef } : {})}
      type="button"
      data-voice={picked ?? ""}
      aria-label={label}
      aria-describedby={described}
      aria-current={current ? "true" : undefined}
      onClick={() => {
        onPick(picked);
      }}
      className="flex min-h-control w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-3 py-2 text-left text-inherit hover:bg-kumo-tint focus-visible:-outline-offset-2 aria-[current]:bg-kumo-tint"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="voice-name truncate">
          {label}
          {picked == null ? null : <span className="voice-id text-[13px] text-kumo-subtle"> {picked}</span>}
        </span>
        {described == null ? null : (
          <span className="voice-description text-[13px] text-kumo-subtle" id={described}>
            {description}
          </span>
        )}
      </span>
      {current ? <CheckIcon aria-hidden="true" className="size-4 flex-none text-accent" /> : null}
    </button>
  );
}

/** The rows of the dialog of the voices: "Use initial (<name>)", then a section for each group
 * (British English, then American English), with each voice of the video in its order: its
 * name, its gender, its id and its description.
 * The row of the setting is the current one. A pick closes the dialog (the state). */
function Voices({
  state,
  offered,
  send,
  strings,
  row,
}: {
  state: DialogState;
  offered: Offered;
  send: (event: UiEvent) => void;
  strings: UiStrings;
  row: Ref<HTMLButtonElement>;
}) {
  const current = state.settings.narrator._tag === "video" ? "" : state.settings.narrator.value;
  const sections: ReactNode[] = [];
  const names = new Intl.DisplayNames([strings.language], { type: "language" });
  const locales = new Set([...Object.keys(GROUPS), ...offered.voices.map((voice) => voice.locale)]);
  for (const [index, locale] of [...locales].entries()) {
    const shown = offered.voices.filter((voice) => voice.locale === locale);
    if (shown.length === 0) continue;
    sections.push(
      <section key={locale} aria-labelledby={`voices-group-${String(index)}`}>
        <div className="px-3 pt-4 pb-1">
          <Text as="h3" variant="secondary" size="sm" id={`voices-group-${String(index)}`}>
            {GROUPS[locale]?.(strings) ?? names.of(locale)}
          </Text>
        </div>
        {shown.map(({ id, name, gender, description }) => {
          return (
            <VoiceRow
              key={id}
              picked={id}
              label={fill(strings.menu.voiceLabel, {
                name,
                gender: gender === "female" ? strings.menu.female : strings.menu.male,
              })}
              description={description}
              current={id === current}
              currentRef={row}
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
    <div className="voices-list -mx-3 flex flex-col">
      <VoiceRow
        picked={null}
        label={fill(strings.menu.useInitial, { name: shownName(state, offered.initial) })}
        description=""
        current={current === ""}
        currentRef={row}
        onPick={(picked) => {
          send({ type: "voice click", picked });
        }}
      />
      {sections}
    </div>
  );
}

/** The fields of the UI state that the dialogs show. */
const shownOf = (state: UiState) => ({
  dialog: state.dialog,
  info: state.info,
  settings: state.settings,
  offered: state.offered,
  voice: voiceFacts(state),
});

type DialogState = ReturnType<typeof shownOf>;

/** What the dialogs use. */
export type DialogsShell = "mounts" | "ui" | "strings" | "build";

/** One row of the Info dialog. The first row of a second group has a space above it. */
function Fact({ name, value, spaced }: { name: string; value: string; spaced: boolean }) {
  const space = spaced ? "pt-4" : "";
  return (
    <>
      <dt className={`text-kumo-subtle ${space}`}>{name}</dt>
      <dd className={`m-0 select-text ${space}`}>{value}</dd>
    </>
  );
}

/** The dialog of the voices, which the Narrator row opens, and the Info dialog (#1203): the facts of the
 * selected voice and of the player (`factsOf`). */
export function Dialogs({ shell }: { shell: Pick<Shell, DialogsShell> }) {
  const state = useSelector(shell.ui.state, shownOf, { compare: shallow });
  const row = useRef<HTMLButtonElement>(null);
  const { build, strings } = shell;
  const send = (event: UiEvent): void => {
    shell.ui.send(event);
  };
  const place = {
    container: shell.mounts.dialogs,
    closeLabel: strings.menu.close,
    finalFocus: () => focusAfterDialog(shell.mounts.player.querySelector<HTMLElement>(".settings-button")),
  };
  return (
    <>
      <LayerDialog
        open={state.dialog}
        onOpenChange={(open) => {
          if (!open) send({ type: "dialog closed" });
        }}
      >
        <LayerDialog.Content {...place} size="sm" initialFocus={row}>
          <LayerDialog.Title>{strings.menu.narrator}</LayerDialog.Title>
          <LayerDialog.Body>
            {state.offered == null ? null : (
              <Voices state={state} offered={state.offered} send={send} strings={strings} row={row} />
            )}
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog>
      <LayerDialog
        open={state.info}
        onOpenChange={(open) => {
          if (!open) send({ type: "info closed" });
        }}
      >
        <LayerDialog.Content {...place} size="sm">
          <LayerDialog.Title>{strings.menu.info}</LayerDialog.Title>
          <LayerDialog.Body>
            <dl className="build-facts m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 wrap-anywhere">
              {factsOf(strings, state.voice, { ...build, commit: build.commit.slice(0, 9) }).map((group, at) =>
                group.map(([name, value], index) => (
                  <Fact key={name} name={name} value={value} spaced={at > 0 && index === 0} />
                )),
              )}
            </dl>
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog>
    </>
  );
}
