// The pages of the web app: each shows the props that its route of the Worker gives
// (src/web.ts). The front page shows the published videos of each repository under its banner;
// the page of a repository shows them by series. A video opens at its published link, in the
// player of its aula version. The git views of a branch are Cloudflare's Kumo block
// (kumo/artifacts/, copied in by `npx @cloudflare/kumo add Artifacts`) and the hooks of
// @cloudflare/artifacts, which read the handler of the Worker at /api/artifacts/. The pictures are
// placeholders: what fills them comes later.
import {
  Badge,
  Banner,
  Breadcrumbs,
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
import { ArtifactsProvider, useCompareBranches } from "@cloudflare/artifacts/react";
import { Link, type ResolvedComponent, router } from "@inertiajs/react";
import type { FormEvent, ReactNode } from "react";

import { ArtifactsDiffBrowser } from "./kumo/artifacts/artifacts.tsx";

/** The namespace of the binding ARTIFACTS, as the handler of the Worker names it. */
const NAMESPACE = "default";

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

const repositoryUrl = (repository: string): string => `/repositories/${repository}`;
const branchUrl = (repository: string, branch: string): string =>
  `/repositories/${repository}/branches/${branch.split("/").map(encodeURIComponent).join("/")}`;

/** The name of a video: its folder, or the repository's name for a repository of one video. */
const videoName = (repository: string, video: string): string => (video === "" ? repository : video);

const plural = (count: number, one: string, many: string): string => `${String(count)} ${count === 1 ? one : many}`;

/** What a banner says under the name: "2 series · 4 videos", "1 video". */
const countLine = (series: number | null | undefined, videos: number): string =>
  [...(series == null ? [] : [plural(series, "series", "series")]), plural(videos, "video", "videos")].join(" · ");

/** The breadcrumbs, and the signed-in user with Sign out. */
function Top({ trail, user }: { trail: readonly (readonly [string, string])[]; user: string }) {
  const last = trail.at(-1);
  return (
    <div className="app-top">
      <Breadcrumbs className="app-crumbs">
        {trail.slice(0, -1).flatMap(([label, href]) => [
          <Breadcrumbs.Link key={href} href={href}>
            {label}
          </Breadcrumbs.Link>,
          <span key={`${href}/`} className="app-sep" aria-hidden="true">
            /
          </span>,
        ])}
        {last != null && <Breadcrumbs.Current>{last[0]}</Breadcrumbs.Current>}
      </Breadcrumbs>
      <div className="app-user">
        <Text variant="secondary" as="span" DANGEROUS_className="app-user-name">
          {user}
        </Text>
        <Button
          variant="ghost"
          size="sm"
          className="app-btn app-btn-sm app-btn-ghost"
          onClick={() => router.post("/logout")}
        >
          Sign out
        </Button>
      </div>
    </div>
  );
}

function Shell({
  trail,
  user,
  children,
}: {
  trail: readonly (readonly [string, string])[];
  user: string;
  children: ReactNode;
}) {
  return (
    <main className="app-page app-shell">
      <Top trail={trail} user={user} />
      {children}
    </main>
  );
}

function CheckBadge({ check }: { check: Check }) {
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

/** The menu of a repository: its branches, and Delete. */
function RepositoryMenu({ repository }: { repository: string }) {
  return (
    <div className="app-menu">
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button
              variant="ghost"
              shape="square"
              size="sm"
              className="app-btn app-btn-sm app-btn-ghost app-btn-square"
              aria-label={`More about ${repository}`}
            />
          }
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" sideOffset={4} className="app-sheet">
          <DropdownMenu.Item onClick={() => router.visit(`${repositoryUrl(repository)}/branches`)}>
            Branches
          </DropdownMenu.Item>
          <DropdownMenu.Item variant="danger" onClick={() => router.delete(repositoryUrl(repository))}>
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
    <LayerCard render={<li />} className="app-card">
      {/* A plain link: the published link is outside the app's pages. */}
      <a className="app-video" href={video.link}>
        <span className="app-picture" aria-hidden="true">
          <span>{video.title}</span>
        </span>
        <span className="app-card-text">
          <span className="app-names">
            <span className="app-name">{video.title}</span>
            {large && video.description != null && <span className="app-subtle">{video.description}</span>}
            {large && <span className="app-subtle app-small">{plural(video.chapters, "chapter", "chapters")}</span>}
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
  user,
  repositories,
  errors,
}: {
  user: string;
  repositories: readonly RepositoryRow[];
  errors: { name?: string | null | undefined };
}) {
  return (
    <Shell trail={[["Videos", "/"]]} user={user}>
      <div className="app-head">
        <Text variant="heading" size="lg" as="h1" DANGEROUS_className="app-title">
          Videos
        </Text>
        <div className="app-end">
          <Popover defaultOpen={errors.name != null}>
            <Popover.Trigger
              render={<Button variant="secondary" size="sm" className="app-btn app-btn-sm app-btn-secondary" />}
            >
              Create
            </Popover.Trigger>
            <Popover.Content align="end">
              <form onSubmit={create} className="app-create">
                <Input name="name" label="New repository" {...(errors.name == null ? {} : { error: errors.name })} />
                <Button type="submit" variant="primary">
                  Create repository
                </Button>
              </form>
            </Popover.Content>
          </Popover>
        </div>
      </div>
      {repositories.length === 0 ? (
        <Empty
          title="No repository yet"
          description="An agent makes one with the MCP tool remote, or create one here."
        />
      ) : (
        <ul className="app-banners">
          {repositories.map(({ repository, series, videos }) => (
            <li key={repository} aria-label={`Repository ${repository}`}>
              <Link className="app-banner" href={repositoryUrl(repository)}>
                <span className="app-banner-name">{repository}</span>
                <span className="app-banner-count">{countLine(series, videos.length)}</span>
              </Link>
              <RepositoryMenu repository={repository} />
              {videos.length === 0 ? (
                <p className="app-none">No videos yet</p>
              ) : (
                <ol className="app-thumbs">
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
  user,
  repository,
  kind,
  series,
}: {
  user: string;
  repository: string;
  kind: "video" | "series" | "library";
  series: readonly Series[];
}) {
  const videos = series.flatMap((one) => one.videos);
  return (
    <main className="app-page">
      <div className="app-shell">
        <Top
          user={user}
          trail={[
            ["Videos", "/"],
            [repository, repositoryUrl(repository)],
          ]}
        />
      </div>
      <section className="app-banner app-wide" aria-labelledby="repository">
        <div className="app-in">
          <h1 id="repository" className="app-banner-name">
            {repository}
          </h1>
          <span className="app-banner-count">
            {countLine(kind === "library" ? series.length : null, videos.length)}
          </span>
        </div>
        <RepositoryMenu repository={repository} />
      </section>
      <div className="app-shell app-body">
        {videos.length === 0 && <p className="app-none">No videos yet</p>}
        {series.map((one) => (
          <section key={one.title} className="app-series" aria-label={kind === "video" ? repository : one.title}>
            {kind !== "video" && (
              <div className="app-series-head">
                <h2 className="app-subtitle">{one.title}</h2>
                <span className="app-subtle">{plural(one.videos.length, "video", "videos")}</span>
              </div>
            )}
            <ol className="app-grid">
              {one.videos.map((video) => (
                <VideoCard key={video.video} video={video} large />
              ))}
            </ol>
          </section>
        ))}
      </div>
    </main>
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
  user,
  repository,
  branches,
}: {
  user: string;
  repository: string;
  branches: readonly BranchRow[];
}) {
  return (
    <Shell
      user={user}
      trail={[
        ["Videos", "/"],
        [repository, repositoryUrl(repository)],
        ["Branches", `${repositoryUrl(repository)}/branches`],
      ]}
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
  user,
  repository,
  branch,
  commit,
  main,
  check,
  videos,
  refused,
}: {
  user: string;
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
      user={user}
      trail={[
        ["Videos", "/"],
        [repository, repositoryUrl(repository)],
        ["Branches", `${repositoryUrl(repository)}/branches`],
        [branch, branchUrl(repository, branch)],
      ]}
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

/** The component of each page, by the name that the Worker gives. */
export const pages: Readonly<Record<string, ResolvedComponent>> = {
  Videos,
  Repository,
  Branches,
  Branch,
};
