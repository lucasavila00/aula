// The data of each page of aula-cloud's web app, and the links of its pages and videos. The Worker
// (aula-cloud-worker) builds these props and sends them with Inertia, and the web app
// (aula-cloud-client) renders them. No I/O, no React and no Worker API.

import type { TopBarData } from "aula-ui/data";

import type { Squashed, Version } from "./version.ts";

/** What every page gets: the top bar. */
export type PageProps = {
  readonly bar: TopBarData;
};

/** The result of the check of a commit: its build (npm ci, aula check, aula site). `none`: the
 * commit has no job. `building`: its job is not ended, and `step` says what it does. A build over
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

/** A repository on the front page: its kind, and its published series with their videos. */
export type RepositoryRow = {
  readonly repository: string;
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

/** The kind of work of a job. */
export type JobKind = "build";

/** The state of a job, the same for every kind (ADR 39): `accepted`, `queued` and `running` are not
 * ended; `passed`, `failed`, `refused` and `stopped` are ended. */
export type JobState = "accepted" | "queued" | "running" | "passed" | "failed" | "refused" | "stopped";

/** The time of one step of a job. */
export type JobStep = {
  readonly step: string;
  readonly ms: number;
};

/** A job row of the lists. */
export type JobRow = {
  readonly id: string;
  readonly kind: JobKind;
  readonly project: string;
  readonly branch: string;
  readonly commit: string;
  readonly video: string | null | undefined;
  readonly n: number;
  readonly state: JobState;
  readonly step: string | null | undefined;
  readonly site: string | null | undefined;
  readonly error: string | null | undefined;
  readonly created_at: string;
  readonly queued_at: string | null | undefined;
  readonly ended_at: string | null | undefined;
  readonly time: string;
  /** The number of the version of main that this job is, or null. */
  readonly version: number | null | undefined;
};

/** A deployment row of the lists: the build job of a publish of main, and its draft. */
export type DeploymentRow = JobRow & {
  /** The draft of the version, from the message of its commit. */
  readonly draft: string;
};

/** One job: its record and what its job JSON in R2 gives. */
export type JobDetail = JobRow & {
  readonly endedTime: string | null | undefined;
  readonly errors: string | null | undefined;
  readonly videos: readonly VideoLink[];
  readonly steps: readonly JobStep[] | null | undefined;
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

/** One commit and the links of its videos when its build passed: the jobs of the commit, newest
 * first, and the newest job that passed. */
export type CommitDetail = CommitRow & {
  readonly videos: readonly VideoLink[];
  readonly jobs: readonly JobRow[];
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
  readonly repositories: readonly RepositoryRow[];
  readonly errors: { readonly name?: string | null | undefined };
};

/** The props of the page of a repository. */
export type RepositoryProps = PageProps & {
  readonly repository: string;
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
  readonly main: string | null | undefined;
  readonly state: DraftState;
  /** The version that published the head, or null. */
  readonly version: number | null | undefined;
  readonly check: Check;
  /** The build jobs of the head commit, newest first. */
  readonly builds: readonly JobRow[];
  /** Whether the newest job of the head commit is ended: Retry is enabled then. */
  readonly retryable: boolean;
  /** The commits that Publish squashes, oldest first. */
  readonly commits: readonly Squashed[];
  readonly videos: readonly BranchVideo[];
  readonly changes: Changes | null | undefined;
  /** The heading of Changes: "version 3", or "nothing". */
  readonly changesFrom: string;
  readonly refused: string | null | undefined;
  /** The warning when the build used an older aula than the app. Publish stays enabled. */
  readonly behind?: string | null | undefined;
  /** The site of the head commit: `/r/<repository>/@<commit>/`. */
  readonly site: string;
};

/** The props of the history of a branch of a repository. */
export type CommitsProps = PageProps & {
  readonly repository: string;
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
  /** The name of the draft of the newest job of the commit, or `main`; null when it has no job. */
  readonly name: string | null | undefined;
  /** The branch of the newest job of the commit; null when it has no job. */
  readonly branch: string | null | undefined;
  readonly commit: CommitDetail;
  readonly changes: Changes | null | undefined;
  /** The warning when the build used an older aula than the app. */
  readonly behind?: string | null | undefined;
  /** Whether the newest job of the commit is ended: Retry is enabled then. */
  readonly retryable: boolean;
};

/** The props of the History tab: the versions of main, newest first. */
export type HistoryProps = PageProps & {
  readonly repository: string;
  readonly versions: readonly VersionRow[];
};

/** The props of the page of one version: what it changed from the version before it. */
export type VersionProps = PageProps & {
  readonly repository: string;
  readonly version: Version;
  readonly check: Check;
  readonly videos: readonly VideoLink[];
  readonly changes: Changes | null | undefined;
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
  readonly builds: readonly JobRow[];
};

/** The props of the page of the builds of one repository. */
export type RepositoryBuildsProps = PageProps & {
  readonly repository: string;
  readonly builds: readonly JobRow[];
};

/** The props of the page of all the deployments. */
export type DeploymentsProps = PageProps & {
  readonly repository: string | null | undefined;
  readonly deployments: readonly DeploymentRow[];
};

/** The props of the page of the deployments of one repository. */
export type RepositoryDeploymentsProps = PageProps & {
  readonly repository: string;
  readonly deployments: readonly DeploymentRow[];
};

/** The props of the page of one job. */
export type JobProps = PageProps & {
  readonly job: JobDetail;
  /** Whether the newest job of the input is ended: Retry is enabled then. */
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

/** The name of each Inertia page, and the type of its props. The Worker sends a page by this
 * name, and the web app renders it. A name that is not here, or props of another page, is a
 * type error. */
export type Pages = {
  Authorize: AuthorizeProps;
  Videos: VideosProps;
  Repository: RepositoryProps;
  Code: CodeProps;
  Branches: BranchesProps;
  Branch: BranchProps;
  Commits: CommitsProps;
  Commit: CommitProps;
  Builds: BuildsProps;
  RepositoryBuilds: RepositoryBuildsProps;
  Deployments: DeploymentsProps;
  RepositoryDeployments: RepositoryDeploymentsProps;
  Job: JobProps;
  History: HistoryProps;
  Version: VersionProps;
  Video: VideoProps;
  VideoDiff: VideoDiffProps;
  Error: ErrorProps;
};

/** The page of a repository. The web app says project. */
export const repositoryUrl = (repository: string): string => `/projects/${repository}`;

/** A path in a URL: each segment, encoded. */
const encodedPath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The page of a branch of a repository. The web app says draft. */
export const branchUrl = (repository: string, branch: string): string =>
  `/projects/${repository}/drafts/${encodedPath(branch)}`;

/** The Drafts tab of a repository. */
export const draftsUrl = (repository: string): string => `/projects/${repository}/drafts`;

/** The History tab of a repository: its versions. */
export const historyUrl = (repository: string): string => `/projects/${repository}/history`;

/** The page of a version of a repository. */
export const versionUrl = (repository: string, version: number): string =>
  `/projects/${repository}/history/${String(version)}`;

/** The page of the diff of one video of a draft. */
export const draftVideoChangesUrl = (repository: string, branch: string, video: string): string =>
  `${branchUrl(repository, branch)}/changes/${encodeURIComponent(video)}`;

/** The page of the diff of one video of a version. */
export const versionVideoChangesUrl = (repository: string, version: number, video: string): string =>
  `/projects/${repository}/versions/${String(version)}/changes/${encodeURIComponent(video)}`;

/** The number of commits on one page of the history of a branch. */
export const COMMITS_PER_PAGE = 30;

/** The history of a branch of a repository, at a page that starts after `offset` commits. */
export const commitsUrl = (repository: string, branch: string, offset?: number | null | undefined): string => {
  const path = `/projects/${repository}/commits/${encodedPath(branch)}`;
  return offset != null && offset > 0 ? `${path}?offset=${String(offset)}` : path;
};

/** The page of one commit of a repository. */
export const commitUrl = (repository: string, commit: string): string => `/projects/${repository}/commit/${commit}`;

/** The Deployments tab of a project, or the page of all the deployments when repository is absent. */
export const deploymentsUrl = (repository?: string | null | undefined): string =>
  repository == null ? "/deployments" : `${repositoryUrl(repository)}/deployments`;

/** The page of one job: its project, commit, kind and number. */
export const jobUrl = (project: string, commit: string, kind: JobKind, n: number): string =>
  `/repositories/${project}/jobs/${commit}/${kind}/${String(n)}`;

/** The action of Retry: POST starts a new job of the same kind and input. */
export const retryJobUrl = (project: string, commit: string, kind: JobKind, n: number): string =>
  `${jobUrl(project, commit, kind, n)}/retry`;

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
  if (location.view === "create") return repositoryUrl(repository);
  const ref = location.ref == null || location.ref === "" ? "main" : location.ref;
  const tree = `${repositoryUrl(repository)}/tree/${encodedPath(ref)}`;
  const tab = location.tab ?? "files";
  if (tab === "commits") {
    const query = new URLSearchParams({ tab: "commits" });
    if (location.commit != null && location.commit !== "") query.set("commit", location.commit);
    return `${tree}?${query.toString()}`;
  }
  if (tab !== "files") return tree;
  if (location.file != null && location.file !== "") {
    return `${repositoryUrl(repository)}/blob/${encodedPath(ref)}/${encodedPath(location.file)}`;
  }
  const path = location.path ?? "";
  return path === "" ? tree : `${tree}/${encodedPath(path)}`;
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

/** The thumbnail of a video of a job: the Worker serves the PNG that the build stored. */
export const stillUrl = (jobId: string, video: string): string =>
  `/stills/${encodeURIComponent(jobId)}/${encodeURIComponent(video)}`;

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

/** The site of a commit: `/r/<repository>/@<commit>/`. A site with more than one video shows its
 * list of videos at this path. */
export const siteUrl = (app: URL, repository: string, commit: string): string =>
  `${app.origin}/r/${repository}/@${commit}/`;

/** A count with its singular or plural noun. */
export const plural = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`;

/** What a banner says under the name: "2 series · 4 videos", "1 video". */
export const countLine = (series: number | null | undefined, videos: number): string =>
  [...(series == null ? [] : [plural(series, "series", "series")]), plural(videos, "video", "videos")].join(" · ");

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
