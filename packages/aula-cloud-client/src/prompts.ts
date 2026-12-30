// What a person can ask the agent about a playlist and about a video: the items of their "…" menus, and
// the prompt of each. Then what they ask about the voices and the music, about an issue, about a comment on a draft, and about a draft, a version, a download or a run that failed. The app does none of this itself: the agent works in a clone of the project.

import type { BranchProps, Comment, DownloadRow, Finding, ProjectPath, RunRow } from "./generated/contract.ts";
import { findingFile, findingPlace, type Issue } from "./page-texts.ts";

/** What a prompt names. */
export interface PromptOf {
  /** The project, in quotes, with its id in code mode. */
  readonly project: string;
  /** The playlist or the video, in quotes. A video has its playlist too. */
  readonly it: string;
  /** The last video of the playlist, in quotes. */
  readonly last: string;
}

/** Two ways to do one thing, and what is true of each. */
export interface Ways {
  readonly names: readonly [string, string];
  readonly facts: readonly { readonly name: string; readonly values: readonly [string, string] }[];
}

/** The dialog of a prompt. */
export interface PromptText {
  readonly title: string;
  /** What the person must know before they give the prompt to the agent. */
  readonly description?: string | null | undefined;
  /** What the person changes in the prompt, when a part of it is an example. */
  readonly example?: string | null | undefined;
  /** The two ways in which the agent can do it: a table with a column for each. */
  readonly ways?: Ways | null | undefined;
  /** What else the person can ask for. */
  readonly options?: readonly string[] | null | undefined;
  readonly text: string;
}

/** An item of a menu, and its dialog. `Names` is what its text names. */
export interface Prompt<Names = PromptOf> extends Omit<PromptText, "text"> {
  readonly item: string;
  readonly text: (names: Names) => string;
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

/** The prompt that makes the MP4 file of a video. The agent chooses where: METHOD.md of aula-method, "Share", has the same rule
 * and its reasons. */
export const DOWNLOAD_VIDEO = {
  item: "Download video",
  title: "Download video",
  ways: {
    names: ["On the agent's computer", "On aula-cloud"],
    facts: [
      { name: "Size", values: ["Up to 4K", "Up to 1080p, 60 frames a second"] },
      {
        name: "Needs",
        values: ["ffmpeg and the source of the project. For 4K, 8 GB of memory or more", "Nothing"],
      },
      {
        name: "Voices",
        values: ["Each voice of the video", "Each voice of the video"],
      },
    ],
  },
  options: [
    "Burned-in subtitles: always in the picture, for social media",
    "No subtitles",
    "4K: only on the agent's computer",
    "A smaller file: 720p, or 30 frames a second",
    "Another voice of the video",
  ],
  text: ({ project, it }: Pick<PromptOf, "project" | "it">) =>
    [
      `In the aula-cloud project ${project}, make the MP4 file of ${it}. Choose where to make it:`,
      "1. Look at your computer: its memory, and if ffmpeg is there.",
      "2. With 8 GB of memory or more, and ffmpeg: clone the project and run aula export. For a voice of the server, make a narration URL with the tool make_narration_url, and run aula export with it.",
      "3. With less memory, or no ffmpeg: use the tool export of aula-cloud.",
      "4. Only your computer can make 4K, with --resolution 2160. In ~/.config/aula/config.jsonc, set limits.maxMemoryGigabytes to 8 or more, from the memory that your computer has: with no setting, aula uses 4. When your computer cannot make 4K, tell me why, and ask me before you make a smaller file.",
      "5. Tell me which of the two you used, and give me the file or its link.",
    ].join("\n"),
} satisfies Prompt;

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
  DOWNLOAD_VIDEO,
  {
    item: "Remove the video",
    title: "Remove a video",
    text: ({ project, it }) => `In the aula-cloud project ${project}, remove ${it}. Show me the draft.`,
  },
];

