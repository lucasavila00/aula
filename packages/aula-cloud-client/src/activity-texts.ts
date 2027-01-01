// What a row of the activity says, in the language of the person: the template of its sentence, with the names in it. No I/O and no
// React.
import { fill } from "aula-ui/ui-catalog";

import { SETUPS } from "./agent-steps.tsx";
import type {
  ActivityRow,
  AgentSetup,
  DownloadOutcome,
  FileOf,
  InstallAction,
  Makes,
  NotPassed,
  OnTask,
  SettingValue,
} from "./generated/contract.ts";
import { duration } from "./page-texts.ts";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** A sentence with no name of who did it. */
export type Said = {
  /** The text, with a `{name}` for each of `parts`. */
  readonly text: string;
  readonly parts: Readonly<Record<string, string>>;
  /** The part that is the link, when its thing has a page. */
  readonly link: string | null | undefined;
  /** The end of a request for a file: a text with `{did}` for the sentence, and its parts. */
  readonly outcome: { readonly text: string; readonly parts: Readonly<Record<string, string>> } | null | undefined;
};

const said = (text: string, parts: Said["parts"], link: Said["link"]): Said => ({ text, parts, link, outcome: null });

/** A size: `84 MB`, or `0.4 MB` for a small file. */
const sizeText = ({ language }: CloudStrings, bytes: number): string => {
  const megabytes = Math.max(Math.floor(bytes / 100_000), 1) / 10;
  const shown = megabytes < 10 ? megabytes : Math.floor(megabytes);
  return `${shown.toLocaleString(language, { minimumFractionDigits: megabytes < 10 ? 1 : 0 })} MB`;
};

/** A file: `Bonds, v12, George, 1080p, 60 fps, no captions`. */
const fileText = ({ file }: CloudStrings, { title, version, options }: FileOf): string => {
  const { voice, height, fps, captions } = options;
  const shown = `${title}, ${version}, ${voice}, ${String(height)}p, ${String(fps)} fps`;
  return fill(file.captions[captions], { file: shown });
};

/** What a run makes. With code mode off it is a file, with no number. */
const taskText = (strings: CloudStrings, task: number, makes: Makes, codeMode: boolean): string => {
  const { build, download, file } = strings.activity;
  if (makes.kind === "build") return fill(build, { id: task, commit: makes.commit.slice(0, 7) });
  const of = fileText(strings, makes);
  return codeMode ? fill(download, { id: task, file: of }) : fill(file, { file: of });
};

/** Why a run did not pass. The error of a run is in English. */
const notPassedText = ({ activity }: CloudStrings, why: NotPassed): string =>
  why.kind === "stoppedBy" ? fill(activity.stoppedBy, { person: why.person }) : why.error;

const outcomeText = (strings: CloudStrings, outcome: DownloadOutcome): Said["outcome"] => {
  const { made, notMade, notMadeWhy } = strings.activity;
  if (outcome.kind === "made") {
    return {
      text: made,
      parts: { time: duration(outcome.milliseconds), size: sizeText(strings, outcome.size) },
    };
  }
  if (outcome.why == null) return { text: notMade, parts: {} };
  return { text: notMadeWhy, parts: { why: notPassedText(strings, outcome.why) } };
};

/** What the person or their agent did. */
export function saidOf(
  strings: CloudStrings,
  { action, outcome }: Pick<ActivityRow, "action" | "outcome">,
  codeMode: boolean,
): Said {
  const { did, visibility, run } = strings.activity;
  const onTask = ({ task, makes, projectName }: OnTask) => ({
    task: taskText(strings, task, makes, codeMode),
    project: projectName,
  });
  if (action.kind === "projectVisibilityChanged")
    return said(visibility[action.visibility], { name: action.name }, "name");
  const text = did[action.kind];
  switch (action.kind) {
    case "projectCreated":
    case "projectArchived":
      return said(text, { name: action.name }, "name");
    case "projectAddressChanged":
      return said(text, { name: action.name, was: action.was, became: action.became }, "name");
    case "projectRenamed":
      return said(text, { was: action.was, became: action.became }, "became");
    case "draftRenamed":
      return said(text, { was: action.was, became: action.became, project: action.projectName }, "became");
    case "draftCreated":
    case "draftPushed":
    case "draftPublished":
    case "draftClosed":
    case "commentStarted":
    case "commentClosed":
    case "commentReopened":
    case "commentArchived":
      return said(text, { draft: action.draftName, project: action.projectName }, "draft");
    case "taskRetried":
      return said(text, onTask(action), "task");
    case "downloadRequested": {
      const asked = said(text, onTask(action), "task");
      return outcome == null ? asked : { ...asked, outcome: outcomeText(strings, outcome) };
    }
    case "fileDownloaded": {
      const parts = { task: taskText(strings, action.task, action.makes, false), project: action.projectName };
      return said(text, { ...parts, size: sizeText(strings, action.size) }, "task");
    }
    case "runStopped":
    case "runMovedToTop":
      return said(text, { ...onTask(action), run: fill(run, { run: action.run }) }, "run");
    case "issueCreated":
    case "issueArchived":
      return said(text, { video: action.videoTitle, project: action.projectName }, "video");
    case "issueClosed":
      return said(text, { video: action.videoTitle, project: action.projectName, text: action.closedText }, "video");
    case "memberAdded":
      return said(text, { email: action.email, role: strings.roles[action.role] }, null);
    case "memberRemoved":
      return said(text, { email: action.email }, null);
    case "memberLeft":
      return said(text, {}, null);
    case "orgRenamed":
      return said(text, { was: action.was, became: action.became }, null);
    case "orgAddressChanged":
      return said(text, { name: action.name, was: action.was, became: action.became }, null);
  }
  return said(text, { name: action.name }, null);
}

/** The value of a setting. An amount is not rounded to cents: each change shows. */
function settingText({ language, panel }: CloudStrings, setting: SettingValue): string {
  switch (setting.kind) {
    case "count":
      return setting.value.toLocaleString(language);
    case "megabytes":
      return `${setting.value.toLocaleString(language)} MB`;
    case "dollars":
      return `$${String(setting.value)}`;
    case "switch":
      return setting.value ? panel.on : panel.off;
  }
  return setupsText({ panel }, setting.value);
}

/** The ways to connect an agent, in their order: "Claude, then Claude Team". */
export const setupsText = ({ panel }: Pick<CloudStrings, "panel">, setups: readonly AgentSetup[]): string =>
  setups.map((setup) => SETUPS[setup].name).reduce((first, second) => fill(panel.setupsInOrder, { first, second }));

/** What the install admin did. */
export function saidOfAdmin(strings: CloudStrings, action: InstallAction): Said {
  const { did, firstOwner } = strings.activity;
  const { settings, noneOfOrgs } = strings.panel;
  const text = did[action.kind];
  switch (action.kind) {
    case "settingChanged": {
      const [was, became] = [settingText(strings, action.was), settingText(strings, action.became)];
      return said(text, { setting: settings[action.setting], was, became }, null);
    }
    case "ownerChanged": {
      const { org, was, became } = action;
      return was == null ? said(firstOwner, { org, became }, null) : said(text, { org, was, became }, null);
    }
    case "autoJoinOrgChanged":
      return said(text, { was: action.was ?? noneOfOrgs, became: action.became ?? noneOfOrgs }, null);
  }
  return said(text, { email: action.email }, null);
}
