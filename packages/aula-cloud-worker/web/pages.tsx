// The pages of the web app: each shows the props that its route of the Worker gives
// (src/web.ts). The front page shows the published videos of each repository under its banner;
// the page of a repository has tabs for its published videos, its code and its branches. A video
// opens at its published link, in the player of its aula version. The git views of a branch and
// of the code page are Cloudflare's Kumo block (kumo/artifacts/, copied in by
// `npx @cloudflare/kumo add Artifacts`) and the hooks of @cloudflare/artifacts, which read the
// handler of the Worker at /api/artifacts/. The pictures are placeholders: what fills them comes
// later.
import {
  Badge,
  Banner,
  Button,
  DropdownMenu,
  Empty,
  Input,
  LayerCard,
  Loader,
  Popover,
  Table,
  Text,
} from "@cloudflare/kumo";
import { ArtifactsProvider, useArtifactsLoaders, useCompareBranches } from "@cloudflare/artifacts/react";
import { Link, type ResolvedComponent, router, usePage } from "@inertiajs/react";
import type { FormEvent, ReactNode } from "react";
import { TopBar, type TopBarData } from "aula-ui";

import {
  ArtifactsLayout,
  ArtifactsDiffBrowser,
  type ArtifactsLocation,
  type ArtifactsProps,
  type ArtifactsRepoLocation,
} from "./kumo/artifacts/artifacts.tsx";
import { ArtifactsProvider as ArtifactsBlockProvider } from "./kumo/artifacts/artifacts-context.tsx";
import { ArtifactsRepoBrowser } from "./kumo/artifacts/artifacts-repo-browser.tsx";

/** The namespace of the binding ARTIFACTS, as the handler of the Worker names it. */
const NAMESPACE = "default";

/** What the visitor of a page may do: a writer sees the branches and the actions, and a reader
 * sees only the published videos. */
type Level = "writer" | "reader";

type Check =
  | { readonly state: "building" }
  | { readonly state: "passed" }
  | { readonly state: "failed"; readonly errors: string };

/** A video of a build: its folder, the title, the description and the chapter count of its
 * bundle, and its link. */
interface Video {
  readonly video: string;
  readonly title: string;
  readonly description: string | null | undefined;
  readonly chapters: number;
  readonly link: string;
}

/** A repository on the front page: its series count (of a library), and its published videos. */
interface RepositoryRow {
  readonly repository: string;
  readonly series: number | null | undefined;
  readonly videos: readonly Video[];
}

/** A series of a repository, and its published videos. */
interface Series {
  readonly title: string;
  readonly videos: readonly Video[];
}

/** A video link in a list or a detail page of a build or a deployment. */
interface VideoLink {
  readonly video: string;
  readonly title: string;
  readonly link: string;
}

/** A build row of the lists. */
interface BuildRow {
  readonly id: string;
  readonly repository: string;
  readonly branch: string;
  readonly commit: string;
  readonly site: string | null | undefined;
  readonly state: "building" | "passed" | "failed";
  readonly step: string | null | undefined;
  readonly started_at: string;
  readonly ended_at: string | null | undefined;
  readonly time: string;
  readonly deployment: number | null | undefined;
}

/** One build: its record and what its build JSON in R2 gives. */
interface BuildDetail extends Omit<BuildRow, "deployment"> {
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
}

/** A deployment row of the lists and its page. */
interface DeploymentRow {
  readonly id: number;
  readonly repository: string;
  readonly commit: string;
  readonly build: string;
  readonly user: string;
  readonly via: "mcp" | "web";
  readonly at: string;
  readonly time: string;
  readonly videos: readonly VideoLink[];
}

/** The props that every page gets from the Worker: its bar, its current breadcrumb and the level
 * of its visitor. */
interface PageProps {
  readonly bar: TopBarData;
  readonly current: string;
  readonly level: Level;
}

const repositoryUrl = (repository: string): string => `/repositories/${repository}`;
const encodedPath = (path: string): string => path.split("/").map(encodeURIComponent).join("/");
const branchUrl = (repository: string, branch: string): string =>
  `/repositories/${repository}/branches/${encodedPath(branch)}`;
const buildUrl = (id: string): string => `/builds/${id}`;
const deploymentUrl = (id: number): string => `/deployments/${String(id)}`;

