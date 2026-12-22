// The data of each page of aula-cloud's web app, and the links of its videos. The Worker
// (aula-cloud-worker) builds these props and sends them with Inertia, and the web app
// (aula-cloud-client) renders them. No I/O, no React and no Worker API.

import type { TopBarData } from "aula-ui/data";

import { cloudApp } from "./app.ts";
import type { Squashed, Version } from "./version.ts";

/** What every page gets: the top bar. */
export type PageProps = {
  readonly bar: TopBarData;
};

/** What a page that says the name of its repository gets: the top bar, the id of the repository (git
 * and the links have it) and its name (what people read). */
type RepositoryPageProps = PageProps & {
  readonly repository: string;
  readonly repositoryName: string;
};

/** The result of the check of a commit: its build (npm ci, aula check, aula build). `none`: the
 * commit has no pipeline. `building`: its pipeline is not ended, and `step` says what it does. A build over
 * `buildsPerPersonPerHour` is refused, with its message. A build whose cause is the install (it
 * did not start, its run stopped, or it passed its deadline) is stopped: retry it. */
export type Check =
  | { readonly state: "none" }
  | { readonly state: "building"; readonly step?: string | null | undefined }
  | { readonly state: "passed" }
  | { readonly state: "failed"; readonly errors: string }
  | { readonly state: "refused"; readonly errors: string }
  | { readonly state: "stopped"; readonly errors: string };

/** A video of a build: its folder, the title, the description and the chapter count of its
 * bundle, its link, and the URL of its thumbnail. */
export type Video = {
  readonly video: string;
  readonly title: string;
  readonly description: string | null | undefined;
  readonly chapters: number;
  readonly link: string;
  readonly still: string;
};

/** A series of a repository, and its published videos. */
export type Series = {
  readonly title: string;
  readonly videos: readonly Video[];
};

/** A repository on the front page: its id, its name, its kind, and its published series with their
 * videos. */
export type RepositoryRow = {
  readonly repository: string;
  /** The name of the repository: what people read. */
  readonly name: string;
  readonly kind: Published["kind"];
  readonly series: readonly Series[];
};

/** What the site root of a build is (one video, one series or a library), and its series with their
 * videos, in the order of its site. */
export type Published = {
  readonly kind: "video" | "series" | "library";
  readonly series: readonly Series[];
};

/** A video link in a list or a detail page of a build or a version. */
export type VideoLink = {
  readonly video: string;
  readonly title: string;
  readonly link: string;
};

/** The kind of work of a pipeline. */
export type PipelineKind = "build";

/** The state of a pipeline, the same for every kind (ADR 39): `accepted`, `queued` and `running` are not
 * ended; `passed`, `failed`, `refused` and `stopped` are ended. */
export type PipelineState = "accepted" | "queued" | "running" | "passed" | "failed" | "refused" | "stopped";

/** The time of one step of a pipeline. */
export type PipelineStep = {
  readonly step: string;
  readonly ms: number;
};

/** A pipeline row of the lists. */
export type PipelineRow = {
  readonly id: string;
  readonly kind: PipelineKind;
  readonly project: string;
  /** The name of the project: what people read. */
  readonly projectName: string;
  readonly branch: string;
  readonly commit: string;
  readonly video: string | null | undefined;
  readonly n: number;
  readonly state: PipelineState;
  readonly step: string | null | undefined;
  readonly site: string | null | undefined;
  readonly error: string | null | undefined;
  readonly created_at: string;
  readonly queued_at: string | null | undefined;
  readonly ended_at: string | null | undefined;
  readonly time: string;
  /** The number of the version of main that this pipeline is, or null. */
  readonly version: number | null | undefined;
};

/** A deployment row of the lists: the build pipeline of a publish of main, and its draft. */
export type DeploymentRow = PipelineRow & {
  /** The draft of the version, from the message of its commit. */
  readonly draft: string;
};

/** One pipeline: its record and what its pipeline JSON in R2 gives. */
export type PipelineDetail = PipelineRow & {
  readonly picks?:
    | Record<string, { readonly narrator: string; readonly preNarrators: readonly string[] }>
    | null
    | undefined;
  readonly stages: readonly {
    readonly name: "site" | "narration";
    readonly state: "waiting" | "running" | "passed" | "failed" | "stopped";
    readonly started_at: string | null | undefined;
    readonly ended_at: string | null | undefined;
    /** The seconds from its start to its end, when it ended. */
    readonly seconds: number | null | undefined;
    readonly error: string | null | undefined;
    readonly copied_from: string | null | undefined;
  }[];
  readonly endedTime: string | null | undefined;
  readonly errors: string | null | undefined;
  readonly videos: readonly VideoLink[];
  readonly steps: readonly PipelineStep[] | null | undefined;
};

