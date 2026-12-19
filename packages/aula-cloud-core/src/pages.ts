// The data of each page of aula-cloud's web app, and the links of its pages and videos. The Worker
// (aula-cloud-worker) builds these props and sends them with Inertia, and the web app
// (aula-cloud-client) renders them. No I/O, no React and no Worker API.

import type { TopBarData } from "aula-ui/data";

/** What the visitor of a page may do: a writer sees the branches and the actions, and a reader
 * sees only the published videos. */
export type Level = "writer" | "reader";

/** What every page gets: its level, the top bar and the current breadcrumb. */
export type PageProps = {
  readonly level: Level;
  readonly bar: TopBarData;
  readonly current: string;
};

/** The result of the check of a commit: its build (npm ci, aula check, aula site). */
export type Check =
  | { readonly state: "building"; readonly step?: string | null | undefined }
  | { readonly state: "passed" }
  | { readonly state: "failed"; readonly errors: string };

/** A video of a build: its folder, the title, the description and the chapter count of its
 * bundle, and its link. */
export type Video = {
  readonly video: string;
  readonly title: string;
  readonly description: string | null | undefined;
  readonly chapters: number;
  readonly link: string;
};

/** A series of a repository, and its published videos. */
export type Series = {
  readonly title: string;
  readonly videos: readonly Video[];
};

/** A repository on the front page: its series count (of a library), and its published videos. */
export type RepositoryRow = {
  readonly repository: string;
  readonly series: number | null | undefined;
  readonly videos: readonly Video[];
};

/** What the site root of a build is (one video, one series or a library), and its series with their
 * videos, in the order of its site. */
export type Published = {
  readonly kind: "video" | "series" | "library";
  readonly series: readonly Series[];
};

/** A video link in a list or a detail page of a build or a deployment. */
export type VideoLink = {
  readonly video: string;
  readonly title: string;
  readonly link: string;
};

/** The state of a build. */
export type BuildState = "building" | "passed" | "failed";

/** A build row of the lists. */
export type BuildRow = {
  readonly id: string;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly site: string | null | undefined;
  readonly state: BuildState;
  readonly step: string | null | undefined;
  readonly started_at: string;
  readonly ended_at: string | null | undefined;
  readonly time: string;
  readonly deployment: number | null | undefined;
};

/** One build: its record and what its build JSON in R2 gives. */
export type BuildDetail = Omit<BuildRow, "deployment"> & {
  readonly endedTime: string | null | undefined;
  readonly errors: string | null | undefined;
  readonly videos: readonly VideoLink[];
  readonly deployment:
    | {
        readonly id: number;
        readonly user: string;
        readonly via: "mcp" | "web";
        readonly at: string;
      }
    | null
    | undefined;
};

/** Where a publish came from. */
export type DeploymentVia = "mcp" | "web";

/** A deployment row of the lists and its page. */
export type DeploymentRow = {
  readonly id: number;
  readonly repository: string;
  readonly commit: string;
  readonly build: string;
  readonly user: string;
  readonly via: DeploymentVia;
  readonly at: string;
  readonly time: string;
  readonly videos: readonly VideoLink[];
};

/** A person's verdict on a commit of a branch. */
export type VerdictState = "approved" | "changes";

/** A verdict of a person on the head commit of a branch. */
export type Verdict = {
  readonly commit: string;
  readonly author: string;
  readonly verdict: VerdictState;
  readonly created: string;
};

/** The review state of the head commit of a branch: its verdict, or the last verdict of an earlier
 * commit with the number of newer commits, or none. */
export type BranchReview =
  | { readonly state: "head"; readonly verdict: Verdict }
  | { readonly state: "newer"; readonly verdict: Verdict; readonly newer: number }
  | { readonly state: "none" };

/** Why Publish of a branch refused: the head commit needs an approval, or another message. */
export type PublishRefusal = { readonly approval: string } | { readonly message: string };

/** A branch of a repository, with its last commit and its check. */
export type BranchRow = {
  readonly name: string;
  readonly commit: string;
  readonly message: string;
  readonly author: string;
  readonly time: string;
  readonly check: Check;
};

/** One commit of a branch's history, with the state of its build. */
export type CommitRow = {
  readonly hash: string;
  readonly message: string;
  readonly author: string;
  readonly time: string;
  readonly check: Check;
};

