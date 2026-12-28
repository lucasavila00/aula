// What a person can ask the agent about a playlist and about a video: the items of their "…" menus, and
// the prompt of each. Then what they ask about an issue, about a thread of a draft, about a build that failed, about an MP4 file, and about a narration URL. The app does none of this itself: the agent works in a clone of the project.

import type {
  BranchProps,
  BuildRow,
  DownloadRow,
  Finding,
  NarrationUrl,
  ProjectPath,
  Thread,
} from "./generated/contract.ts";
import { findingFile, findingPlace, type Issue } from "./page-texts.ts";

/** What a prompt names. */
export interface PromptOf {
  /** The project, in quotes, with its id in code mode. */
  readonly project: string;
  /** The playlist or the video, in quotes. A video has its playlist too, when the project has playlists. */
  readonly it: string;
  /** The last video of the playlist, in quotes. */
  readonly last: string;
}

/** The dialog of a prompt. */
export interface PromptText {
  readonly title: string;
  /** What the agent does, when it is not a change in a draft. */
  readonly description?: string | null | undefined;
  /** What the person changes in the prompt, when a part of it is an example. */
  readonly example?: string | null | undefined;
  /** What else the person can ask for. */
  readonly options?: readonly string[] | null | undefined;
  readonly text: string;
}

/** An item of a menu, and its dialog. */
export interface Prompt extends Omit<PromptText, "text"> {
  readonly item: string;
  readonly text: (names: PromptOf) => string;
}

/** A name in a prompt. A name that has a curly quote or a line break is a JSON string, so its end is
 * clear. */
export const quoted = (name: string): string => (/[“”\p{Cc}]/u.test(name) ? JSON.stringify(name) : `“${name}”`);

export const PLAYLIST_PROMPTS: readonly Prompt[] = [
  {
    item: "Rename",
    title: "Rename a playlist",
    example: "Change “New name” to the name that you want.",
    text: ({ project, it }) => `In the aula-cloud project ${project}, rename ${it} to “New name”. Show me the draft.`,
  },
  {
    item: "Change the order of the videos",
    title: "Change the order of the videos",
    example: "Change this to the order that you want.",
    text: ({ project, it, last }) =>
      `In the aula-cloud project ${project}, make ${last} the first video of ${it}. Show me the draft.`,
  },
  {
    item: "Add a video",
    title: "Add a video",
    example: "Change “strong passwords” to your subject.",
    text: ({ project, it }) =>
      `In the aula-cloud project ${project}, add a video about strong passwords to ${it}. Show me the draft.`,
  },
  {
    item: "Remove the playlist",
    title: "Remove a playlist",
    text: ({ project, it }) =>
      `In the aula-cloud project ${project}, remove ${it} and all its videos. Show me the draft.`,
  },
];

export const VIDEO_PROMPTS: readonly Prompt[] = [
  {
    item: "Rename",
    title: "Rename a video",
    example: "Change “New name” to the name that you want.",
    text: ({ project, it }) => `In the aula-cloud project ${project}, rename ${it} to “New name”. Show me the draft.`,
  },
  {
    item: "Change something in the video",
    title: "Change something in a video",
    example: "Change “make its first chapter shorter” to what you want.",
    text: ({ project, it }) =>
      `In the aula-cloud project ${project}, change ${it}: make its first chapter shorter. Show me the draft.`,
  },
  {
    item: "Change the narrator",
    title: "Change the narrator of a video",
    example: "Change “George” to the voice that you want. Your agent can list the voices.",
    text: ({ project, it }) =>
      `In the aula-cloud project ${project}, change the narrator of ${it} to “George”. Show me the draft.`,
  },
  {
    item: "Download video",
    title: "Download video",
    description: "Your agent makes the file. Copy this and give it to your agent.",
    // Each option is one of the tool `export`.
    options: [
      "Burned-in subtitles: always in the picture, for social media",
      "No subtitles",
      "A smaller file: 720p, or 30 frames a second",
      "Another voice of the video",
    ],
    text: ({ project, it }) =>
      `In the aula-cloud project ${project}, make the MP4 file of ${it} with the tool export. Give me the link of the file when it is ready.`,
  },
  {
    item: "Remove the video",
    title: "Remove a video",
    text: ({ project, it }) => `In the aula-cloud project ${project}, remove ${it}. Show me the draft.`,
  },
];

