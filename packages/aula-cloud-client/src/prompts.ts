// What a person can ask the agent about a playlist and about a video: the items of their "…" menus, and
// the prompt of each. Then what they ask about the voices and the music, about an issue, about a comment on a draft, and about a
// draft, a version, a download or a run that failed. The app does none of this itself: the agent works in a clone of the project.
// The catalogs have the texts (ui-catalog/en-prompts.ts).
import { fill } from "aula-ui/ui-catalog";
import type { Finding } from "aula-contract";

import type { BranchProps, Comment, DownloadRow, ProjectPath, RunRow } from "./generated/contract.ts";
import { findingFile, findingPlace, type Issue } from "./page-texts.ts";
import { textOfSpans } from "./sentence-cut.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** Two ways to do one thing, and what is true of each. */
export interface Ways {
  readonly names: readonly [string, string];
  readonly facts: readonly { readonly name: string; readonly values: readonly [string, string] }[];
}

/** The dialog of a prompt. */
export interface PromptText {
  readonly title: string;
  /** What the person changes in the prompt, when a part of it is an example. */
  readonly example?: string | null | undefined;
  /** The two ways in which the agent can do it: a table with a column for each. */
  readonly ways?: Ways | null | undefined;
  /** What else the person can ask for. */
  readonly options?: readonly string[] | null | undefined;
  readonly text: string;
}

/** An item of a menu, and its dialog. */
export interface Prompt extends PromptText {
  readonly item: string;
}

/** A name in a prompt. A name that has a curly quote or a line break is a JSON string, so its end is
 * clear. */
export const quoted = (name: string): string => (/[“”\p{Cc}]/u.test(name) ? JSON.stringify(name) : `“${name}”`);

/** The project in a prompt, with its address in code mode. */
export const promptProject = ({ prompts }: CloudStrings, name: string, address: string | null | undefined): string =>
  address == null ? quoted(name) : fill(prompts.projectAt, { project: quoted(name), address });

/** The video in a prompt: with its playlist, or with the commit of its build. */
export function promptVideo(
  { prompts }: CloudStrings,
  title: string,
  of?: { readonly playlist: string } | { readonly commit: string } | null | undefined,
): string {
  const video = quoted(title);
  if (of == null) return fill(prompts.video, { video });
  return "playlist" in of
    ? fill(prompts.videoOfPlaylist, { video, playlist: quoted(of.playlist) })
    : fill(prompts.videoAtCommit, { video, commit: of.commit });
}

/** `prompts` with the names in their texts. */
const withNames = (prompts: readonly Prompt[], names: Readonly<Record<string, string>>): readonly Prompt[] =>
  prompts.map((prompt) => ({ ...prompt, text: fill(prompt.text, names) }));

/** The items of the menu of a playlist. `last` is the title of its last video. */
export function playlistPrompts(
  { prompts: { playlist: of } }: CloudStrings,
  { project, playlist, last }: { readonly project: string; readonly playlist: string; readonly last: string },
): readonly Prompt[] {
  return withNames([of.rename, of.order, of.add, of.remove], {
    project,
    playlist: quoted(playlist),
    last: quoted(last),
  });
}

/** What the prompts about one video name: `promptProject` and `promptVideo`. */
export interface VideoNames {
  readonly project: string;
  readonly it: string;
}

/** The prompt that makes the MP4 file of a video. The agent chooses where: METHOD.md of aula-method, "Share", has the same rule
 * and its reasons. */
export function downloadVideo({ prompts: { download } }: CloudStrings, { project, it }: VideoNames): Prompt {
  const { item, title, onComputer, onCloud, size, needs, voices, options, text } = download;
  const fact = (of: typeof size): Ways["facts"][number] => ({ name: of.name, values: [of.onComputer, of.onCloud] });
  const ways: Ways = { names: [onComputer, onCloud], facts: [fact(size), fact(needs), fact(voices)] };
  return { item, title, ways, options, text: fill(text, { project, it }) };
}