/** The URL of the code browser at a place: the tree and blob paths of GitHub, with the ref before
 * the path. The commits tab of the block is the tree of the ref with `?tab=commits`. */
const codeUrl = (repository: string, location: ArtifactsLocation): string => {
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

/** The name of a video: its folder, or the repository's name for a repository of one video. */
const videoName = (repository: string, video: string): string => (video === "" ? repository : video);

const plural = (count: number, one: string, many: string): string => `${String(count)} ${count === 1 ? one : many}`;

/** What a banner says under the name: "2 series · 4 videos", "1 video". */
const countLine = (series: number | null | undefined, videos: number): string =>
  [...(series == null ? [] : [plural(series, "series", "series")]), plural(videos, "video", "videos")].join(" · ");

/** The look of every page of the app: the mockup's 14 px/20 px text on Kumo's light tokens. */
const PAGE = "font-app text-[14px] leading-5 text-app-default";
/** The shell of the pages: one column of 1360 px with the gutter of the mockup. */
const SHELL = "mx-auto flex max-w-[1360px] flex-col gap-8 px-10 py-6 upto640:gap-5 upto640:p-4";
/** The shell of the page of a repository, with room under the cards. */
const SHELL_BODY =
  "mx-auto flex max-w-[1360px] flex-col gap-12 px-10 pt-6 pb-[72px] upto640:gap-8 upto640:px-4 upto640:pt-4 upto640:pb-12";
/** The edge of a card, the fill of a banner and a card, and the shadow of the mockup. */
const CARD_SHADOW = "[box-shadow:0_0_0_1px_var(--color-app-line)]!";
const PICTURE_FILL = "bg-app-fill";
const BANNER_TEXT = "text-[18px] leading-7 text-app-subtle upto640:text-lg upto640:leading-6";
const SMALL = "text-app-subtle text-[14px] leading-5";

/** Signs the viewer out: ends the session in the app and at the issuer. */
const signOut = (): void => {
  router.post("/logout");
};

/** The look of a tab of the page: the selected tab has the line of the accent. */
const TAB =
  "-mb-px inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 pt-2 pb-2.5 text-[14px] leading-5 font-medium";

/** The tabs of a page: each is a link of the app (Inertia), the current one marked. */
function Tabs({
  label,
  current,
  tabs,
}: {
  label: string;
  current: string;
  tabs: readonly { readonly id: string; readonly href: string; readonly label: ReactNode }[];
}) {
  return (
    <nav aria-label={label} className="flex items-center gap-1 overflow-x-auto border-b border-app-line">
      {tabs.map(({ id, href, label: text }) => (
        <Link
          key={id}
          href={href}
          aria-current={current === id ? "page" : undefined}
          className={`${TAB} ${
            current === id
              ? "border-kumo-brand text-app-strong"
              : "border-transparent text-app-subtle hover:border-app-line hover:text-app-default"
          }`}
        >
          {text}
        </Link>
      ))}
    </nav>
  );
}

/** The tabs of the home pages: Repositories, Builds (a writer only) and Deployments. */
function HomeTabs({ current }: { current: "repositories" | "builds" | "deployments" }) {
  const { level } = usePage<{ level: Level }>().props;
  const tabs: { id: "repositories" | "builds" | "deployments"; href: string; label: string }[] = [
    { id: "repositories", href: "/", label: "Repositories" },
  ];
  if (level === "writer") tabs.push({ id: "builds", href: "/builds", label: "Builds" });
  tabs.push({ id: "deployments", href: "/deployments", label: "Deployments" });
  return <Tabs label="Home tabs" current={current} tabs={tabs} />;
}

type RepositoryTab = "videos" | "code" | "branches" | "builds" | "deployments";

/** The tabs of a repository, as GitHub shows them: Videos, Code, Branches and Builds for a writer,
 * and Deployments for a writer and for a reader. */
function RepositoryTabs({ repository, current }: { repository: string; current: RepositoryTab }) {
  const { level } = usePage<{ level: Level }>().props;
  const tabs: { id: RepositoryTab; href: string; label: ReactNode }[] = [
    { id: "videos", href: repositoryUrl(repository), label: "Videos" },
  ];
  if (level === "writer") {
    tabs.push(
      {
        id: "code",
        href: `${repositoryUrl(repository)}/tree`,
        label: (
          <>
            <span aria-hidden="true" className="font-mono text-[13px] text-app-subtle">
              &lt;&gt;
            </span>{" "}
            Code
          </>
        ),
      },
      { id: "branches", href: `${repositoryUrl(repository)}/branches`, label: "Branches" },
      { id: "builds", href: `${repositoryUrl(repository)}/builds`, label: "Builds" },
    );
  }
  tabs.push({ id: "deployments", href: `${repositoryUrl(repository)}/deployments`, label: "Deployments" });
  return <Tabs label="Repository tabs" current={current} tabs={tabs} />;
}

function Shell({
  bar,
  current,
  level,
  tabs,
  children,
}: {
  bar: TopBarData;
  current: string;
  level: Level;
  tabs?: ReactNode | null | undefined;
  children: ReactNode;
}) {
  return (
    <>
      <TopBar data={bar} current={current} onSignOut={level === "writer" ? signOut : null} />
      <main className={`app-page ${PAGE} ${SHELL}`}>
        {tabs != null && <div className="-mb-4">{tabs}</div>}
        {children}
      </main>
    </>
  );
}

function CheckBadge({ check }: { check: Pick<Check, "state"> }) {
  if (check.state === "passed") return <Badge variant="success">check passed</Badge>;
  if (check.state === "failed") return <Badge variant="error">check failed</Badge>;
  return <Badge variant="warning">building</Badge>;
}

/** A video in the player of its aula version, at its link. */
function Player({ title, link }: { title: string; link: string }) {
  return (
    <iframe
      title={title}
      src={link}
      // The link redirects to the media origin: `*`, as the default allowlist is the origin of
      // the link.
      allow="cross-origin-isolated *; autoplay *; fullscreen *"
      className="w-full rounded-lg border border-kumo-hairline"
      style={{ height: 480 }}
    />
  );
}

/** The menu of a repository: Delete. */
function RepositoryMenu({ repository }: { repository: string }) {
  return (
    <div className="absolute top-4 right-4 flex-none">
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button
              variant="ghost"
              shape="square"
              size="sm"
              className="inline-flex size-9 justify-center rounded-md p-0 whitespace-nowrap text-app-default! hover:bg-app-base"
              aria-label={`More about ${repository}`}
            />
          }
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-current">
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="absolute top-[calc(100%_+_4px)] right-0 z-5 flex min-w-[140px] flex-col rounded-lg bg-app-base p-1 text-kumo-default ring-0 [box-shadow:0_0_0_1px_var(--color-app-line),0_8px_24px_oklch(0%_0_0/0.12)]!"
        >
          <DropdownMenu.Item
            variant="danger"
            className="min-h-0 leading-5"
            onClick={() => router.delete(repositoryUrl(repository))}
          >
            Delete
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
    </div>
  );
}

