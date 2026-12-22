// The texts and the links that the pages of aula-cloud's web app write from their data. No I/O and
// no React.

import { cloudApp } from "./app.ts";
import type { ChapterChange, Changes, VideoChange } from "./generated/contract.ts";

/** The number of commits on one page of the history of a branch. */
export const COMMITS_PER_PAGE = 30;

/** What the code URL reads of a place in the code browser. */
type LinkLocation = {
  readonly view?: string | null | undefined;
  readonly ref?: string | null | undefined;
  readonly tab?: string | null | undefined;
  readonly commit?: string | null | undefined;
  readonly file?: string | null | undefined;
  readonly path?: string | null | undefined;
};

/** The URL of the code browser at a place: the tree and blob paths of GitHub, with the ref before
 * the path. The commits tab of the block is the tree of the ref with `?tab=commits`. */
export const codeUrl = (repository: string, location: LinkLocation): string => {
  if (location.view === "create") return cloudApp.href({ to: "/projects/{repository}", params: { repository } });
  const ref = location.ref == null || location.ref === "" ? "main" : location.ref;
  const tree = { to: "/projects/{repository}/tree/{...path}", params: { repository, path: ref } } as const;
  const tab = location.tab ?? "files";
  if (tab === "commits") {
    const commit = location.commit == null || location.commit === "" ? null : location.commit;
    return cloudApp.href({
      to: "/projects/{repository}/tree/{...path}",
      params: { repository, path: ref },
      search: { tab: "commits", commit },
    });
  }
  if (tab !== "files") return cloudApp.href(tree);
  if (location.file != null && location.file !== "") {
    return cloudApp.href({
      to: "/projects/{repository}/blob/{...path}",
      params: { repository, path: `${ref}/${location.file}` },
    });
  }
  const path = location.path ?? "";
  return cloudApp.href(path === "" ? tree : { ...tree, params: { repository, path: `${ref}/${path}` } });
};

/** A count with its singular or plural noun. */
export const plural = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`;

/** What a project says under its name: "2 playlists · 4 videos", or "1 video" for a project of one
 * video, which has no playlist. */
export const countLine = (playlists: number | null | undefined, videos: number): string =>
  [...(playlists == null ? [] : [plural(playlists, "playlist", "playlists")]), plural(videos, "video", "videos")].join(
    " · ",
  );

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A time (ISO 8601, UTC) as `18 Dec, 14:05`. */
export const dayTime = (time: string): string =>
  `${String(Number(time.slice(8, 10)))} ${MONTHS[Number(time.slice(5, 7)) - 1] ?? ""}, ${time.slice(11, 16)}`;

/** A time of git (ISO 8601, UTC) as `2026-12-18 14:05 UTC`. */
export const shortTime = (time: string): string => `${time.slice(0, 16).replace("T", " ")} UTC`;

/** What a version changes, in one line: "3 videos: 1 new, 1 changed, 1 unchanged.", or the
 * summary of many changes. */
export function changesLine(changes: Changes): string {
  if (changes.videos.length === 0) return "This version changes no video.";
  if (changes.many) {
    const chapters = changes.videos.flatMap((video) => video.chapters);
    const picture = chapters.filter((chapter) => chapter.picture).length;
    const narration = chapters.filter((chapter) => chapter.narration).length;
    const videos = plural(changes.videos.length, "video", "videos");
    const chapterCount = plural(chapters.length, "chapter", "chapters");
    const head = changes.videos.every(({ state }) => state !== "same")
      ? `Every video changed: ${videos}, ${chapterCount}.`
      : `${videos}: ${chapterCount} changed.`;
    return `${head} The picture changed in ${plural(picture, "chapter", "chapters")}, the narration in ${String(narration)}.`;
  }
  const count = (state: VideoChange["state"]): number => changes.videos.filter((video) => video.state === state).length;
  const parts = [
    count("new") > 0 ? `${String(count("new"))} new` : null,
    count("changed") > 0 ? `${String(count("changed"))} changed` : null,
    count("removed") > 0 ? `${String(count("removed"))} removed` : null,
    count("same") > 0 ? `${String(count("same"))} unchanged` : null,
  ].filter((part) => part != null);
  if (parts.length === 1 && count("same") === changes.videos.length) return "This version changes no video.";
  return `${plural(changes.videos.length, "video", "videos")}: ${parts.join(", ")}.`;
}

/** The chapters of one video, in one line: "5 chapters: 3 changed, 1 new, 1 unchanged." */
export function videoChangesLine(video: VideoChange): string {
  const count = (state: ChapterChange["state"]): number =>
    video.chapters.filter((chapter) => chapter.state === state).length;
  const parts = [
    count("changed") > 0 ? `${String(count("changed"))} changed` : null,
    count("new") > 0 ? `${String(count("new"))} new` : null,
    count("removed") > 0 ? `${String(count("removed"))} removed` : null,
    count("same") > 0 ? `${String(count("same"))} unchanged` : null,
  ].filter((part) => part != null);
  return `${plural(video.chapters.length, "chapter", "chapters")}: ${parts.join(", ")}.`;
}

/** The line of a video row: "3 chapters changed, 1 new", or "1 chapter · 0:21". */
export function videoRowLine(video: VideoChange, many: boolean): string {
  if (many || video.state === "new" || video.state === "removed") {
    const chapters = plural(video.chapters.length, "chapter", "chapters");
    const time = clockOf(video.seconds);
    const narration = video.chapters.filter((chapter) => chapter.narration).length;
    if (many && narration > 0) return `${chapters} · narration changed in ${String(narration)}`;
    return time === "" ? chapters : `${chapters} · ${time}`;
  }
  const count = (state: ChapterChange["state"]): number =>
    video.chapters.filter((chapter) => chapter.state === state).length;
  const parts = [
    count("changed") > 0 ? `${plural(count("changed"), "chapter", "chapters")} changed` : null,
    count("new") > 0 ? `${String(count("new"))} new` : null,
    count("removed") > 0 ? `${String(count("removed"))} removed` : null,
  ].filter((part) => part != null);
  return parts.join(", ");
}

/** A second as m:ss. */
export const clockOf = (seconds: number | null | undefined): string => {
  if (seconds == null) return "";
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
};
