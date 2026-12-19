// The pages of the web app: each shows the props that its route of the Worker gives
// (src/web.ts). The front page shows the published videos of each project under its banner;
// the page of a project has tabs for its published videos, its drafts and its history (the
// versions of main), and its code and builds with developer mode on. A video
// opens at its published link, in the player of its aula version. The git views of a draft and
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
import { ArtifactsProvider, useArtifactsLoaders, useCommitDiff, useCompareBranches } from "@cloudflare/artifacts/react";
import { Link, router, usePage } from "@inertiajs/react";
import {
  type AuthorizeProps,
  branchUrl,
  buildUrl,
  codeUrl,
  COMMITS_PER_PAGE,
  commitUrl,
  commitsUrl,
  countLine,
  draftsUrl,
  historyUrl,
  plural,
  repositoryUrl,
  shortTime,
  versionUrl,
  type BranchProps,
  type BranchesProps,
  type BuildProps,
  type BuildRow,
  type BuildsProps,
  type Check,
  type CodeLocation,
  type CodeProps,
  type CommitProps,
  type CommitsProps,
  type DraftFilter,
  type DraftState,
  type HistoryProps,
  type Level,
  type Pages,
  type RepositoryBuildsProps,
  type RepositoryProps,
  type VersionProps,
  type Video,
  type VideosProps,
} from "aula-cloud-core";
import { useState, type FormEvent, type ReactNode } from "react";
import { TopBar, type TopBarData } from "aula-ui";

import { DeleteDialog } from "./kumo/artifacts/artifacts-actions.tsx";
import {
  ArtifactsLayout,
  ArtifactsDiffBrowser,
  type ArtifactsProps,
  type ArtifactsRepoLocation,
} from "./kumo/artifacts/artifacts.tsx";
import { ArtifactsProvider as ArtifactsBlockProvider } from "./kumo/artifacts/artifacts-context.tsx";
import { ArtifactsRepoBrowser } from "./kumo/artifacts/artifacts-repo-browser.tsx";
import { VideoChanges } from "./changes.tsx";

/** The namespace of the binding ARTIFACTS, as the handler of the Worker names it. */
const NAMESPACE = "default";

/** A fetch for the Artifacts blocks: the Storybook fixtures give one that answers from a fixture
 * repository. The Worker sends no such field. */
export type StoryArtifacts = {
  readonly artifacts?:
    | { readonly fetch: (input: RequestInfo | URL, init?: RequestInit | null | undefined) => Promise<Response> }
    | null
    | undefined;
};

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

/** Saves the developer mode of the signed-in person, then loads the page again. */
async function saveDeveloperMode(developerMode: boolean): Promise<void> {
  const answer = await window.fetch("/api/preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ developerMode }),
  });
  if (!answer.ok) throw new Error(`the preference was not saved: HTTP ${String(answer.status)}`);
  window.location.reload();
}

/** Turns developer mode on or off for the signed-in person. */
const changeDeveloperMode = (developerMode: boolean): void => {
  void saveDeveloperMode(developerMode);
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

/** The tabs of the home pages: Projects, and Builds with developer mode on. */
function HomeTabs({ current }: { current: "repositories" | "builds" }) {
  const { level, bar } = usePage<{ level: Level; bar: TopBarData }>().props;
  const tabs: { id: "repositories" | "builds"; href: string; label: string }[] = [
    { id: "repositories", href: "/", label: "Projects" },
  ];
  if (level === "writer" && bar.developerMode) tabs.push({ id: "builds", href: "/builds", label: "Builds" });
  return <Tabs label="Home tabs" current={current} tabs={tabs} />;
}

type RepositoryTab = "videos" | "code" | "branches" | "builds" | "history";

/** The tabs of a project: Videos, Drafts for a writer, Code and Builds with developer mode on, and
 * History (the versions of main) for a writer and for a reader. */
function RepositoryTabs({ repository, current }: { repository: string; current: RepositoryTab }) {
  const { level, bar } = usePage<{ level: Level; bar: TopBarData }>().props;
  const tabs: { id: RepositoryTab; href: string; label: ReactNode }[] = [
    { id: "videos", href: repositoryUrl(repository), label: "Videos" },
  ];
  if (level === "writer") {
    tabs.push({ id: "branches", href: draftsUrl(repository), label: "Drafts" });
    if (bar.developerMode) {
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
        { id: "builds", href: `${repositoryUrl(repository)}/builds`, label: "Builds" },
      );
    }
  }
  tabs.push({ id: "history", href: historyUrl(repository), label: "History" });
  return <Tabs label="Project tabs" current={current} tabs={tabs} />;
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
      <TopBar
        data={bar}
        current={current}
        onSignOut={level === "writer" ? signOut : null}
        onDeveloperModeChange={level === "writer" ? changeDeveloperMode : null}
      />
      <main className={`app-page ${PAGE} ${SHELL}`}>
        {tabs != null && <div className="-mb-4">{tabs}</div>}
        {children}
      </main>
    </>
  );
}