/** The items of the menu of a video. */
export function videoPrompts(strings: CloudStrings, { project, it }: VideoNames): readonly Prompt[] {
  const { ofVideo } = strings.prompts;
  const names = { project, it };
  return [
    ...withNames([ofVideo.rename, ofVideo.change, ofVideo.narrator], names),
    downloadVideo(strings, names),
    ...withNames([ofVideo.remove], names),
  ];
}

/** The prompts of the page Narration of the organization `org`: to hear the voices, the narration and the music. The agent makes
 * the sounds on its computer. */
export const soundPrompts = ({ prompts: { sounds } }: CloudStrings, org: string): readonly Prompt[] =>
  withNames([sounds.voices, sounds.choose, sounds.narration, sounds.music], { org });

/** The prompt about an open issue. */
export function issuePrompt(
  { prompts: { issue } }: CloudStrings,
  { org, address }: ProjectPath,
  { id, text, paragraph }: Issue,
  /** Whether the video still has the paragraph of the issue. */
  said: "inVideo" | "gone",
): PromptText {
  const where = fill(issue[said], { sentence: quoted(paragraph) });
  return {
    title: issue.title,
    text: fill(issue.text, { address: `${org}/${address}`, id, text: quoted(text), where }),
  };
}

/** What the comment of the prompt is on. */
function onWhat({ prompts: { comment } }: CloudStrings, place: Comment["place"]): string {
  if (place == null) return comment.onDraft;
  const at = { sentence: quoted(place.paragraph), video: quoted(place.title) };
  if (place.says == null || place.says.kind === "same") return fill(comment.onSentence, at);
  const { revision } = place.says;
  return place.says.kind === "gone"
    ? fill(comment.gone, { ...at, revision })
    : fill(comment.changed, { ...at, revision, now: quoted(textOfSpans(place.says.after)) });
}

/** The prompt about an open comment on a draft. */
export function commentPrompt(
  strings: CloudStrings,
  { org, address, branch }: Pick<BranchProps, "org" | "address" | "branch">,
  { id, text, place }: Comment,
): PromptText {
  const { comment } = strings.prompts;
  const names = { address: `${org}/${address}`, id, branch, text: quoted(text), where: onWhat(strings, place) };
  return { title: comment.title, text: fill(comment.text, names) };
}

/** What `notReadyPrompt` is about. */
export type NotReadyOf =
  | { readonly kind: "draft"; readonly branch: string; readonly number: number }
  | { readonly kind: "version"; readonly number: number };

/** The prompt about a draft or a version whose videos could not be prepared. The errors are for the agent, so it reads
 * them with a tool. */
export function notReadyPrompt(
  { prompts: { notReady } }: CloudStrings,
  { org, address }: Pick<ProjectPath, "org" | "address">,
  of: NotReadyOf,
): PromptText {
  const { title, text } = notReady[of.kind];
  return { title, text: fill(text, { ...of, address: `${org}/${address}` }) };
}

/** The prompt about a download whose file could not be made. */
export function downloadPrompt(
  { prompts: { ofDownload } }: CloudStrings,
  { org, address }: Pick<ProjectPath, "org" | "address">,
  { id, run, title }: Pick<DownloadRow, "id" | "run" | "title">,
): PromptText {
  const names = { address: `${org}/${address}`, run, id, video: quoted(title) };
  return { title: ofDownload.title, text: fill(ofDownload.text, names) };
}

/** The prompt about a run that failed. The errors are those of the build, in English. */
export function runPrompt(
  strings: CloudStrings,
  { org, address, run, step }: Pick<RunRow, "org" | "address" | "run" | "step">,
  errors: readonly Finding[],
): PromptText {
  const of = strings.prompts.run;
  const names = { address: `${org}/${address}`, run };
  return {
    title: of.title,
    text: [
      step == null ? fill(of.failed, names) : fill(of.failedAt, { ...names, step }),
      of.text,
      ...errors.map((error) => {
        const file = findingFile(error);
        const place = [findingPlace(strings, error), file == null ? null : `(${file})`]
          .filter((part) => part != null)
          .join(" ");
        return `\n${place === "" ? "" : `${place}: `}${error.message}${error.fix == null ? "" : `\nFix: ${error.fix}`}`;
      }),
    ].join("\n"),
  };
}