/** The state of a draft: open, or ended by a Publish or a Close. A push of new commits opens it
 * again. */
export type DraftState = "open" | "published" | "closed";

/** One span of a paragraph: the same words, or the words that one side has. */
export type ChangeSpan = {
  readonly text: string;
  readonly change?: "added" | "removed" | null | undefined;
};

/** One paragraph of narration in a change. */
export type ParagraphChange = {
  readonly state: "same" | "changed" | "new" | "removed";
  readonly seconds: number | null | undefined;
  readonly text: readonly ChangeSpan[];
  /** The link that plays the video of this version from `seconds`. */
  readonly link: string | null | undefined;
};

/** What a version changes in a chapter. */
export type ChapterChange = {
  readonly id: string;
  readonly heading: string;
  readonly state: "new" | "removed" | "changed" | "same";
  readonly seconds: number | null | undefined;
  readonly narration: boolean;
  readonly picture: boolean;
  readonly paragraphs: readonly ParagraphChange[];
  readonly fingerprint: { readonly before: string | null | undefined; readonly after: string | null | undefined };
  /** The link that plays the video of this version from the start of the chapter. */
  readonly link: string | null | undefined;
};

/** What a version changes in a video. `link` plays this version (the published one for a removed
 * video). `href` is the page of the diff of this video. */
export type VideoChange = {
  readonly id: string;
  readonly title: string;
  readonly state: "new" | "removed" | "changed" | "same";
  readonly whole: boolean;
  readonly seconds: number | null | undefined;
  readonly head: {
    readonly changed: boolean;
    readonly before: string | null | undefined;
    readonly after: string | null | undefined;
  };
  readonly link: string | null | undefined;
  readonly href: string | null | undefined;
  readonly chapters: readonly ChapterChange[];
};

/** What a version changes from its base: the base commit (null: no base, each video is new), the
 * aula versions when they differ, and each video. `many` is true when the section stays closed:
 * more than 10 changed chapters, or a new aula. */
export type Changes = {
  readonly base: string | null | undefined;
  readonly aula: { readonly from: string; readonly to: string } | null | undefined;
  readonly many: boolean;
  readonly videos: readonly VideoChange[];
};

/** A draft of a repository: its name, its id (the branch), its state, its check, and the time of
 * its newest commit. `updated` is that time as relative text ("12 min ago"). */
export type BranchRow = {
  /** The name of the draft: what people read, and the title that Publish gives the version. */
  readonly name: string;
  /** The branch of git: the id of the draft. */
  readonly branch: string;
  readonly state: DraftState;
  readonly check: Check;
  readonly time: string;
  readonly updated: string;
};

/** One commit of a branch's history, with the state of its build. */
export type CommitRow = {
  readonly hash: string;
  readonly message: string;
  readonly author: string;
  readonly time: string;
  readonly check: Check;
};

/** One commit and the links of its videos when its build passed: the pipelines of the commit, newest
 * first, and the newest pipeline that passed. */
export type CommitDetail = CommitRow & {
  readonly videos: readonly VideoLink[];
  readonly pipelines: readonly PipelineRow[];
};

/** A version in the History tab: its changes in one line ("1 of 3 videos changed: 1 chapter
 * changed, 1 new." as `changesLine` writes it), null while the changes are not known. */
export type VersionRow = Version & {
  readonly summary: string | null | undefined;
};

/** A video of a branch, and the link of the same video on main when main has it. */
export type BranchVideo = Video & {
  readonly main: string | null | undefined;
};

/** A place in the code browser of a repository: a folder, a file, or the commits of a ref. */
export type CodeLocation = {
  readonly repo: string;
  readonly ref: string;
  readonly tab: "files" | "commits";
  readonly path?: string | null | undefined;
  readonly file?: string | null | undefined;
  readonly commit?: string | null | undefined;
};

/** The props of the consent page of the OAuth server of the MCP clients: the name that the
 * client registered (not verified), the host that gets the tokens, whether that host is this
 * computer, and the handle that the form sends back. */
export type AuthorizeProps = {
  readonly client: string;
  readonly redirectHost: string;
  readonly local: boolean;
  readonly handle: string;
};

/** The props of the page of the published videos of each repository. */
export type VideosProps = PageProps & {
  /** The origin of the app, for the address of a new project. */
  readonly app: string;
  readonly repositories: readonly RepositoryRow[];
  /** Why the app refused the name or the id of a new project. */
  readonly errors: { readonly name?: string | null | undefined; readonly id?: string | null | undefined };
};

