// The texts and the links that the pages of the web app write from their data. No I/O and no React.

import type { PageLink } from "aula-inertia";
import { clockOf } from "aula-ui/clock";

import type { CloudDecl } from "./app.ts";
import type { Calendar } from "./calendar.ts";
import { chapterName } from "./clock.ts";
import type {
  Base,
  ChangeCounts,
  ChangeState,
  ChapterChange,
  Changes,
  Check,
  OpenIssue,
  Platform,
  PlaylistChange,
  RunState,
  TopBarLevel,
  VideoChange,
} from "./generated/contract.ts";
import type { Finding } from "aula-contract";
import { fill, plural as formOf } from "aula-ui/ui-catalog";
import { type CloudStrings, counted } from "./ui-catalog/index.ts";

/** An issue, in each list of issues. */
export type Issue = Omit<OpenIssue, "place">;

/** What the link reads of a place in the code browser. */
type LinkLocation = {
  readonly view?: string | null | undefined;
  readonly ref?: string | null | undefined;
  readonly tab?: string | null | undefined;
  readonly file?: string | null | undefined;
  readonly path?: string | null | undefined;
};

/** The link of the code browser at a place: the tree and blob paths of GitHub, with the ref before
 * the path. The tab Commits has the link of the page of the commits of a branch. */
export const codeLink = (
  { org, address }: { readonly org: string; readonly address: string },
  location: LinkLocation,
): PageLink<CloudDecl> => {
  if (location.view === "create") return { to: "/{org}/projects/{address}", params: { org, address } };
  const ref = location.ref == null || location.ref === "" ? "main" : location.ref;
  if (location.tab === "commits") {
    return { to: "/{org}/projects/{address}/commits/{...branch}", params: { org, address, branch: ref } };
  }
  if (location.file != null && location.file !== "") {
    return {
      to: "/{org}/projects/{address}/blob/{...path}",
      params: { org, address, path: `${ref}/${location.file}` },
    };
  }
  const path = location.path ?? "";
  return {
    to: "/{org}/projects/{address}/tree/{...path}",
    params: { org, address, path: path === "" ? ref : `${ref}/${path}` },
  };
};

/** A time in milliseconds as GitHub writes it: `4s`, `1m 4s`, `1h 2m 3s`. */
export const duration = (ms: number): string => {
  const seconds = Math.floor(ms / 1000);
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  return [
    hours > 0 ? `${String(hours)}h ` : "",
    seconds >= 60 ? `${String(minutes)}m ` : "",
    `${String(seconds % 60)}s`,
  ].join("");
};

/** Whether a run is not ended. */
export const isActive = ({ state }: { readonly state: RunState | "none" }): boolean =>
  state === "queued" || state === "running";

/** The state of the build of a revision or of a version. The server starts a build that is not there by itself, so it waits
 * for its turn. `ended`: the server starts no build, for example because the draft is closed. */
export const buildState = (check: Check | null | undefined, ended: boolean): RunState | "none" =>
  check?.state ?? (ended ? "none" : "queued");

/** An amount of dollars: `$4`, `$1.20`, or `$0.0041` for less than one cent. The numbers are those of `Dollars::for_person` of the
 * server, so a bar has the numbers of a refusal. */
export const dollars = (amount: number): string => {
  const micros = Math.round(amount * 1_000_000);
  if (micros > 0 && micros < 10_000) return `$${(micros / 1_000_000).toFixed(6).replace(/0+$/, "")}`;
  return `$${(Math.floor((micros + 5000) / 10_000) / 100).toFixed(2).replace(/\.00$/, "")}`;
};