/** The step that lets the person hear the files of a command. */
const OPEN_SOUNDS =
  "Open the index.html of that folder for me: it plays the sounds. If you cannot open a page on my computer, give me the sound files.";

/** What the person changes in a prompt about one video. */
const YOUR_VIDEO = "Change “My video” to the name of your video.";

/** The prompts of the page Narration: to hear the voices, the narration and the music. The agent makes the sounds on its
 * computer. */
export const SOUND_PROMPTS: readonly Prompt<{ readonly org: string }>[] = [
  {
    item: "Hear all the voices",
    title: "Hear all the voices",
    text: ({ org }) =>
      [
        "Let me hear all the voices of aula-cloud.",
        "1. Get the voices and their prices with the tool voices of aula-cloud.",
        `2. Make a narration URL of the organization ${org} with the tool make_narration_url.`,
        "3. Say one phrase in each voice, in the language of the voices: npx -y @beff/aula-cli@latest speak <out> --text <phrase> --speech-server <url>, with --narrator <voice> for each voice. <out> is a new folder.",
        `4. ${OPEN_SOUNDS}`,
        "5. Tell me the price of one minute of each voice.",
      ].join("\n"),
  },
  {
    item: "Choose a voice for a video",
    title: "Choose a voice for a video",
    example: YOUR_VIDEO,
    text: ({ org }) =>
      [
        `In the aula-cloud organization ${org}, help me to choose the voice of the video “My video”.`,
        "1. Clone its project and read its script.",
        "2. Get the voices with the tool voices of aula-cloud, and choose the ones that fit the video.",
        "3. Make a narration URL with the tool make_narration_url.",
        "4. Say some sentences of the video in these voices: aula speak <out> --video <id> <chapter>:<line> --speech-server <url>, with --narrator <voice> for each voice. <out> is a new folder outside the project.",
        `5. ${OPEN_SOUNDS}`,
        "6. Tell me which voice you prefer and why, and the price of each one.",
        "7. When I choose a voice, make it the narrator of the video in a draft, and show me the draft.",
      ].join("\n"),
  },
  {
    item: "Hear the narration of a video",
    title: "Hear the narration of a video",
    example: YOUR_VIDEO,
    text: ({ org }) =>
      [
        `In the aula-cloud organization ${org}, let me hear each sentence of the video “My video” by itself.`,
        "1. Clone its project. For a voice of the server, make a narration URL with the tool make_narration_url.",
        "2. Speak the sentences: aula speak <out> --video <id>, with --speech-server <url> for a voice of the server. <out> is a new folder outside the project.",
        `3. ${OPEN_SOUNDS}`,
        "4. I tell you which words sound wrong. Give each one its exact sounds, as reference/narration.md of the method says, and speak its sentence again with <chapter>:<line>.",
        "5. When all the words sound correct, show me the draft.",
      ].join("\n"),
  },
  {
    item: "Choose the music",
    title: "Choose the music of a video",
    example: YOUR_VIDEO,
    text: ({ org }) =>
      [
        `In the aula-cloud organization ${org}, help me to choose the music of the video “My video”.`,
        "1. Clone its project and read its script. Read what each music track is good for: aula music.",
        "2. Make a sound file of each track: aula music <out> --seed <the seed of the video>. <out> is a new folder outside the project.",
        `3. ${OPEN_SOUNDS}`,
        "4. Tell me which track you prefer and why. If I want another mix of a track, make some with other seeds.",
        "5. When I choose one, write its track and its seed into the video in a draft, and show me the draft.",
      ].join("\n"),
  },
];

/** The prompt about an open issue: in the draft `branch`, or in a new draft when the page is not of a draft. */
export const issuePrompt = (
  { org, address, branch }: ProjectPath & { readonly branch?: string | null | undefined },
  { id, text, paragraph }: Issue,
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
        text: `${project}, do what the issue ${id} asks. ${about} Make the change in a draft. Then add the issue to the list of the draft ${list} Show me the draft.`,
      }
    : {
        title: "Ask your agent about this issue",
        text: `${project}, look at the issue ${id} and the draft ${branch}. ${about} Look if the draft does what the issue asks. If it does not, correct the draft and push it. Then add the issue to the list of the draft ${list}`,
      };
};