/** The props of the page of a repository. */
export type RepositoryProps = RepositoryPageProps & {
  /** The URL of the MCP server of the app, which a person gives to the agent. */
  readonly connector: string;
  /** Whether the project has a draft, open or not. */
  readonly hasDraft: boolean;
  readonly kind: Published["kind"];
  readonly series: readonly Series[];
};

/** The props of the Drafts tab of a repository: every draft, newest first. */
export type BranchesProps = PageProps & {
  readonly repository: string;
  readonly branches: readonly BranchRow[];
};

/** The warning of a build that was made with an older aula than the app. */
export const behindWarning = (made: string, app: string): string =>
  `Made with aula ${made}. This app is on ${app}, so this video misses newer player features. Update @beff/aula-cli to ${app}.`;

/** The line of `list` of a commit that was made with an older aula than the app. */
export const behindListLine = (made: string, app: string): string => `aula ${made} (the app is on ${app})`;

/** A video of one passed build, as the Videos tab of a draft or a version shows it: its title,
 * the link that plays it, the URL of its thumbnail, its length in seconds (null when a chapter has
 * no length), and its chapters. Each chapter has its heading, its start in seconds (null when a
 * chapter before it has no length) and the link that plays the video from that start. */
export type TabVideo = {
  readonly id: string;
  readonly title: string;
  readonly link: string;
  readonly still: string;
  readonly seconds: number | null | undefined;
  readonly chapters: readonly {
    readonly id: string;
    readonly heading: string;
    readonly start: number | null | undefined;
    readonly link: string;
  }[];
};

/** The videos of one passed build: its commit, its number, the time that it ended (ISO 8601), and
 * its videos. On a draft page it is the build of the head, or an older build when the build of the
 * head did not pass. */
export type TabVideos = {
  readonly commit: string;
  readonly n: number;
  readonly time: string;
  readonly videos: readonly TabVideo[];
};

/** The tab of a draft page and of a version page: Changes (the default) or Videos. */
export type PageView = "changes" | "videos";

/** The props of the page of a draft: its name and branch, its state, who pushed its head and when,
 * the builds of its head, its videos and the links of the same videos on main, what it changes
 * from its base, the commits that Publish squashes, and why Publish refused. The name of the draft
 * is the title that Publish gives the version. */
export type BranchProps = PageProps & {
  readonly repository: string;
  /** The name of the draft: what people read, and the title that Publish gives the version. */
  readonly name: string;
  /** The branch of git: the id of the draft. */
  readonly branch: string;
  readonly commit: string;
  /** The author of the head commit, and its time (ISO 8601). */
  readonly author: string;
  readonly time: string;
  readonly state: DraftState;
  /** The version that published the head, or null. */
  readonly version: number | null | undefined;
  readonly check: Check;
  /** The build pipelines of the head commit, newest first. */
  readonly builds: readonly PipelineRow[];
  /** Whether the newest pipeline of the head commit is ended: Retry is enabled then. */
  readonly retryable: boolean;
  /** The commits that Publish squashes, oldest first. */
  readonly commits: readonly Squashed[];
  readonly videos: readonly BranchVideo[];
  /** The videos of the newest passed build of the draft, or null when no build of the draft passed. */
  readonly current: TabVideos | null | undefined;
  readonly changes: Changes | null | undefined;
  /** The heading of Changes: "version 3", or "nothing". */
  readonly changesFrom: string;
  readonly refused: string | null | undefined;
  /** The warning when the build used an older aula than the app. Publish stays enabled. */
  readonly behind?: string | null | undefined;
  /** The tab that the page shows. */
  readonly view: PageView;
};

/** The props of the history of a branch of a repository. */
export type CommitsProps = RepositoryPageProps & {
  /** The name of the draft, or `main`. */
  readonly name: string;
  /** The branch of git: the id of the draft, or `main`. */
  readonly branch: string;
  readonly commits: readonly CommitRow[];
  /** How many commits of the history come before this page. */
  readonly offset: number;
  /** Whether older commits follow this page. */
  readonly hasMore: boolean;
};

/** The props of the page of one commit. */
export type CommitProps = PageProps & {
  readonly repository: string;
  /** The name of the draft of the newest pipeline of the commit, or `main`; null when it has no pipeline. */
  readonly name: string | null | undefined;
  /** The branch of the newest pipeline of the commit; null when it has no pipeline. */
  readonly branch: string | null | undefined;
  readonly commit: CommitDetail;
  readonly changes: Changes | null | undefined;
  /** The warning when the build used an older aula than the app. */
  readonly behind?: string | null | undefined;
  /** Whether the newest pipeline of the commit is ended: Retry is enabled then. */
  readonly retryable: boolean;
};

/** The props of the History tab: the versions of main, newest first. */
export type HistoryProps = RepositoryPageProps & {
  readonly versions: readonly VersionRow[];
};

