// The dialogs of the player: the voices and Info (#987, #1203). They are Kumo's `LayerDialog` in the
// box `.dialogs` of the player box, so they show in full screen. The UI state (src/ui/state.ts) opens and
// closes them (`dialog` and `info`); Kumo has the rest: the focus stays in the open dialog, and Escape,
// the cross and a click beside it ask the state to close it. The dialog of the voices opens with the
// focus on the current voice, and each dialog gives the focus back to the settings button, which opened
// it. settings.tsx loads this file when the viewer can open a dialog: a page that only plays a video
// does not download it.

import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { LayerDialog } from "@cloudflare/kumo";
import { type ReactNode, type Ref, useRef } from "react";

import { catalogLanguage, type NarrationCatalog, type NarrationLanguage, type Voice } from "@beff/aula";
import { Icon } from "aula-ui/icon";

import type { Shell } from "../shell.ts";
import { fill, type UiStrings } from "../ui-catalog/index.ts";
import { shownName, type UiEvent, type UiState } from "../ui/state.ts";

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
 * name, the value that `theme.narration.narrator` and `--voice` take. `currentRef` gets the current row. */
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
      {current ? <Icon name="check" className="size-4 flex-none text-accent" /> : null}
    </button>
  );
}

/** The rows of the dialog of the voices: "Use initial (<name>)", then a section for each group
 * (British English with aula-voice first, then American English), with each voice of the table: its
 * name, its gender ("non-commercial" too for a Phonon 40M voice, #1438), its id and its description.
 * The row of the setting is the current one. A pick closes the dialog (the state). */
function Voices({
  state,
  send,
  strings,
  row,
}: {
  state: DialogState;
  send: (event: UiEvent) => void;
  strings: UiStrings;
  row: Ref<HTMLButtonElement>;
}) {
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
            currentRef={row}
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
    // The voices of the page (`PageData.voices`): with `aula build --copy-cdn`, only the voices
    // that the site bundles (#1560).
    const shown = (state.catalog?.voices ?? []).filter(
      (voice) =>
        group.include(voice) && state.voices.includes(voice.id) && !state.pre?.some((one) => one.id === voice.id),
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
          className="m-0 px-3 pt-4 pb-1 text-[13px] leading-5 font-normal text-kumo-subtle"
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
      {state.voices.includes(initial) && (
        <VoiceRow
          picked={null}
          label={fill(strings.menu.useInitial, { name: shownName(state, initial) })}
          description=""
          current={current === ""}
          currentRef={row}
          onPick={(picked) => {
            send({ type: "voice click", picked });
          }}
        />
      )}
      {sections}
    </div>
  );
}

/** The fields of the UI state that the dialogs show. */
const shownOf = ({ dialog, info, settings, videoValues, catalog, voices, language, pre }: UiState) => ({
  dialog,
  info,
  settings,
  videoValues,
  catalog,
  voices,
  language,
  pre,
});

type DialogState = ReturnType<typeof shownOf>;

/** What the dialogs use. */
export type DialogsShell = "mounts" | "ui" | "strings" | "build";

/** The dialog of the voices, which the Narrator row opens, and the Info dialog (#1203): the "Made with
 * aula" line, then the name of the voice that speaks the video, as the Narrator row names it (#2422). The
 * versions and the commit are in the bug report only. */
export function Dialogs({ shell }: { shell: Pick<Shell, DialogsShell> }) {
  const state = useSelector(shell.ui.state, shownOf, { compare: shallow });
  const voice = useSelector(shell.build.voice, (value) => value);
  const row = useRef<HTMLButtonElement>(null);
  const { strings } = shell;
  const send = (event: UiEvent): void => {
    shell.ui.send(event);
  };
  const place = {
    container: shell.mounts.dialogs,
    closeLabel: strings.menu.close,
    finalFocus: () => shell.mounts.player.querySelector<HTMLElement>(".settings-button"),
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
            <Voices state={state} send={send} strings={strings} row={row} />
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
            <p className="made-with m-0">{strings.menu.madeWith}</p>
            {voice == null || voice === "" ? null : (
              <p className="playing-voice m-0 text-kumo-subtle">
                {fill(strings.menu.voiceTag, { voice: shownName(state, voice) })}
              </p>
            )}
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog>
    </>
  );
}