function CheckBadge({ check }: { check: Pick<Check, "state"> & { readonly step?: string | null | undefined } }) {
  if (check.state === "passed") return <Badge variant="success">check passed</Badge>;
  if (check.state === "failed") return <Badge variant="error">check failed</Badge>;
  const step = check.step;
  return (
    <span {...(step == null || step === "" ? {} : { title: step })}>
      <Badge variant="warning">building</Badge>
    </span>
  );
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

/** The menu of a project: Archive. */
function RepositoryMenu({ repository }: { repository: string }) {
  const [archiveOpen, setArchiveOpen] = useState(false);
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
          <DropdownMenu.Item variant="danger" className="min-h-0 leading-5" onClick={() => setArchiveOpen(true)}>
            Archive
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
      <DeleteDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        repo={repository}
        onDelete={async () => {
          router.delete(repositoryUrl(repository));
        }}
      />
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

/** Creates the project of the name in the form. */
function create(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const name = new FormData(event.currentTarget).get("name");
  router.post("/projects", { name: typeof name === "string" ? name : "" });
}

export function Videos({ level, bar, current, repositories, errors }: VideosProps) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<HomeTabs current="repositories" />}>
      <div className="flex items-center gap-3">
        <Text
          variant="heading"
          size="lg"
          as="h1"
          DANGEROUS_className="text-[28px] leading-9 font-semibold text-app-strong"
        >
          Projects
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
                  <Input name="name" label="New project" {...(errors.name == null ? {} : { error: errors.name })} />
                  <Button type="submit" variant="primary">
                    Create project
                  </Button>
                </form>
              </Popover.Content>
            </Popover>
          </div>
        )}
      </div>
      {repositories.length === 0 ? (
        <Empty
          title="No project yet"
          description={
            level === "writer"
              ? "An agent makes one with the MCP tool remote, or create one here."
              : "An agent makes one with the MCP tool remote."
          }
        />
      ) : (
        <ul className="flex flex-col gap-12 pb-12 upto640:gap-8">
          {repositories.map(({ repository, series, videos }) => (
            <li key={repository} className="relative flex flex-col gap-4" aria-label={`Project ${repository}`}>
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

/** The page of a project: its banner, then its series, each with the cards of its videos. A
 * project of one video has no series heading. */
export function Repository({ level, bar, current, repository, kind, series }: RepositoryProps) {
  const videos = series.flatMap((one) => one.videos);
  return (
    <>
      <TopBar
        data={bar}
        current={current}
        onSignOut={level === "writer" ? signOut : null}
        onDeveloperModeChange={level === "writer" ? changeDeveloperMode : null}
      />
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
            <div className="flex flex-wrap items-center gap-3">
              <span className={BANNER_TEXT}>{countLine(kind === "library" ? series.length : null, videos.length)}</span>
              <Link
                href={historyUrl(repository)}
                className="ml-auto inline-flex min-h-8 items-center rounded-md border border-app-line bg-app-base px-3 text-sm font-medium text-app-strong hover:underline"
              >
                History
              </Link>
            </div>
          </div>
          {level === "writer" && <RepositoryMenu repository={repository} />}
        </section>
        <div className={SHELL_BODY}>
          {videos.length === 0 && (
            <p className="text-lg leading-6 text-app-subtle">
              Nothing is published yet. A draft becomes the published version when you publish it.
              {level === "writer" && (
                <>
                  {" "}
                  <Link href={`${repositoryUrl(repository)}/drafts`} className="underline">
                    Drafts
                  </Link>
                </>
              )}
            </p>
          )}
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

/** The words of the state of a draft. */
const STATE_LABEL: { readonly [State in DraftState]: string } = {
  open: "Open",
  published: "Published",
  closed: "Closed",
};

function StateBadge({ state }: { state: DraftState }) {
  return (
    <Badge variant={state === "open" ? "success" : state === "published" ? "info" : "neutral"}>
      {STATE_LABEL[state]}
    </Badge>
  );
}

/** Closes a draft: its archive keeps it, and a push of new commits opens it again. */
const closeDraft = (repository: string, branch: string, commit: string): void => {
  router.post(branchUrl(repository, branch), { action: "close", commit });
};

/** The Drafts tab: the drafts of a filter (Open, Published, Closed, All), as the pull requests of
 * GitHub. */
export function Branches({ level, bar, current, repository, filter, counts, branches }: BranchesProps) {
  const filters: { id: DraftFilter; label: string }[] = [
    { id: "open", label: "Open" },
    { id: "published", label: "Published" },
    { id: "closed", label: "Closed" },
    { id: "all", label: "All" },
  ];
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="branches" />}
    >
      <Text variant="heading" size="lg">
        Drafts of {repository}
      </Text>
      <nav aria-label="Draft states" className="flex flex-wrap items-center gap-2">
        {filters.map(({ id, label }) => (
          <Link
            key={id}
            href={draftsUrl(repository, id)}
            aria-current={filter === id ? "page" : undefined}
            className={`inline-flex min-h-8 items-center gap-1 rounded-md border px-3 text-sm font-medium ${
              filter === id
                ? "border-kumo-brand text-app-strong"
                : "border-app-line text-app-subtle hover:text-app-default"
            }`}
          >
            {label} <span className="text-app-subtle">{String(counts[id])}</span>
          </Link>
        ))}
      </nav>
      {branches.length === 0 ? (
        <Empty
          title={filter === "open" ? "No open draft" : "No draft here"}
          description="An agent pushes its work to a draft. Name it with your name, what it changes and the date: lucas-video-01-edit-1219."
        />
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.Head>Draft</Table.Head>
              <Table.Head>State</Table.Head>
              <Table.Head>{bar.developerMode ? "Last commit" : "Last change"}</Table.Head>
              <Table.Head>Author</Table.Head>
              <Table.Head>Time</Table.Head>
              {bar.developerMode && <Table.Head>Check</Table.Head>}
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
                  <StateBadge state={branch.state} />
                </Table.Cell>
                <Table.Cell>
                  {bar.developerMode && <Text variant="mono-secondary">{branch.commit.slice(0, 7)}</Text>}{" "}
                  {branch.message}
                </Table.Cell>
                <Table.Cell>{branch.author}</Table.Cell>
                <Table.Cell>{shortTime(branch.time)}</Table.Cell>
                {bar.developerMode && (
                  <Table.Cell>
                    <CheckBadge check={branch.check} />
                  </Table.Cell>
                )}
                <Table.Cell className="text-right">
                  {branch.state === "open" && (
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`Close ${branch.name}`}
                      onClick={() => closeDraft(repository, branch.name, branch.commit)}
                    >
                      Close
                    </Button>
                  )}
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

/** Publishes a draft with the title of the form: one new version of main. */
function publishDraft(event: FormEvent<HTMLFormElement>, repository: string, branch: string, commit: string) {
  event.preventDefault();
  const title = new FormData(event.currentTarget).get("title");
  router.post(branchUrl(repository, branch), {
    action: "publish",
    commit,
    title: typeof title === "string" ? title : "",
  });
}

export function Branch({
  level,
  bar,
  current,
  repository,
  branch,
  commit,
  main,
  state,
  check,
  title,
  videos,
  changes,
  refused,
  artifacts,
}: BranchProps & StoryArtifacts) {
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="branches" />}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg">
          {branch}
        </Text>
        {bar.developerMode && <Text variant="mono-secondary">{commit.slice(0, 7)}</Text>}
        <StateBadge state={state} />
        {bar.developerMode && <CheckBadge check={check} />}
        <Link
          href={commitsUrl(repository, branch)}
          className="ml-auto inline-flex min-h-8 items-center rounded-md border border-app-line bg-app-base px-3 text-sm font-medium text-app-strong hover:underline"
        >
          Commits
        </Link>
        {state === "open" && (
          <Button variant="secondary" onClick={() => closeDraft(repository, branch, commit)}>
            Close
          </Button>
        )}
      </div>
      {state !== "published" && (
        <form
          aria-label="Publish"
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => publishDraft(event, repository, branch, commit)}
        >
          <div className="min-w-64 flex-1">
            <Input name="title" label="Title of the version" defaultValue={title} />
          </div>
          <Button type="submit" variant="primary" disabled={check.state !== "passed"}>
            Publish
          </Button>
        </form>
      )}
      {refused != null && <Banner variant="error" title="Publish refused" description={refused} />}
      {check.state === "failed" && (
        <pre className="overflow-x-auto rounded-lg border border-kumo-hairline p-4 text-xs">{check.errors}</pre>
      )}
      <VideoChanges changes={changes} check={check} developerMode={bar.developerMode} />
      {videos.map((video) => (
        <section key={video.video} aria-label={`Video ${video.video}`} className="flex flex-col gap-2">
          <Text variant="heading">{video.title}</Text>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1">
              <Text variant="secondary">This draft</Text>
              <Player title={`${video.video} on ${branch}`} link={video.link} />
            </div>
            <div className="flex flex-col gap-1">
              <Text variant="secondary">Published</Text>
              {video.main == null ? (
                <Empty title="Not published" description="Publish adds this video to main." />
              ) : (
                <Player title={`${video.video} on main`} link={video.main} />
              )}
            </div>
          </div>
        </section>
      ))}
      {bar.developerMode && (
        <section aria-label="Code diff" className="flex flex-col gap-2">
          <Text variant="heading">Code diff against main</Text>
          {main == null ? (
            <Empty title="main has no commit yet" description="Publish makes main." />
          ) : (
            <ArtifactsScope artifacts={artifacts}>
              <BranchDiff repository={repository} head={commit} />
            </ArtifactsScope>
          )}
        </section>
      )}
    </Shell>
  );
}

/** A code location of a page as the Kumo Artifacts block takes it: a missing field is left out. */
function artifactsLocation(location: CodeLocation): ArtifactsRepoLocation {
  return {
    repo: location.repo,
    ref: location.ref,
    tab: location.tab,
    ...(location.path == null ? {} : { path: location.path }),
    ...(location.file == null ? {} : { file: location.file }),
    ...(location.commit == null ? {} : { commit: location.commit }),
  };
}

/** The Artifacts provider of a page: the Worker's `/api/artifacts` endpoint, or the fake `fetch`
 * that a Storybook story passes in its fixture props. */
function ArtifactsScope({ artifacts, children }: StoryArtifacts & { readonly children: ReactNode }) {
  return artifacts == null ? (
    <ArtifactsProvider baseUrl="/api/artifacts" namespace={NAMESPACE}>
      {children}
    </ArtifactsProvider>
  ) : (
    <ArtifactsProvider config={{ baseUrl: "/api/artifacts", fetch: artifacts.fetch }} namespace={NAMESPACE}>
      {children}
    </ArtifactsProvider>
  );
}

/** The code browser of a project: the Kumo Artifacts block, at a ref and a path, controlled by
 * the URL of the page. */
function CodeBrowser({
  repository,
  location,
  artifacts,
}: { repository: string; location: ArtifactsRepoLocation } & StoryArtifacts) {
  return (
    <ArtifactsScope artifacts={artifacts}>
      <CodeBlock repository={repository} location={location} />
    </ArtifactsScope>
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

/** The page of the code of a project: its files, a file, its README, and its commits. */
export function Code({ level, bar, current, repository, location, artifacts }: CodeProps & StoryArtifacts) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<RepositoryTabs repository={repository} current="code" />}>
      <CodeBrowser repository={repository} location={artifactsLocation(location)} artifacts={artifacts} />
    </Shell>
  );
}

/** The first line of a commit message, or a placeholder. */
const commitSubject = (message: string): string => message.split("\n")[0]?.trim() || "(no message)";

/** The rest of a commit message after its first line. */
const commitBody = (message: string): string => {
  const at = message.indexOf("\n");
  return at < 0 ? "" : message.slice(at + 1).trim();
};

/** The history of a draft, newest first: each change with its author and time. Developer mode
 * also shows the short hash and the state of the build. The history of main also shows who
 * published each version. A page has 30 commits. */
export function Commits({ level, bar, current, repository, branch, commits, offset, hasMore }: CommitsProps) {
  const newer = offset > 0 ? Math.max(0, offset - COMMITS_PER_PAGE) : null;
  const older = hasMore ? offset + COMMITS_PER_PAGE : null;
  const published = branch === "main";
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="branches" />}
    >
      <Text variant="heading" size="lg" as="h1">
        {published ? `Published versions of ${repository}` : `History of ${branch}`}
      </Text>
      {commits.length === 0 ? (
        <Empty
          title={published ? "Nothing is published yet" : "No change yet"}
          description={
            published ? "A draft becomes the published version when you publish it." : "This draft has no change yet."
          }
        />
      ) : (
        <ul
          aria-label={published ? "Published versions" : "History"}
          className="flex flex-col overflow-hidden rounded-lg border border-kumo-hairline"
        >
          {commits.map((commit) => (
            <li key={commit.hash} className="border-b border-kumo-hairline last:border-b-0">
              <Link
                href={commitUrl(repository, commit.hash)}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-app-tint"
              >
                <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                  <span className="font-medium text-app-strong">{commitSubject(commit.message)}</span>
                  <span className="text-sm text-app-subtle">
                    {commit.author} · <time dateTime={commit.time}>{shortTime(commit.time)}</time>
                  </span>
                </span>
                {bar.developerMode && (
                  <span className="shrink-0 font-mono text-sm text-app-subtle" title={commit.hash}>
                    {commit.hash.slice(0, 7)}
                  </span>
                )}
                {bar.developerMode && <CheckBadge check={commit.check} />}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {(newer != null || older != null) && (
        <nav aria-label="Commit pages" className="flex items-center gap-2">
          {newer != null && (
            <Link
              href={commitsUrl(repository, branch, newer)}
              className="inline-flex min-h-8 items-center rounded-md border border-app-line px-3 text-sm font-medium text-app-strong hover:underline"
            >
              Newer
            </Link>
          )}
          {older != null && (
            <Link
              href={commitsUrl(repository, branch, older)}
              className="inline-flex min-h-8 items-center rounded-md border border-app-line px-3 text-sm font-medium text-app-strong hover:underline"
            >
              Older
            </Link>
          )}
        </nav>
      )}
    </Shell>
  );
}

/** The code diff of one commit against its parent, from the Kumo Artifacts block. */
function CommitDiff({ repository, hash }: { repository: string; hash: string }) {
  const diff = useCommitDiff({ repo: repository, hash });
  if (diff.data == null) {
    return diff.error == null ? <Loader /> : <Banner variant="error" description={diff.error.message} />;
  }
  return (
    <div className="@container/artifacts flex flex-col">
      <ArtifactsDiffBrowser
        files={diff.data.files}
        stats={diff.data.stats}
        truncated={diff.data.truncated}
        omittedFiles={diff.data.omittedFiles}
      />
    </div>
  );
}

/** One commit: its message, author and time, the state of its build, its videos when the build
 * passed, and, with developer mode on, the code diff against its parent. */
export function Commit({ level, bar, current, repository, commit, changes, artifacts }: CommitProps & StoryArtifacts) {
  const body = commitBody(commit.message);
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="branches" />}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg" as="h1">
          {commitSubject(commit.message)}
        </Text>
        {bar.developerMode && <CheckBadge check={commit.check} />}
      </div>
      {body !== "" && (
        <pre className="m-0 font-app text-[14px] leading-5 break-words whitespace-pre-wrap text-app-subtle">{body}</pre>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm text-app-subtle">
        <span>{commit.author}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={commit.time}>{shortTime(commit.time)}</time>
        {bar.developerMode && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono" title={commit.hash}>
              {commit.hash.slice(0, 7)}
            </span>
          </>
        )}
      </div>
      {bar.developerMode && commit.check.state === "failed" && (
        <pre className="overflow-x-auto rounded-lg border border-kumo-hairline p-4 text-xs">{commit.check.errors}</pre>
      )}
      <VideoChanges changes={changes} check={commit.check} developerMode={bar.developerMode} />
      {commit.videos.length > 0 && (
        <section aria-label="Videos" className="flex flex-col gap-2">
          <Text variant="heading">Videos</Text>
          <ul className="flex flex-col gap-1">
            {commit.videos.map((video) => (
              <li key={video.video}>
                <a className="underline" href={video.link}>
                  {video.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {bar.developerMode && (
        <section aria-label="Code diff" className="flex flex-col gap-2">
          <Text variant="heading">Code diff against parent</Text>
          <ArtifactsScope artifacts={artifacts}>
            <CommitDiff repository={repository} hash={commit.hash} />
          </ArtifactsScope>
        </section>
      )}
    </Shell>
  );
}

/** The table of the builds: each row links to its project, its draft, its build and, when it is
 * a version of main, the version. */
function BuildsTable({ builds }: { builds: readonly BuildRow[] }) {
  if (builds.length === 0) {
    return <Empty title="No build yet" description="A push to a draft starts a build." />;
  }
  return (
    <Table>
      <Table.Header>
        <Table.Row>
          <Table.Head>Project</Table.Head>
          <Table.Head>Draft</Table.Head>
          <Table.Head>Commit</Table.Head>
          <Table.Head>State</Table.Head>
          <Table.Head>Time</Table.Head>
          <Table.Head>Version</Table.Head>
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
              {build.version == null ? (
                "—"
              ) : (
                <Link href={versionUrl(build.repository, build.version)}>version {String(build.version)}</Link>
              )}
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table>
  );
}

/** The global page of the builds: every build, newest first. */
export function Builds({ level, bar, current, builds }: BuildsProps) {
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
export function RepositoryBuilds({ level, bar, current, repository, builds }: RepositoryBuildsProps) {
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
 * version. */
export function Build({ level, bar, current, build }: BuildProps) {
  return (
    <Shell bar={bar} current={current} level={level} tabs={<HomeTabs current="builds" />}>
      <div className="flex items-center gap-3">
        <Text variant="heading" size="lg">
          Build <span className="font-mono text-[16px]">{build.commit.slice(0, 7)}</span>
        </Text>
        <CheckBadge check={{ state: build.state }} />
      </div>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5">
        <dt className="text-app-subtle">Project</dt>
        <dd>
          <Link href={repositoryUrl(build.repository)}>{build.repository}</Link>
        </dd>
        <dt className="text-app-subtle">Draft</dt>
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
        {build.version != null && (
          <>
            <dt className="text-app-subtle">Version</dt>
            <dd>
              <Link href={versionUrl(build.repository, build.version)}>Version {String(build.version)}</Link>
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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A date of a version (ISO 8601, UTC) as `19 Dec 2026`. */
const versionDate = (date: string): string =>
  `${String(Number(date.slice(8, 10)))} ${MONTHS[Number(date.slice(5, 7)) - 1] ?? ""} ${date.slice(0, 4)}`;

/** The History tab: the versions of main, newest first. Each opens what it changed. */
export function History({ level, bar, current, repository, versions }: HistoryProps) {
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="history" />}
    >
      <Text variant="heading" size="lg" as="h1">
        History of {repository}
      </Text>
      {versions.length === 0 ? (
        <Empty title="No version yet" description="Publish a draft to make the first version." />
      ) : (
        <ol aria-label="Versions" className="flex flex-col overflow-hidden rounded-lg border border-kumo-hairline">
          {versions.map((version) => (
            <li key={version.commit} className="border-b border-kumo-hairline last:border-b-0">
              <Link
                href={versionUrl(repository, version.number)}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-app-tint"
              >
                <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                  <span className="font-medium text-app-strong">
                    Version {String(version.number)} · {version.title}
                  </span>
                  <span className="text-sm text-app-subtle">
                    {version.publishedBy} published it ·{" "}
                    <time dateTime={version.date}>{versionDate(version.date)}</time>
                  </span>
                  {version.summary != null && <span className="text-sm text-app-default">{version.summary}</span>}
                </span>
                {bar.developerMode && (
                  <span className="shrink-0 font-mono text-sm text-app-subtle" title={version.commit}>
                    {version.commit.slice(0, 7)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Shell>
  );
}

/** The page of one version: who published it, from which draft, the commits that it squashed, its
 * videos, and what it changed from the version before it. */
export function Version({
  level,
  bar,
  current,
  repository,
  version,
  check,
  videos,
  changes,
  artifacts,
}: VersionProps & StoryArtifacts) {
  return (
    <Shell
      bar={bar}
      current={current}
      level={level}
      tabs={<RepositoryTabs repository={repository} current="history" />}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg" as="h1">
          Version {String(version.number)} · {version.title}
        </Text>
        <CheckBadge check={check} />
      </div>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5">
        <dt className="text-app-subtle">Published by</dt>
        <dd>{version.publishedBy}</dd>
        <dt className="text-app-subtle">Date</dt>
        <dd>
          <time dateTime={version.date}>{shortTime(version.date)}</time>
        </dd>
        <dt className="text-app-subtle">Draft</dt>
        <dd>
          {level === "writer" ? (
            <Link href={branchUrl(repository, version.draft)}>{version.draft}</Link>
          ) : (
            version.draft
          )}
        </dd>
        <dt className="text-app-subtle">aula</dt>
        <dd>{version.aula}</dd>
        {bar.developerMode && (
          <>
            <dt className="text-app-subtle">Commit</dt>
            <dd className="font-mono">{version.commit}</dd>
            <dt className="text-app-subtle">Source</dt>
            <dd className="font-mono">
              {level === "writer" ? (
                <Link href={commitUrl(repository, version.source)}>{version.source}</Link>
              ) : (
                version.source
              )}
            </dd>
          </>
        )}
      </dl>
      <section aria-label="Squashed commits" className="flex flex-col gap-2">
        <Text variant="heading">{plural(version.squashed.length, "commit", "commits")} of the draft</Text>
        <ul className="flex flex-col gap-1">
          {version.squashed.map((one) => (
            <li key={one.commit} className="flex gap-2">
              {bar.developerMode && <span className="font-mono text-app-subtle">{one.commit.slice(0, 7)}</span>}
              <span>{one.subject}</span>
            </li>
          ))}
        </ul>
      </section>
      {videos.length > 0 && (
        <section aria-label="Videos" className="flex flex-col gap-2">
          <Text variant="heading">Videos of this version</Text>
          <ul className="flex flex-col gap-1">
            {videos.map((video) => (
              <li key={video.video}>
                <a className="underline" href={video.link}>
                  {video.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <VideoChanges
        changes={changes}
        check={check}
        developerMode={bar.developerMode}
        base={version.number === 1 ? "nothing: it is the first version" : `version ${String(version.number - 1)}`}
      />
      {bar.developerMode && level === "writer" && version.number > 1 && (
        <section aria-label="Code diff" className="flex flex-col gap-2">
          <Text variant="heading">Code diff against version {String(version.number - 1)}</Text>
          <ArtifactsScope artifacts={artifacts}>
            <CommitDiff repository={repository} hash={version.commit} />
          </ArtifactsScope>
        </section>
      )}
    </Shell>
  );
}

/** The consent page of a sign-in of an MCP client: Allow sends the browser to sign in at the
 * issuer, then back to the client. The form is a plain post, not an Inertia visit: the answer is
 * a redirect out of the app. */
function Authorize({ client, redirectHost, local, handle }: AuthorizeProps) {
  return (
    <main className={`${PAGE} mx-auto flex max-w-[560px] flex-col gap-4 px-10 py-16 upto640:p-4`}>
      <Text variant="heading" size="lg">
        Allow {client} to use aula-cloud?
      </Text>
      <Text DANGEROUS_className={SMALL}>
        The app registered this name itself: aula-cloud did not check it. Your access goes to{" "}
        <strong>{redirectHost}</strong>.
      </Text>
      {local && (
        <Banner
          variant="alert"
          title="An app on your computer"
          description="Allow it only if you started this sign-in from that app just now."
        />
      )}
      <form method="post" action="/authorize" className="flex gap-2">
        <input type="hidden" name="handle" value={handle} />
        <Button type="submit" variant="primary" name="decision" value="allow">
          Allow
        </Button>
        <Button type="submit" variant="secondary" name="decision" value="deny">
          Deny
        </Button>
      </form>
    </main>
  );
}

/** The component of each page, by the name that the Worker gives. */
export const pages: { readonly [Name in keyof Pages]: (props: Pages[Name]) => ReactNode } = {
  Authorize,
  Videos,
  Repository,
  Code,
  Branches,
  Branch,
  Commits,
  Commit,
  Builds,
  RepositoryBuilds,
  Build,
  History,
  Version,
};
