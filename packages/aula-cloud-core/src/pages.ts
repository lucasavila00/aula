// The data of each page of aula-cloud's web app, and the links of its pages and videos. The Worker
// (aula-cloud-worker) builds these props and sends them with Inertia, and the web app
// (aula-cloud-client) renders them. No I/O, no React and no Worker API.

/** What the visitor of a page may do: a writer sees the branches and the actions, and a reader
 * sees only the published videos. */
export type Level = "writer" | "reader";

/** The result of the check of a commit: its build (npm ci, aula check, aula site). */
export type Check =
  | { readonly state: "building" }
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

/** A branch of a repository, with its last commit and its check. */
export type BranchRow = {
  readonly name: string;
  readonly commit: string;
  readonly message: string;
  readonly author: string;
  readonly time: string;
  readonly check: Check;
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
export type VideosProps = {
  readonly level: Level;
  readonly user?: string | null | undefined;
  readonly repositories: readonly RepositoryRow[];
  readonly errors: { readonly name?: string | null | undefined };
};

/** The props of the page of a repository. */
export type RepositoryProps = {
  readonly level: Level;
  readonly user?: string | null | undefined;
  readonly repository: string;
  readonly kind: Published["kind"];
  readonly series: readonly Series[];
};

/** The props of the page of the branches of a repository. */
export type BranchesProps = {
  readonly level: Level;
  readonly user?: string | null | undefined;
  readonly repository: string;
  readonly branches: readonly BranchRow[];
};

/** The props of the page of a branch. */
export type BranchProps = {
  readonly level: Level;
  readonly user?: string | null | undefined;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly main: string | null | undefined;
  readonly check: Check;
  readonly videos: readonly BranchVideo[];
  readonly refused: string | null | undefined;
};

/** The props of the page of the code browser of a repository. */
export type CodeProps = {
  readonly level: Level;
  readonly user?: string | null | undefined;
  readonly repository: string;
  readonly location: CodeLocation;
};

/** The page of a repository. */
export const repositoryUrl = (repository: string): string => `/repositories/${repository}`;

/** A path in a URL: each segment, encoded. */
const encodedPath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The page of a branch of a repository. */
export const branchUrl = (repository: string, branch: string): string =>
  `/repositories/${repository}/branches/${encodedPath(branch)}`;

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