/** The card of a video: its picture (a placeholder with its title) and its title, and on the
 * page of a repository its description and its chapter count. A click opens its published link. */
function VideoCard({ video, large }: { video: Video; large: boolean }) {
  return (
    <LayerCard render={<li />} className={`min-w-0 rounded-lg bg-app-elevated ring-0 ${CARD_SHADOW}`}>
      {/* A plain link: the published link is outside the app's pages. */}
      <a className="group/video block rounded-lg" href={video.link}>
        <span
          className={`flex aspect-video items-center justify-center rounded-t-lg px-[12%] text-center font-medium text-app-subtle ${PICTURE_FILL} ${
            large ? "text-[22px] leading-7" : "text-[16px] leading-6 upto640:text-[13px] upto640:leading-[18px]"
          }`}
          aria-hidden="true"
        >
          <span>{video.title}</span>
        </span>
        <span
          className={`flex items-start gap-2 ${
            large ? "px-5 pt-4 pb-5" : "px-4 pt-3 pb-[14px] upto640:px-3 upto640:pt-2 upto640:pb-[10px]"
          }`}
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1 text-[16px] leading-6">
            <span
              className={`font-semibold text-app-strong group-hover/video:underline group-hover/video:underline-offset-[0.15em] ${
                large ? "text-xl leading-7" : "text-lg leading-6 upto640:text-[14px] upto640:leading-5"
              }`}
            >
              {video.title}
            </span>
            {large && video.description != null && <span className="text-app-subtle">{video.description}</span>}
            {large && <span className={SMALL}>{plural(video.chapters, "chapter", "chapters")}</span>}
          </span>
        </span>
      </a>
    </LayerCard>
  );
}

