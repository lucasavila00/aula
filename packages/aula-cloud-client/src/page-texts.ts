// The texts and the links that the pages of the web app write from their data. No I/O and no React.

import type { PageLink } from "aula-inertia";
import { clockOf } from "aula-ui/clock";

import type { CloudDecl } from "./app.ts";
import type { Calendar } from "./calendar.ts";
import { chapterName } from "./clock.ts";
import type {
  ChapterChange,
  ChapterPart,
  Check,
  OpenIssue,
  Platform,
  PlaylistChange,
  PlaylistPart,
  RunState,
  VideoChange,
  ChangedVideoPart,
} from "./generated/contract.ts";
import type { Finding } from "aula-contract";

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
export const findingPlace = ({ video, chapterNumber }: Finding): string | null | undefined => {
  if (video == null || chapterNumber == null) return video;
  return `${video} › ${chapterName(chapterNumber)}`;
};

/** The file of a finding and its line: `card-payment/two-banks-talk.ts:15`. */
export const findingFile = ({ file, line }: Finding): string | null | undefined =>
  file == null || line == null ? file : `${file}:${String(line)}`;

const ORDINALS = new Intl.PluralRules("en", { type: "ordinal" });
const ENDINGS: Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = { one: "st", two: "nd", few: "rd" };

/** A place as `1st`, `2nd`, `3rd`, `4th`. */
export const ordinal = (place: number): string => `${String(place)}${ENDINGS[ORDINALS.select(place)] ?? "th"}`;

/** What a project says under its name: "2 playlists · 4 videos". */
export const countLine = (playlists: number, videos: number): string =>
  `${plural(playlists, "playlist", "playlists")} · ${plural(videos, "video", "videos")}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The day of a time in the zone of the person (`2026-12-18T14:05`) as `18 Dec`, or as `18 Dec 2025` when it is of another
 * year than today. */
export function day(local: string, { today }: Pick<ReturnType<Calendar["days"]>, "today">): string {
  const year = local.slice(0, 4);
  const date = `${String(Number(local.slice(8, 10)))} ${MONTHS[Number(local.slice(5, 7)) - 1] ?? ""}`;
  return today.startsWith(year) ? date : `${date} ${year}`;
}

/** The hour of a time in the zone of the person (`2026-12-18T14:05`) as `14:05`. */
export const hour = (local: string): string => local.slice(11, 16);

/** The day of a time in the zone of the person as they say it now: "Today", "Yesterday", or as `day`. */
export function dayName(local: string, days: ReturnType<Calendar["days"]>): string {
  if (local.startsWith(days.today)) return "Today";
  return local.startsWith(days.yesterday) ? "Yesterday" : day(local, days);
}

/** A time (ISO 8601, UTC) as `2026-12-18 14:05 UTC`. */
export const shortTime = (time: string): string => `${time.slice(0, 16).replace("T", " ")} UTC`;

/** The part of a video that is not the same. */
export const VIDEO_PART: { readonly [Part in ChangedVideoPart]: string } = {
  description: "Description",
  narrator: "Narrator",
  voices: "Voices",
  thumbnail: "Thumbnail",
  music: "Music",
  captions: "Captions",
  playlist: "Playlist",
  localId: "localId",
  chapterOrder: "Order of the chapters",
  settings: "Other settings",
};

const CHAPTER_PART: { readonly [Part in ChapterPart]: string } = {
  heading: "Heading",
  narration: "Narration",
  picture: "Picture",
  timing: "Timing or pronunciation",
  moveText: "Text of a move",
};

export const PLAYLIST_PART: { readonly [Part in PlaylistPart]: string } = {
  title: "Title",
  description: "Description",
  videoOrder: "Order of the videos",
};

/** The names of parts in one line: "Title, narrator". */
const partsLine = (names: readonly string[]): string =>
  names.map((name, at) => (at === 0 ? name : name.toLowerCase())).join(", ");

/** What is not the same in a chapter: "Narration, picture". */
export const chapterLine = ({ parts }: ChapterChange): string => partsLine(parts.map((part) => CHAPTER_PART[part]));

/** What is not the same in a playlist, without the parts whose old and new text show below: "Order of the videos". */
export const playlistLine = ({ parts }: PlaylistChange): string =>
  partsLine(
    parts.filter(({ before, after }) => before == null && after == null).map(({ part }) => PLAYLIST_PART[part]),
  );

/** How many of `chapters` are chapters for a person: the intro (0) is not one of them. */
export const chapterCount = (chapters: readonly { readonly number: number }[]): string =>
  plural(chapters.filter(({ number }) => number > 0).length, "chapter", "chapters");

/** The names of `chapters` together, the intro too: "3 chapters", "Intro", or "Intro and 3 chapters". */
export function chaptersWithIntro(chapters: readonly { readonly number: number }[]): string {
  const others = chapters.filter(({ number }) => number > 0);
  if (others.length === chapters.length) return chapterCount(chapters);
  return others.length === 0 ? "Intro" : `Intro and ${chapterCount(others)}`;
}

/** What a video row says: "1 chapter changed, 1 added · Title" for a changed video, or "7 chapters · 3:10". */
export function videoRowLine(video: VideoChange): string {
  if (video.state !== "changed") return `${chapterCount(video.chapters)} · ${clockOf(video.seconds)}`;
  const counts = (["changed", "added", "removed"] as const)
    .map((state) => ({ state, chapters: video.chapters.filter((chapter) => chapter.state === state) }))
    .filter(({ chapters }) => chapters.length > 0)
    .map(({ state, chapters }, at) => `${at === 0 ? chaptersWithIntro(chapters) : String(chapters.length)} ${state}`);
  const parts = partsLine(video.parts.map(({ part }) => VIDEO_PART[part]));
  return [counts.join(", "), parts].filter((text) => text !== "").join(" · ");
}

/** Who did something: the person on a page, or the agent of the person with a tool. */
export const actorOf = ({ person, platform }: { readonly person: string; readonly platform: Platform }): string =>
  platform === "mcp" ? `${person}'s agent` : person;