/** One commit and the links of its videos when its build passed. */
export type CommitDetail = CommitRow & {
  readonly videos: readonly VideoLink[];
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

/** The props of the page of the branches of a repository. */
export type BranchesProps = PageProps & {
  readonly repository: string;
  readonly branches: readonly BranchRow[];
};

/** The warning of a build that was made with an older aula than the app. */
export const behindWarning = (made: string, app: string): string =>
  `Made with aula ${made}. This app is on ${app}, so this video misses newer player features. Update @beff/aula-cli to ${app}.`;

/** The line of `list` of a commit that was made with an older aula than the app. */
export const behindListLine = (made: string, app: string): string => `aula ${made} (the app is on ${app})`;

/** The props of the page of a branch. */
export type BranchProps = PageProps & {
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly main: string | null | undefined;
  readonly check: Check;
  readonly review: BranchReview;
  readonly videos: readonly BranchVideo[];
  readonly refused: PublishRefusal | null | undefined;
  /** The warning when the build used an older aula than the app. Publish stays enabled. */
  readonly behind?: string | null | undefined;
};

/** The props of the history of a branch of a repository. */
export type CommitsProps = PageProps & {
  readonly repository: string;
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
  readonly commit: CommitDetail;
  /** The warning when the build used an older aula than the app. */
  readonly behind?: string | null | undefined;
};

/** The props of the page of the code browser of a repository. */
export type CodeProps = PageProps & {
  readonly repository: string;
  readonly location: CodeLocation;
};

/** The props of the page of all the builds. */
export type BuildsProps = PageProps & {
  readonly repository: string | null | undefined;
  readonly builds: readonly BuildRow[];
};

/** The props of the page of the builds of one repository. */
export type RepositoryBuildsProps = PageProps & {
  readonly repository: string;
  readonly builds: readonly BuildRow[];
};

/** The props of the page of one build. */
export type BuildProps = PageProps & {
  readonly build: BuildDetail;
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

/** The props of the page of one deployment. */
export type DeploymentProps = PageProps & {
  readonly deployment: DeploymentRow;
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
  Build: BuildProps;
  Deployments: DeploymentsProps;
  RepositoryDeployments: RepositoryDeploymentsProps;
  Deployment: DeploymentProps;
};

/** The page of a repository. */
export const repositoryUrl = (repository: string): string => `/repositories/${repository}`;

/** A path in a URL: each segment, encoded. */
const encodedPath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The page of a branch of a repository. */
export const branchUrl = (repository: string, branch: string): string =>
  `/repositories/${repository}/branches/${encodedPath(branch)}`;

/** The route of a verdict on a branch of a repository. */
export const verdictUrl = (repository: string): string => `/repositories/${repository}/verdict`;

/** The number of commits on one page of the history of a branch. */
export const COMMITS_PER_PAGE = 30;

/** The history of a branch of a repository, at a page that starts after `offset` commits. */
export const commitsUrl = (repository: string, branch: string, offset?: number | null | undefined): string => {
  const path = `/repositories/${repository}/commits/${encodedPath(branch)}`;
  return offset != null && offset > 0 ? `${path}?offset=${String(offset)}` : path;
};

/** The page of one commit of a repository. */
export const commitUrl = (repository: string, commit: string): string => `/repositories/${repository}/commit/${commit}`;

/** The page of a build: its id, `<repository>@<commit>`. */
export const buildUrl = (id: string): string => `/builds/${id}`;

/** The page of a deployment. */
export const deploymentUrl = (id: number): string => `/deployments/${String(id)}`;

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

/** The link of each video of a build: of the commit (`@<commit>`), or of main (published). */
export const videoLinks = (
  app: URL,
  repository: string,
  videos: readonly string[],
  commit: string | null | undefined,
): string[] => videos.map((video) => `${app.origin}/r/${repository}/${commit == null ? "" : `@${commit}/`}${video}/`);

/** A count with its singular or plural noun. */
export const plural = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`;

/** What a banner says under the name: "2 series · 4 videos", "1 video". */
export const countLine = (series: number | null | undefined, videos: number): string =>
  [...(series == null ? [] : [plural(series, "series", "series")]), plural(videos, "video", "videos")].join(" · ");

/** A time of git (ISO 8601, UTC) as `2026-12-18 14:05 UTC`. */
export const shortTime = (time: string): string => `${time.slice(0, 16).replace("T", " ")} UTC`;