/** The props of the page of one version: the name of its draft, its videos (null until its build
 * passes), and what it changed from the version before it. */
export type VersionProps = PageProps & {
  readonly repository: string;
  readonly version: Version;
  /** The name of the draft that the version published. */
  readonly draftName: string;
  readonly check: Check;
  readonly current: TabVideos | null | undefined;
  readonly changes: Changes | null | undefined;
  /** The tab that the page shows. */
  readonly view: PageView;
};

/** The props of the page of the diff of one video of a draft or of a version. */
export type VideoDiffProps = PageProps & {
  readonly repository: string;
  readonly video: VideoChange;
  readonly changes: Changes;
  readonly check: Check;
  /** The draft or the version that this page belongs to. */
  readonly from: {
    readonly label: string;
    readonly name: string;
    readonly href: string;
  };
  /** The heading of the Changes section: "version 3", or "nothing". */
  readonly base: string;
};

/** The props of the page of the code browser of a repository. */
export type CodeProps = PageProps & {
  readonly repository: string;
  readonly location: CodeLocation;
};

/** The props of the page of all the builds. */
export type BuildsProps = PageProps & {
  readonly repository: string | null | undefined;
  readonly builds: readonly PipelineRow[];
};

/** The props of the page of the builds of one repository. */
export type RepositoryBuildsProps = RepositoryPageProps & {
  readonly builds: readonly PipelineRow[];
};

/** The props of the page of all the deployments. */
export type DeploymentsProps = PageProps & {
  readonly repository: string | null | undefined;
  readonly deployments: readonly DeploymentRow[];
};

/** The props of the page of the deployments of one repository. */
export type RepositoryDeploymentsProps = RepositoryPageProps & {
  readonly deployments: readonly DeploymentRow[];
};

/** The props of the page of one pipeline. */
export type PipelineProps = PageProps & {
  readonly pipeline: PipelineDetail;
  /** The name of the draft of the pipeline, or `main`. */
  readonly name: string;
  /** Whether the newest pipeline of the input is ended: Retry is enabled then. */
  readonly retryable: boolean;
};

/** The props of an error answer of the app: the HTTP status and the message. */
export type ErrorProps = PageProps & {
  readonly status: number;
  readonly message: string;
};

/** The props of the page of a video link: the app's top bar and the video in a frame of the media
 * origin. */
export type VideoProps = PageProps & {
  readonly repository: string;
  readonly video: string;
  readonly title: string;
  /** The URL of the frame, with a single-use grant when the install or the visitor needs one. */
  readonly frame: string;
};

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

/** Splits the path after tree or blob into a ref and a path of the repository. A branch name can
 * hold `/`: the longest branch of the repository that prefixes the path wins, else the first
 * segment is the ref (a commit hash, for example). */
export const splitCodePath = (decoded: string, branchNames: readonly string[]): { ref: string; path: string } => {
  const names = [...new Set([...branchNames, "main"])]
    .filter((name) => decoded === name || decoded.startsWith(`${name}/`))
    .toSorted((a, b) => b.length - a.length);
  const ref = names[0];
  if (ref != null) return { ref, path: decoded === ref ? "" : decoded.slice(ref.length + 1) };
  const slash = decoded.indexOf("/");
  return slash === -1
    ? { ref: decoded === "" ? "main" : decoded, path: "" }
    : { ref: decoded.slice(0, slash), path: decoded.slice(slash + 1) };
};

/** The URL of the thumbnail `name` of a repository: the Worker serves the PNG that a build stored.
 * `name` is `<video>-<hash>.png`, with a hash of the bytes, so the content of the URL never changes. */
export const stillUrl = (repository: string, name: string): string =>
  `/stills/${encodeURIComponent(repository)}/${encodeURIComponent(name)}`;

/** The link of each video of a build: of the commit (`@<commit>`), or of main (published). */
export const videoLinks = (
  app: URL,
  repository: string,
  videos: readonly string[],
  commit: string | null | undefined,
): string[] => videos.map((video) => `${app.origin}/r/${repository}/${commit == null ? "" : `@${commit}/`}${video}/`);

/** A video link that starts at `seconds`. */
export const videoAt = (link: string, seconds: number | null | undefined): string =>
  seconds == null ? link : `${link}?t=${String(Math.max(0, Math.floor(seconds)))}`;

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

/** True when the Changes section stays a short list of closed rows. */
export const manyChanges = (changes: Pick<Changes, "aula" | "videos">): boolean => {
  if (changes.aula != null) return true;
  const changed = changes.videos.flatMap((video) => video.chapters).filter((chapter) => chapter.state !== "same");
  return changed.length > 10;
};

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