/** What the comment of the prompt is on. */
function onWhat(place: Comment["place"], revision: number | null | undefined): string {
  if (place == null) return "on the whole draft";
  const sentence = `on the sentence ${quoted(place.paragraph)} of the video ${quoted(place.title)}`;
  if (place.says == null || revision == null || place.says.kind === "same") return sentence;
  const now = place.says.kind === "gone" ? "does not say any more" : `says as ${quoted(place.says.text)}`;
  return `${sentence}, which revision ${String(revision)} ${now}`;
}

/** The prompt about an open comment on a draft. */
export const commentPrompt = (
  { org, address, branch }: Pick<BranchProps, "org" | "address" | "branch">,
  { id, text, place }: Comment,
  /** The number of the revision that the page shows. */
  revision: number | null | undefined,
): PromptText => ({
  title: "Ask your agent about this comment",
  text: [
    `In the aula-cloud project with the address ${org}/${address}, do what the comment ${id} on the draft ${branch} asks.`,
    `The comment is ${quoted(text)}, ${onWhat(place, revision)}.`,
    "Read its answers with the tool comments. Correct the draft and push.",
    "Then close the comment with the tool answer, with the commit that you pushed.",
    "If you cannot do it, answer the comment and tell me.",
  ].join(" "),
});

/** The prompt about a draft or a version whose videos could not be prepared. The errors are for the agent, so it reads
 * them with a tool. */
export const notReadyPrompt = (
  { org, address }: Pick<ProjectPath, "org" | "address">,
  of:
    | { readonly kind: "draft"; readonly branch: string; readonly number: number }
    | { readonly kind: "version"; readonly number: number },
): PromptText => {
  const it =
    of.kind === "draft"
      ? `the revision ${String(of.number)} of the draft ${of.branch}`
      : `version ${String(of.number)}`;
  const where = of.kind === "draft" ? "in the draft" : "in a new draft";
  return {
    title: `Ask your agent about this ${of.kind}`,
    text: [
      `In the aula-cloud project with the address ${org}/${address}, the build of ${it} failed.`,
      `Read its errors with the tool ${of.kind === "draft" ? "draft" : "project"}. Correct them ${where} and push it.`,
      "Then show me the draft.",
    ].join(" "),
  };
};

/** The prompt about a download whose file could not be made. */
export const downloadPrompt = (
  { org, address }: Pick<ProjectPath, "org" | "address">,
  { id, run, title }: Pick<DownloadRow, "id" | "run" | "title">,
): PromptText => ({
  title: "Ask your agent about this download",
  text: [
    `In the aula-cloud project with the address ${org}/${address}, the run ${String(run)} of the download ${String(id)} failed. It makes the MP4 file of the video ${quoted(title)}.`,
    "Read its errors with the tool errors, and tell me the cause.",
    "If the video is the cause, correct it in a draft and show me the draft. If not, make the file again with the tool retry.",
  ].join(" "),
});

/** The prompt about a run that failed. */
export const runPrompt = (
  { org, address, run, step }: Pick<RunRow, "org" | "address" | "run" | "step">,
  errors: readonly Finding[],
): PromptText => ({
  title: "Ask your agent about this run",
  text: [
    `In the aula-cloud project with the address ${org}/${address}, run ${String(run)} failed${step == null ? "" : ` at ${step}`}.`,
    "Correct these errors in its draft, or in a new draft when it is published, and push it. Then show me the draft.",
    ...errors.map((error) => {
      const file = findingFile(error);
      const place = [findingPlace(error), file == null ? null : `(${file})`].filter((part) => part != null).join(" ");
      return `\n${place === "" ? "" : `${place}: `}${error.message}${error.fix == null ? "" : `\nFix: ${error.fix}`}`;
    }),
  ].join("\n"),
});