/** The prompt about an open issue: in the draft `branch`, or in a new draft when the page is not of a draft. */
export const issuePrompt = (
  { org, address, branch }: ProjectPath & { readonly branch?: string | null | undefined },
  { id, video, text, paragraph }: Issue,
  /** Whether the video still has the paragraph of the issue. */
  said: "in the video" | "gone",
): PromptText => {
  const where = `on the sentence ${quoted(paragraph)}${said === "gone" ? ", which the video does not have any more" : ""}`;
  const about = `The issue is ${quoted(text)}, ${where}.`;
  const project = `In the aula-cloud project with the address ${org}/${address}`;
  const list = "with the tool fixes. Keep the issues that the list already has.";
  return branch == null
    ? {
        title: "Ask your agent about this issue",
        text: `${project}, do what the issue ${id} on the video ${video} asks. ${about} Make the change in a draft. Then add the issue to the list of the draft ${list} Show me the draft.`,
      }
    : {
        title: "Ask your agent about this issue",
        description: "Your agent looks if the draft does what the issue asks. Copy this and give it to your agent.",
        text: `${project}, look at the issue ${id} and the draft ${branch}. ${about} Look if the draft does what the issue asks. If it does not, correct the draft and push it. Then add the issue to the list of the draft ${list}`,
      };
};

/** The prompt about an open thread of a draft. */
export const threadPrompt = (
  { org, address, branch }: Pick<BranchProps, "org" | "address" | "branch">,
  { id }: Thread,
): PromptText => ({
  title: "Ask your agent about this comment",
  description: "Your agent does what the comment asks, in the draft. Copy this and give it to your agent.",
  text: [
    `In the aula-cloud project with the address ${org}/${address}, read the comment ${id} on the draft ${branch} with the tool threads.`,
    "Do what it asks in the draft and push.",
    "Then close the comment with the tool answer, with the commit that you pushed.",
    "If you cannot do it, answer the comment and tell me.",
  ].join(" "),
});

/** The prompt about a build that failed. */
export const buildPrompt = (
  { org, address, branch, job, step }: Pick<BuildRow, "org" | "address" | "branch" | "job" | "step">,
  errors: readonly Finding[],
): PromptText => ({
  title: "Ask your agent about this build",
  description: "Your agent corrects the errors in the draft. Copy this and give it to your agent.",
  text: [
    `In the aula-cloud project with the address ${org}/${address}, the build of ${branch === "main" ? "the published version" : `the draft ${branch}`} failed${step == null ? "" : ` at ${step}`} (job ${String(job)}).`,
    `Correct these errors in ${branch === "main" ? "a new draft" : "the draft"} and push it. Then show me the draft.`,
    ...errors.map((error) => {
      const file = findingFile(error);
      const place = [findingPlace(error), file == null ? null : `(${file})`].filter((part) => part != null).join(" ");
      return `\n${place === "" ? "" : `${place}: `}${error.message}${error.fix == null ? "" : `\nFix: ${error.fix}`}`;
    }),
  ].join("\n"),
});

/** The prompt that asks for an MP4 file again: it failed, or it is expired. */
export const filePrompt = (
  { org, address }: ProjectPath,
  { video, commit, narrator, height, fps, captions, state }: DownloadRow,
): PromptText => ({
  title: "Ask your agent for this file",
  description: "Your agent asks for the same file again. Copy this and give it to your agent.",
  text: [
    `In the aula-cloud project with the address ${org}/${address}, make the MP4 file of the video ${video} again with the tool export.`,
    `Give it these options: commit ${commit}, narrator ${narrator}, height ${String(height)}, fps ${String(fps)}, captions ${captions}.`,
    ...(state.kind === "failed"
      ? [`The last time, it failed: ${quoted(state.error)}. If it fails again, tell me why.`]
      : []),
    "Give me the link of the file when it is ready.",
  ].join(" "),
});

/** The prompt that makes a narration URL. */
export const NEW_NARRATION_URL: PromptText = {
  title: "Ask your agent for a narration URL",
  description: "Your agent makes the URL and shows it one time. Copy this and give it to your agent.",
  example: "Change “For Ben” to the name that you want. A URL works for 1, 7 or 30 days.",
  text: "In aula-cloud, make a narration URL with the name “For Ben” that works for 7 days. Give me the URL.",
};

/** The prompt that expires a narration URL. */
export const expirePrompt = ({ id, name }: Pick<NarrationUrl, "id" | "name">): PromptText => ({
  title: "Ask your agent to expire this narration URL",
  description: "The URL then never works again. Copy this and give it to your agent.",
  text: `In aula-cloud, expire the narration URL ${quoted(name)} with the id ${String(id)}.`,
});