/** A count with its singular or plural noun. */
export const plural = (count: number, one: string, many: string): string =>
  `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

/** The video and the chapter of a finding: `card-payment › Chapter 2`. Null: it is of the project. */
export const findingPlace = (strings: CloudStrings, { video, chapterNumber }: Finding): string | null | undefined => {
  if (video == null || chapterNumber == null) return video;
  return `${video} › ${chapterName(strings, chapterNumber)}`;
};

/** The file of a finding and its line: `card-payment/two-banks-talk.ts:15`. */
export const findingFile = ({ file, line }: Finding): string | null | undefined =>
  file == null || line == null ? file : `${file}:${String(line)}`;

/** The day of a time in the zone of the person (`2026-12-18T14:05`) as `18 Dec`, or as `18 Dec 2025` when it is of another
 * year than today. */
export function day(
  { time }: CloudStrings,
  local: string,
  { today }: Pick<ReturnType<Calendar["days"]>, "today">,
): string {
  const year = local.slice(0, 4);
  return fill(today.startsWith(year) ? time.day : time.dayOfYear, {
    day: Number(local.slice(8, 10)),
    month: time.months[Number(local.slice(5, 7)) - 1] ?? "",
    year,
  });
}

/** The hour of a time in the zone of the person (`2026-12-18T14:05`) as `14:05`. */
export const hour = (local: string): string => local.slice(11, 16);

/** The day of a time in the zone of the person as they say it now: "Today", "Yesterday", or as `day`. */
export function dayName(strings: CloudStrings, local: string, days: ReturnType<Calendar["days"]>): string {
  if (local.startsWith(days.today)) return strings.time.today;
  return local.startsWith(days.yesterday) ? strings.time.yesterday : day(strings, local, days);
}

/** A time (ISO 8601, UTC) as `2026-12-18 14:05 UTC`. */
export const shortTime = (time: string): string => `${time.slice(0, 16).replace("T", " ")} UTC`;

/** The names of parts in one line: "Title, narrator". */
const partsLine = (names: readonly string[]): string =>
  names.map((name, at) => (at === 0 ? name : name.toLowerCase())).join(", ");

/** What is not the same in a chapter: "Narration, picture". */
export const chapterLine = ({ changes }: CloudStrings, { parts }: ChapterChange): string =>
  partsLine(parts.map((part) => changes.chapterParts[part]));

/** What is not the same in a playlist, without the parts whose old and new text show below: "Order of the videos". */
export const playlistLine = ({ changes }: CloudStrings, { parts }: PlaylistChange): string =>
  partsLine(
    parts.filter(({ before, after }) => before == null && after == null).map(({ part }) => changes.playlistParts[part]),
  );

/** How many of `chapters` are chapters for a person: the intro (0) is not one of them. */
export const chapterCount = (strings: CloudStrings, chapters: readonly { readonly number: number }[]): string =>
  counted(strings.project.chapters, chapters.filter(({ number }) => number > 0).length, strings);

/** What a version does to `count` things: "1 video added". `what` names them with their count. */
const withState = ({ changes, language }: CloudStrings, state: ChangeState, count: number, what: string): string =>
  fill(formOf(changes.counts[state], count, language), { what });

/** Counts of videos or of chapters in one line: "1 video added, 2 changed". Only the first one names what it counts. */
const countsLine = (
  strings: CloudStrings,
  states: readonly ChangeState[],
  countOf: (state: ChangeState) => number,
  first: (state: ChangeState) => string,
): string =>
  states
    .filter((state) => countOf(state) > 0)
    .map((state, at) =>
      at === 0
        ? first(state)
        : withState(strings, state, countOf(state), countOf(state).toLocaleString(strings.language)),
    )
    .join(", ");

/** The paragraphs that are the same: "3 paragraphs unchanged". */
export const sameParagraphs = (strings: CloudStrings, count: number): string =>
  withState(strings, "same", count, counted(strings.changes.paragraphs, count, strings));

/** What a version does to `chapters`, the intro too: "3 chapters added", "Intro added", or "Intro and 3 chapters added". */
export function chaptersAre(
  strings: CloudStrings,
  state: ChangeState,
  chapters: readonly { readonly number: number }[],
): string {
  const { intro, introAnd } = strings.changes;
  const count = chapterCount(strings, chapters);
  if (chapters.every(({ number }) => number > 0)) return withState(strings, state, chapters.length, count);
  if (chapters.length === 1) return intro[state];
  return withState(strings, state, chapters.length, fill(introAnd, { chapters: count }));
}

/** What a version changes, in one line: "1 video added, 7 unchanged. The project changed." */
export function versionLine(strings: CloudStrings, counts: ChangeCounts): string {
  const { changes } = strings;
  const line =
    counts.added + counts.removed + counts.changed === 0
      ? changes.noVideo
      : `${countsLine(
          strings,
          ["added", "removed", "changed", "same"],
          (state) => counts[state],
          (state) => withState(strings, state, counts[state], counted(strings.project.videos, counts[state], strings)),
        )}.`;
  return counts.project ? `${line} ${changes.theProject}` : line;
}

/** The same, of a draft or of a version whose videos show below it. */
export function changesLine(strings: CloudStrings, base: Base, { videos, project }: Changes): string {
  if (base.kind === "none") return strings.changes.noBase;
  const count = (state: ChangeState) => videos.filter((video) => video.state === state).length;
  return versionLine(strings, {
    added: count("added"),
    removed: count("removed"),
    changed: count("changed"),
    same: count("same"),
    project: project != null,
  });
}

/** What a video row says: "1 chapter changed, 1 added · Title" for a changed video, or "7 chapters · 3:10". */
export function videoRowLine(strings: CloudStrings, video: VideoChange): string {
  if (video.state !== "changed") return `${chapterCount(strings, video.chapters)} · ${clockOf(video.seconds)}`;
  const chapters = (state: ChangeState) => video.chapters.filter((chapter) => chapter.state === state);
  const counts = countsLine(
    strings,
    ["changed", "added", "removed"],
    (state) => chapters(state).length,
    (state) => chaptersAre(strings, state, chapters(state)),
  );
  const parts = partsLine(video.parts.map(({ part }) => strings.changes.videoParts[part]));
  return [counts, parts].filter((text) => text !== "").join(" · ");
}

/** Who did something: the person on a page, or the agent of the person with a tool. */
export const actorOf = ({ person, platform }: { readonly person: string; readonly platform: Platform }): string =>
  platform === "mcp" ? `${person}'s agent` : person;

/** The name of a level between a project and a page. */
export function levelName({ projectTabs, versions }: CloudStrings, { of }: TopBarLevel): string {
  switch (of.kind) {
    case "draft":
      return of.name;
    case "version":
      return fill(versions.version, { number: of.number });
    case "history":
      return projectTabs.history;
    case "runs":
      return projectTabs.runs;
  }
}