/** Creates the repository of the name in the form. */
function create(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const name = new FormData(event.currentTarget).get("name");
  router.post("/repositories", { name: typeof name === "string" ? name : "" });
}

function Videos({
  level,
  bar,
  current,
  repositories,
  errors,
}: PageProps & {
  repositories: readonly RepositoryRow[];
  errors: { name?: string | null | undefined };
}) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<HomeTabs current="repositories" />}>
      <div className="flex items-center gap-3">
        <Text
          variant="heading"
          size="lg"
          as="h1"
          DANGEROUS_className="text-[28px] leading-9 font-semibold text-app-strong"
        >
          Repositories
        </Text>
        {level === "writer" && (
          <div className="ml-auto flex items-center gap-2">
            <Popover defaultOpen={errors.name != null}>
              <Popover.Trigger
                render={
                  <Button
                    variant="secondary"
                    size="sm"
                    className={`inline-flex justify-center whitespace-nowrap text-app-default! ring-0 ${CARD_SHADOW}`}
                  />
                }
              >
                Create
              </Popover.Trigger>
              <Popover.Content align="end">
                <form onSubmit={create}>
                  <Input name="name" label="New repository" {...(errors.name == null ? {} : { error: errors.name })} />
                  <Button type="submit" variant="primary">
                    Create repository
                  </Button>
                </form>
              </Popover.Content>
            </Popover>
          </div>
        )}
      </div>
      {repositories.length === 0 ? (
        <Empty
          title="No repository yet"
          description={
            level === "writer"
              ? "An agent makes one with the MCP tool remote, or create one here."
              : "An agent makes one with the MCP tool remote."
          }
        />
      ) : (
        <ul className="flex flex-col gap-12 pb-12 upto640:gap-8">
          {repositories.map(({ repository, series, videos }) => (
            <li key={repository} className="relative flex flex-col gap-4" aria-label={`Repository ${repository}`}>
              <Link
                className={`group/banner flex min-h-32 flex-col justify-end gap-1 rounded-xl px-8 py-6 ${PICTURE_FILL} ${CARD_SHADOW} upto640:min-h-24 upto640:px-5 upto640:py-4`}
                href={repositoryUrl(repository)}
              >
                <span className="text-[40px] leading-12 font-bold text-app-strong capitalize group-hover/banner:underline group-hover/banner:underline-offset-[0.12em] upto640:text-[28px] upto640:leading-9">
                  {repository}
                </span>
                <span className={BANNER_TEXT}>{countLine(series, videos.length)}</span>
              </Link>
              {level === "writer" && <RepositoryMenu repository={repository} />}
              {videos.length === 0 ? (
                <p className="text-lg leading-6 text-app-subtle">No videos yet</p>
              ) : (
                <ol className="grid grid-cols-4 gap-4 upto640:grid-cols-2 upto640:gap-3">
                  {videos.map((video) => (
                    <VideoCard key={video.video} video={video} large={false} />
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

/** The page of a repository: its banner, then its series, each with the cards of its videos. A
 * repository of one video has no series heading. */
function Repository({
  level,
  bar,
  current,
  repository,
  kind,
  series,
}: PageProps & {
  repository: string;
  kind: "video" | "series" | "library";
  series: readonly Series[];
}) {
  const videos = series.flatMap((one) => one.videos);
  return (
    <>
      <TopBar data={bar} current={current} onSignOut={level === "writer" ? signOut : null} />
      <main className={`app-page ${PAGE}`}>
        <div className={SHELL}>
          <RepositoryTabs repository={repository} current="videos" />
        </div>
        <section
          className={`relative flex min-h-[380px] flex-col justify-end gap-2 rounded-none p-10 ${PICTURE_FILL} upto640:min-h-60 upto640:p-5`}
          aria-labelledby="repository"
        >
          <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-2">
            <h1
              id="repository"
              className="m-0 text-[80px] leading-[88px] font-bold text-app-strong capitalize upto640:text-[40px] upto640:leading-12"
            >
              {repository}
            </h1>
            <span className={BANNER_TEXT}>{countLine(kind === "library" ? series.length : null, videos.length)}</span>
          </div>
          {level === "writer" && <RepositoryMenu repository={repository} />}
        </section>
        <div className={SHELL_BODY}>
          {videos.length === 0 && <p className="text-lg leading-6 text-app-subtle">No videos yet</p>}
          {series.map((one) => (
            <section
              key={one.title}
              className="flex flex-col gap-4"
              aria-label={kind === "video" ? repository : one.title}
            >
              {kind !== "video" && (
                <div className="flex items-baseline gap-3 text-lg leading-5">
                  <h2 className="text-2xl leading-8 font-semibold text-app-strong upto640:text-xl upto640:leading-7">
                    {one.title}
                  </h2>
                  <span className="text-app-subtle">{plural(one.videos.length, "video", "videos")}</span>
                </div>
              )}
              <ol className="grid grid-cols-3 gap-6 upto900:grid-cols-2 upto640:grid-cols-1">
                {one.videos.map((video) => (
                  <VideoCard key={video.video} video={video} large />
                ))}
              </ol>
            </section>
          ))}
        </div>
      </main>
    </>
  );
}

interface BranchRow {
  readonly name: string;
  readonly commit: string;
  readonly message: string;
  readonly author: string;
  readonly time: string;
  readonly check: Check;
}

/** A time of git (ISO 8601, UTC) as `2026-12-18 14:05 UTC`. */
const shortTime = (time: string): string => `${time.slice(0, 16).replace("T", " ")} UTC`;

function Branches({
  level,
  bar,
  current,
  repository,
  branches,
}: PageProps & {
  repository: string;
  branches: readonly BranchRow[];
}) {
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="branches" />}
    >
      <Text variant="heading" size="lg">
        Branches of {repository}
      </Text>
      {branches.length === 0 ? (
        <Empty title="No open branch" description="An agent pushes its work to a branch." />
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.Head>Branch</Table.Head>
              <Table.Head>Last commit</Table.Head>
              <Table.Head>Author</Table.Head>
              <Table.Head>Time</Table.Head>
              <Table.Head>Check</Table.Head>
              <Table.Head />
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {branches.map((branch) => (
              <Table.Row key={branch.name}>
                <Table.Cell>
                  <Link href={branchUrl(repository, branch.name)}>{branch.name}</Link>
                </Table.Cell>
                <Table.Cell>
                  <Text variant="mono-secondary">{branch.commit.slice(0, 7)}</Text> {branch.message}
                </Table.Cell>
                <Table.Cell>{branch.author}</Table.Cell>
                <Table.Cell>{shortTime(branch.time)}</Table.Cell>
                <Table.Cell>
                  <CheckBadge check={branch.check} />
                </Table.Cell>
                <Table.Cell className="text-right">
                  <Button
                    variant="secondary-destructive"
                    size="sm"
                    aria-label={`Delete ${branch.name}`}
                    onClick={() => router.delete(branchUrl(repository, branch.name))}
                  >
                    Delete
                  </Button>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}
    </Shell>
  );
}

/** The code diff of a branch against main, from the merge base, as a pull request shows it. */
function BranchDiff({ repository, head }: { repository: string; head: string }) {
  const compare = useCompareBranches({ repo: repository, base: "main", head });
  if (compare.data == null) {
    return compare.error == null ? <Loader /> : <Banner variant="error" description={compare.error.message} />;
  }
  return (
    <div className="@container/artifacts flex flex-col">
      <ArtifactsDiffBrowser
        files={compare.data.files}
        stats={compare.data.stats}
        truncated={compare.data.truncated}
        omittedFiles={compare.data.omittedFiles}
      />
    </div>
  );
}

interface BranchVideo extends Video {
  /** The link of the same video on main, when main has it. */
  readonly main: string | null | undefined;
}

function Branch({
  level,
  bar,
  current,
  repository,
  branch,
  commit,
  main,
  check,
  videos,
  refused,
}: PageProps & {
  repository: string;
  branch: string;
  commit: string;
  main: string | null | undefined;
  check: Check;
  videos: readonly BranchVideo[];
  refused: string | null | undefined;
}) {
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="branches" />}
    >
      <div className="flex items-center gap-3">
        <Text variant="heading" size="lg">
          {branch}
        </Text>
        <Text variant="mono-secondary">{commit.slice(0, 7)}</Text>
        <CheckBadge check={check} />
        <Button
          variant="primary"
          className="ml-auto"
          disabled={check.state !== "passed"}
          onClick={() => router.post(branchUrl(repository, branch), { commit })}
        >
          Publish
        </Button>
      </div>
      {refused != null && <Banner variant="error" title="Publish refused" description={refused} />}
      {check.state === "failed" && (
        <pre className="overflow-x-auto rounded-lg border border-kumo-hairline p-4 text-xs">{check.errors}</pre>
      )}
      {videos.map((video) => (
        <section
          key={video.video}
          aria-label={`Video ${videoName(repository, video.video)}`}
          className="flex flex-col gap-2"
        >
          <Text variant="heading">{video.title}</Text>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1">
              <Text variant="secondary">This branch</Text>
              <Player title={`${videoName(repository, video.video)} on ${branch}`} link={video.link} />
            </div>
            <div className="flex flex-col gap-1">
              <Text variant="secondary">main</Text>
              {video.main == null ? (
                <Empty title="Not on main" description="Publish adds this video to main." />
              ) : (
                <Player title={`${videoName(repository, video.video)} on main`} link={video.main} />
              )}
            </div>
          </div>
        </section>
      ))}
      <section aria-label="Code diff" className="flex flex-col gap-2">
        <Text variant="heading">Code diff against main</Text>
        {main == null ? (
          <Empty title="main has no commit yet" description="Publish makes main." />
        ) : (
          <ArtifactsProvider baseUrl="/api/artifacts" namespace={NAMESPACE}>
            <BranchDiff repository={repository} head={commit} />
          </ArtifactsProvider>
        )}
      </section>
    </Shell>
  );
}

/** The code browser of a repository: the Kumo Artifacts block, at a ref and a path, controlled by
 * the URL of the page. */
function CodeBrowser({ repository, location }: { repository: string; location: ArtifactsRepoLocation }) {
  return (
    <ArtifactsProvider baseUrl="/api/artifacts" namespace={NAMESPACE}>
      <CodeBlock repository={repository} location={location} />
    </ArtifactsProvider>
  );
}

function CodeBlock({ repository, location }: { repository: string; location: ArtifactsRepoLocation }) {
  const loaders = useArtifactsLoaders();
  // Compare stays out of this page: a branch page shows the diff of a branch against main. Without
  // the loader the block hides its Compare tab.
  const { compare: _compare, ...read } = loaders;
  const props: ArtifactsProps = {
    ...read,
    location,
    onLocationChange: (next, details) => {
      if (next == null || next.view === "create") return;
      router.visit(codeUrl(repository, next), { preserveState: true, replace: details.replace });
    },
    getHref: (next) => (next == null ? repositoryUrl(repository) : codeUrl(repository, next)),
  };
  // The block has no prop for the layout of one repository: the provider takes the props and
  // `ArtifactsLayout` takes the repository view, without the repository picker.
  return (
    <ArtifactsBlockProvider props={props}>
      <ArtifactsLayout repository={<ArtifactsRepoBrowser back={false} />} />
    </ArtifactsBlockProvider>
  );
}

/** The page of the code of a repository: its files, a file, its README, and its commits. */
function Code({
  level,
  bar,
  current,
  repository,
  location,
}: PageProps & {
  repository: string;
  location: ArtifactsRepoLocation;
}) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<RepositoryTabs repository={repository} current="code" />}>
      <CodeBrowser repository={repository} location={location} />
    </Shell>
  );
}

/** The table of the builds: each row links to its repository, its branch, its build and, when it
 * was published, its deployment. */
function BuildsTable({ builds }: { builds: readonly BuildRow[] }) {
  if (builds.length === 0) {
    return <Empty title="No build yet" description="A push to a branch starts a build." />;
  }
  return (
    <Table>
      <Table.Header>
        <Table.Row>
          <Table.Head>Repository</Table.Head>
          <Table.Head>Branch</Table.Head>
          <Table.Head>Commit</Table.Head>
          <Table.Head>State</Table.Head>
          <Table.Head>Time</Table.Head>
          <Table.Head>Deployment</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {builds.map((build) => (
          <Table.Row key={build.id}>
            <Table.Cell>
              <Link href={repositoryUrl(build.repository)}>{build.repository}</Link>
            </Table.Cell>
            <Table.Cell>
              <Link href={branchUrl(build.repository, build.branch)}>{build.branch}</Link>
            </Table.Cell>
            <Table.Cell>
              <Link href={buildUrl(build.id)}>
                <Text variant="mono-secondary">{build.commit.slice(0, 7)}</Text>
              </Link>
            </Table.Cell>
            <Table.Cell>
              <CheckBadge check={{ state: build.state }} />
              {build.state === "failed" && build.step != null && (
                <span className="ml-2 text-[14px] leading-5 text-app-subtle">{build.step}</span>
              )}
            </Table.Cell>
            <Table.Cell>{build.time}</Table.Cell>
            <Table.Cell>
              {build.deployment == null ? "—" : <Link href={deploymentUrl(build.deployment)}>published</Link>}
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table>
  );
}

/** The global page of the builds: every build, newest first. */
function Builds({ level, bar, current, builds }: PageProps & { builds: readonly BuildRow[] }) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<HomeTabs current="builds" />}>
      <Text variant="heading" size="lg">
        Builds
      </Text>
      <BuildsTable builds={builds} />
    </Shell>
  );
}

/** The page of the builds of one repository. */
function RepositoryBuilds({
  level,
  bar,
  current,
  repository,
  builds,
}: PageProps & { repository: string; builds: readonly BuildRow[] }) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<RepositoryTabs repository={repository} current="builds" />}>
      <Text variant="heading" size="lg">
        Builds of {repository}
      </Text>
      <BuildsTable builds={builds} />
    </Shell>
  );
}

/** The page of one build: its state, the failed step and its errors, its video links and its
 * deployment. */
function Build({ level, bar, current, build }: PageProps & { build: BuildDetail }) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<HomeTabs current="builds" />}>
      <div className="flex items-center gap-3">
        <Text variant="heading" size="lg">
          Build <span className="font-mono text-[16px]">{build.commit.slice(0, 7)}</span>
        </Text>
        <CheckBadge check={{ state: build.state }} />
      </div>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5">
        <dt className="text-app-subtle">Repository</dt>
        <dd>
          <Link href={repositoryUrl(build.repository)}>{build.repository}</Link>
        </dd>
        <dt className="text-app-subtle">Branch</dt>
        <dd>
          <Link href={branchUrl(build.repository, build.branch)}>{build.branch}</Link>
        </dd>
        <dt className="text-app-subtle">Commit</dt>
        <dd>
          <Text variant="mono-secondary">{build.commit}</Text>
        </dd>
        <dt className="text-app-subtle">Started</dt>
        <dd>{build.time}</dd>
        {build.endedTime != null && (
          <>
            <dt className="text-app-subtle">Ended</dt>
            <dd>{build.endedTime}</dd>
          </>
        )}
        {build.step != null && (
          <>
            <dt className="text-app-subtle">Failed step</dt>
            <dd>{build.step}</dd>
          </>
        )}
        {build.deployment != null && (
          <>
            <dt className="text-app-subtle">Deployment</dt>
            <dd>
              <Link href={deploymentUrl(build.deployment.id)}>
                Deployment #{String(build.deployment.id)} (published)
              </Link>
            </dd>
          </>
        )}
      </dl>
      {build.errors != null && (
        <pre className="overflow-x-auto rounded-lg border border-kumo-hairline p-4 text-xs">{build.errors}</pre>
      )}
      {build.videos.length > 0 && (
        <section aria-label="Videos" className="flex flex-col gap-2">
          <Text variant="heading">Videos</Text>
          <ul className="flex flex-col gap-1">
            {build.videos.map((video) => (
              <li key={video.video}>
                <a className="underline" href={video.link}>
                  {video.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {build.state === "building" && <p className="text-app-subtle">The build is still running.</p>}
    </Shell>
  );
}

/** The table of the deployments: each row links to its deployment and its repository, and a writer
 * also sees the link to its build. */
function DeploymentsTable({ deployments, level }: { deployments: readonly DeploymentRow[]; level: Level }) {
  if (deployments.length === 0) {
    return <Empty title="No deployment yet" description="Publish a branch to make a deployment." />;
  }
  return (
    <Table>
      <Table.Header>
        <Table.Row>
          <Table.Head>Repository</Table.Head>
          <Table.Head>Commit</Table.Head>
          <Table.Head>User</Table.Head>
          <Table.Head>Via</Table.Head>
          <Table.Head>Time</Table.Head>
          <Table.Head>Published</Table.Head>
          {level === "writer" && <Table.Head>Build</Table.Head>}
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {deployments.map((deployment) => (
          <Table.Row key={deployment.id}>
            <Table.Cell>
              <Link href={repositoryUrl(deployment.repository)}>{deployment.repository}</Link>
            </Table.Cell>
            <Table.Cell>
              <Link href={deploymentUrl(deployment.id)}>
                <Text variant="mono-secondary">{deployment.commit.slice(0, 7)}</Text>
              </Link>
            </Table.Cell>
            <Table.Cell>{deployment.user}</Table.Cell>
            <Table.Cell>{deployment.via}</Table.Cell>
            <Table.Cell>{deployment.time}</Table.Cell>
            <Table.Cell>
              {deployment.videos.length === 0
                ? "—"
                : deployment.videos.map((video, at) => (
                    <span key={video.video}>
                      {at > 0 && " "}
                      <a className="underline" href={video.link}>
                        {video.title}
                      </a>
                    </span>
                  ))}
            </Table.Cell>
            {level === "writer" && (
              <Table.Cell>
                <Link href={buildUrl(deployment.build)}>build</Link>
              </Table.Cell>
            )}
          </Table.Row>
        ))}
      </Table.Body>
    </Table>
  );
}

/** The global page of the deployments: every publish, newest first. */
function Deployments({ level, bar, current, deployments }: PageProps & { deployments: readonly DeploymentRow[] }) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<HomeTabs current="deployments" />}>
      <Text variant="heading" size="lg">
        Deployments
      </Text>
      <DeploymentsTable deployments={deployments} level={level} />
    </Shell>
  );
}

/** The page of the deployments of one repository. */
function RepositoryDeployments({
  level,
  bar,
  current,
  repository,
  deployments,
}: PageProps & { repository: string; deployments: readonly DeploymentRow[] }) {
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="deployments" />}
    >
      <Text variant="heading" size="lg">
        Deployments of {repository}
      </Text>
      <DeploymentsTable deployments={deployments} level={level} />
    </Shell>
  );
}

/** The page of one deployment: its repository, commit, user, time and published videos, and its
 * build for a writer. */
function Deployment({ level, bar, current, deployment }: PageProps & { deployment: DeploymentRow }) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<HomeTabs current="deployments" />}>
      <Text variant="heading" size="lg">
        Deployment #{String(deployment.id)}
      </Text>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5">
        <dt className="text-app-subtle">Repository</dt>
        <dd>
          <Link href={repositoryUrl(deployment.repository)}>{deployment.repository}</Link>
        </dd>
        <dt className="text-app-subtle">Commit</dt>
        <dd>
          <Text variant="mono-secondary">{deployment.commit}</Text>
        </dd>
        <dt className="text-app-subtle">User</dt>
        <dd>{deployment.user}</dd>
        <dt className="text-app-subtle">Via</dt>
        <dd>{deployment.via}</dd>
        <dt className="text-app-subtle">Time</dt>
        <dd>{deployment.time}</dd>
        {level === "writer" && (
          <>
            <dt className="text-app-subtle">Build</dt>
            <dd>
              <Link href={buildUrl(deployment.build)}>build</Link>
            </dd>
          </>
        )}
      </dl>
      <section aria-label="Published videos" className="flex flex-col gap-2">
        <Text variant="heading">Published videos</Text>
        {deployment.videos.length === 0 ? (
          <p className="text-app-subtle">No videos.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {deployment.videos.map((video) => (
              <li key={video.video}>
                <a className="underline" href={video.link}>
                  {video.title}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Shell>
  );
}

/** The component of each page, by the name that the Worker gives. */
export const pages: Readonly<Record<string, ResolvedComponent>> = {
  Videos,
  Repository,
  Code,
  Branches,
  Branch,
  Builds,
  RepositoryBuilds,
  Build,
  Deployments,
  RepositoryDeployments,
  Deployment,
};
