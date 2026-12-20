// The pages of the web app: each shows the props that its route of the Worker gives
// (src/web.ts). The front page shows each project as one card: its name, then its videos in
// the shared playlist, by series. A dashed New project card at the end of the list creates a
// project. The page of a project has tabs for its published videos, its drafts and its history
// (the versions of main), and its code, builds and deployments with code mode on. A video
// opens at its published link, in the player of its aula version. The git views of a draft and
// of the code page are Cloudflare's Kumo block (kumo/artifacts/, copied in by
// `npx @cloudflare/kumo add Artifacts`) and the hooks of @cloudflare/artifacts, which read the
// handler of the Worker at /api/artifacts/. The playlist of videos is `Playlist` of aula-ui
// (#2155): the same look as the player. Each card shows the thumbnail that the build stored.
//
// Each move between pages of the app is an Inertia visit (#2246): a `Link`, the `onNavigate` of the
// top bar and the `onPlay` of the playlist (`router.visit`), and the actions (`router.post`,
// `router.delete`). Only a move out of the app (sign in, sign out) loads a document.
import {
  Badge,
  Banner,
  Button,
  DropdownMenu,
  Empty,
  Input,
  LayerCard,
  LinkButton,
  Loader,
  Table,
  Text,
  Tooltip,
  TooltipProvider,
} from "@cloudflare/kumo";
import { ArtifactsProvider, useArtifactsLoaders, useCommitDiff, useCompareCommits } from "@cloudflare/artifacts/react";
import { Link, router, usePage, usePoll } from "@inertiajs/react";
import {
  type AuthorizeProps,
  branchUrl,
  codeUrl,
  COMMITS_PER_PAGE,
  commitUrl,
  commitsUrl,
  countLine,
  deploymentsUrl,
  draftsUrl,
  historyUrl,
  jobUrl,
  plural,
  repositoryUrl,
  retryJobUrl,
  shortTime,
  versionUrl,
  videoChangesLine,
  type BranchProps,
  type BranchesProps,
  type BuildsProps,
  type Check,
  type CodeLocation,
  type CodeProps,
  type CommitProps,
  type CommitsProps,
  type DeploymentsProps,
  type DraftState,
  type ErrorProps,
  type HistoryProps,
  type JobProps,
  type JobRow,
  type JobState,
  type Pages,
  type RepositoryBuildsProps,
  type RepositoryDeploymentsProps,
  type RepositoryProps,
  type RepositoryRow,
  type Squashed,
  type VersionProps,
  type Video as CloudVideo,
  type VideoDiffProps,
  type VideoProps,
  type VideosProps,
} from "aula-cloud-core";
import { useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { TopBar, type TopBarAction, type TopBarData } from "aula-ui";
import { Icon, type IconName } from "aula-ui/icon";
import { Playlist, type PlaylistSeries, type PlaylistStrings, type PlaylistVideo } from "aula-ui/playlist";

import { DeleteDialog } from "./kumo/artifacts/artifacts-actions.tsx";
import {
  ArtifactsLayout,
  ArtifactsDiffBrowser,
  type ArtifactsProps,
  type ArtifactsRepoLocation,
} from "./kumo/artifacts/artifacts.tsx";
import { ArtifactsProvider as ArtifactsBlockProvider } from "./kumo/artifacts/artifacts-context.tsx";
import { ArtifactsRepoBrowser } from "./kumo/artifacts/artifacts-repo-browser.tsx";
import { VideoChapterChanges, VideoChanges, VideoDiffHead } from "./changes.tsx";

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
const PAGE = "font-app text-[14px] leading-5 text-kumo-default";
/** The focus ring of every control of a page: 2 px, 2 px out, in the brand colour. */
const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";
/** The shell of the pages: one column of 1360 px with the gutter of the mockup. */
const SHELL = "mx-auto flex max-w-[1360px] flex-col gap-8 px-10 py-6 upto640:gap-5 upto640:p-4";
/** The edge of a card, the fill of a banner and a card, and the shadow of the mockup. */
const SMALL = "text-kumo-subtle text-[14px] leading-5";

/** Follows a link with an Inertia visit, unless a key or another button asks the browser for a
 * new tab or window: for a Kumo `LinkButton`, which renders its own anchor. */
function follow(event: MouseEvent<HTMLAnchorElement>, href: string): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  router.visit(href);
}

/** The state of the open button of a build: the build runs, it failed, the commit has no build, or
 * the build is ready. */
export type OpenVideoProps =
  | { readonly state: "loading" }
  | { readonly state: "error" }
  | { readonly state: "none" }
  | { readonly state: "ready"; readonly href: string };

/** The one Open video button of a commit: greyed Loading… while its build runs, greyed Error when
 * the build failed or stopped, greyed Not built when the commit has no build, and Open video when
 * it passed. Nothing else. */
export function OpenVideo(props: OpenVideoProps) {
  if (props.state === "ready") {
    return (
      <LinkButton variant="primary" size="sm" href={props.href} onClick={(event) => follow(event, props.href)}>
        Open video
      </LinkButton>
    );
  }
  return (
    <Button variant="secondary" size="sm" disabled>
      {props.state === "loading" ? "Loading…" : props.state === "none" ? "Not built" : "Error"}
    </Button>
  );
}

/** The one Open player button of a draft: the same states as Open video, and Open player when the
 * build passed. */
export function OpenPlayer(props: OpenVideoProps) {
  if (props.state === "ready") {
    return (
      <LinkButton variant="primary" size="sm" href={props.href} onClick={(event) => follow(event, props.href)}>
        Open player
      </LinkButton>
    );
  }
  return (
    <Button variant="secondary" size="sm" disabled>
      {props.state === "loading" ? "Loading…" : props.state === "none" ? "Not built" : "Error"}
    </Button>
  );
}

/** The state of the Open video button of a commit, from its check and the link of its first video. */
export function openVideoOf(check: Check, link: string | null | undefined): OpenVideoProps {
  if (check.state === "building") return { state: "loading" };
  if (check.state === "none") return { state: "none" };
  if (check.state === "passed" && link != null && link !== "") return { state: "ready", href: link };
  return { state: "error" };
}

/** The state of the Open player button of a draft, from its check and the site of its commit. */
export function openPlayerOf(check: Check, site: string): OpenVideoProps {
  if (check.state === "building") return { state: "loading" };
  if (check.state === "none") return { state: "none" };
  if (check.state === "passed" && site !== "") return { state: "ready", href: site };
  return { state: "error" };
}

/** How often a page with a running build reloads its data. */
const RELOAD_WHILE_BUILDING_MS = 2000;

/** Reloads the page data (an Inertia partial reload) while a test of the page is true. The caller
 * mounts it only while a build runs, so it stops and cleans up its timer when the build ends. */
function ReloadWhileBuilding({ only }: { readonly only: readonly string[] }) {
  usePoll(RELOAD_WHILE_BUILDING_MS, { only: [...only] }, { autoStart: true });
  return null;
}

/** The strings of the shared playlist in English: the web app has one language. */
const PLAYLIST_STRINGS: PlaylistStrings = {
  play: "Play",
  playFirst: "Play the first video",
  seeSeries: "See the series",
  nextSeries: "Next series",
  moreVideos: (series) => `Next videos of ${series}`,
  seriesCount: (count) => plural(count, "series", "series"),
  videosCount: (count) => plural(count, "video", "videos"),
  chaptersCount: (count) => plural(count, "chapter", "chapters"),
};

/** A published video of a repository as the shared playlist takes it. */
const playlistVideo = (video: CloudVideo): PlaylistVideo => ({
  id: video.video,
  title: video.title,
  chapters: video.chapters,
  href: video.link,
  still: video.still,
});

/** Signs the viewer out: ends the session in the app and at the issuer. */
const signOut = (): void => {
  router.post("/logout");
};

/** Turns code mode on or off for the signed-in person. The Worker saves it and sends the
 * browser back to the page `back` (303): Inertia loads its new props and keeps the open menu. */
const changeCodeMode = (codeMode: boolean, back: string): void => {
  router.post("/preferences", { codeMode, back }, { preserveState: true, preserveScroll: true });
};

/** The look of a tab of the page: the selected tab has the line of the accent. */
const TAB =
  "-mb-px inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 pt-2 pb-2.5 text-[14px] leading-5 font-medium";

/** One tab of a page: its id, its link, its name and its icon. A tab cannot leave out its icon. */
type TabItem = {
  readonly id: string;
  readonly href: string;
  readonly label: string;
  readonly icon: IconName;
};

/** The tabs of a page: each is a link of the app (Inertia), the current one marked. Each tab
 * draws its icon before its name. The icon of the selected tab has the colour of its name. */
function Tabs({ label, current, tabs }: { label: string; current: string; tabs: readonly TabItem[] }) {
  return (
    <nav aria-label={label} className="-mx-3 flex items-center gap-1 overflow-x-auto">
      {tabs.map(({ id, href, label: text, icon }) => (
        <Link
          key={id}
          href={href}
          aria-current={current === id ? "page" : undefined}
          className={`${TAB} ${
            current === id
              ? "border-kumo-brand text-kumo-strong"
              : "border-transparent text-kumo-subtle hover:border-kumo-line hover:text-kumo-default"
          }`}
        >
          <Icon name={icon} className="size-4" />
          {text}
        </Link>
      ))}
    </nav>
  );
}

/** The tabs of the home pages: Projects, and Builds and Deployments with code mode on. */
function HomeTabs({ current }: { current: "repositories" | "builds" | "deployments" }) {
  const { bar } = usePage<{ bar: TopBarData }>().props;
  const tabs: TabItem[] = [{ id: "repositories", href: "/", label: "Projects", icon: "projects" }];
  if (bar.codeMode) {
    tabs.push(
      { id: "builds", href: "/builds", label: "Builds", icon: "build" },
      { id: "deployments", href: deploymentsUrl(), label: "Deployments", icon: "deploy" },
    );
  }
  return <Tabs label="Home tabs" current={current} tabs={tabs} />;
}

type RepositoryTab = "videos" | "code" | "branches" | "builds" | "deployments" | "history";

/** The tabs of a project: Videos, Drafts, Code, Builds and Deployments with code mode on, and
 * History (the versions of main). */
function RepositoryTabs({ repository, current }: { repository: string; current: RepositoryTab }) {
  const { bar } = usePage<{ bar: TopBarData }>().props;
  const tabs: TabItem[] = [{ id: "videos", href: repositoryUrl(repository), label: "Videos", icon: "video" }];
  tabs.push({ id: "branches", href: draftsUrl(repository), label: "Drafts", icon: "draft" });
  if (bar.codeMode) {
    tabs.push(
      { id: "code", href: `${repositoryUrl(repository)}/tree`, label: "Code", icon: "code" },
      { id: "builds", href: `${repositoryUrl(repository)}/builds`, label: "Builds", icon: "build" },
      { id: "deployments", href: deploymentsUrl(repository), label: "Deployments", icon: "deploy" },
    );
  }
  tabs.push({ id: "history", href: historyUrl(repository), label: "History", icon: "version" });
  return <Tabs label="Project tabs" current={current} tabs={tabs} />;
}

/** Follows a link of the top bar with an Inertia visit. */
const visit = (href: string): void => {
  router.visit(href);
};

/** A page of the app: the top bar with the actions of the page, the row of tabs of a home or
 * project page under it, then the page. */
function Shell({
  bar,
  actions,
  tabs,
  onRename,
  children,
}: {
  bar: TopBarData;
  actions?: readonly TopBarAction[] | null | undefined;
  tabs?: ReactNode | null | undefined;
  onRename?: ((name: string) => void) | null | undefined;
  children: ReactNode;
}) {
  const { url } = usePage();
  return (
    <>
      <TopBar
        data={bar}
        actions={actions}
        onRename={onRename}
        onNavigate={visit}
        onSignOut={signOut}
        onCodeModeChange={(on) => changeCodeMode(on, url)}
      />
      {tabs != null && (
        <div className={`border-b border-kumo-line bg-kumo-base ${PAGE} ${FOCUS}`}>
          <div className="mx-auto max-w-[1360px] px-10 upto640:px-4">{tabs}</div>
        </div>
      )}
      <main className={`app-page ${PAGE} ${SHELL} ${FOCUS}`}>{children}</main>
    </>
  );
}

/** A page of a project (Videos, Drafts, Code, Builds, History): the tabs of the project, and
 * Archive project in the menu of the top bar. */
function ProjectShell({
  bar,
  repository,
  tab,
  children,
}: {
  bar: TopBarData;
  repository: string;
  tab: RepositoryTab;
  children: ReactNode;
}) {
  const [archiveOpen, setArchiveOpen] = useState(false);
  return (
    <Shell
      bar={bar}
      actions={[{ label: "Archive project", danger: true, onSelect: () => setArchiveOpen(true) }]}
      tabs={<RepositoryTabs repository={repository} current={tab} />}
    >
      {children}
      <ArchiveDialog repository={repository} open={archiveOpen} onOpenChange={setArchiveOpen} />
    </Shell>
  );
}

function CheckBadge({ check }: { check: Pick<Check, "state"> & { readonly step?: string | null | undefined } }) {
  if (check.state === "passed") return <Badge variant="success">check passed</Badge>;
  if (check.state === "failed") return <Badge variant="error">check failed</Badge>;
  if (check.state === "refused") return <Badge variant="error">refused</Badge>;
  if (check.state === "stopped") return <Badge variant="error">stopped</Badge>;
  if (check.state === "none") return <Badge variant="neutral">not built</Badge>;
  const step = check.step;
  return (
    <span {...(step == null || step === "" ? {} : { title: step })}>
      <Badge variant="warning">building</Badge>
    </span>
  );
}

/** The state of a job as a badge: its own word, as the job page and its list show it. */
function JobStateBadge({ state }: { state: JobState }) {
  const variant =
    state === "passed"
      ? "success"
      : state === "failed" || state === "stopped" || state === "refused"
        ? "error"
        : "warning";
  return <Badge variant={variant}>{state}</Badge>;
}

/** A video in the player of its aula version, in a frame of the media origin. */
function VideoFrame({ title, src, full }: { title: string; src: string; full?: boolean | null | undefined }) {
  return (
    <iframe
      title={title}
      src={src}
      // The frame is on the media origin: `*`, as the default allowlist is the origin of the link.
      allow="cross-origin-isolated *; autoplay *; fullscreen *"
      className={full ? "block h-full w-full border-0" : "w-full rounded-lg border border-kumo-hairline"}
      {...(full ? {} : { style: { height: 480 } })}
    />
  );
}

/** The dialog that archives a project. */
function ArchiveDialog({
  repository,
  open,
  onOpenChange,
}: {
  repository: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <DeleteDialog
      open={open}
      onOpenChange={onOpenChange}
      repo={repository}
      onDelete={async () => {
        router.delete(repositoryUrl(repository));
      }}
    />
  );
}

/** The menu of a project: Archive. */
function RepositoryMenu({ repository }: { repository: string }) {
  const [archiveOpen, setArchiveOpen] = useState(false);
  return (
    <div className="flex-none">
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button
              variant="ghost"
              shape="square"
              size="sm"
              className="inline-flex size-9 justify-center rounded-md p-0 whitespace-nowrap text-kumo-default! hover:bg-kumo-base"
              aria-label={`More about ${repository}`}
            />
          }
        >
          <Icon name="dots" className="size-5" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="absolute top-[calc(100%_+_4px)] right-0 z-5 flex min-w-[140px] flex-col rounded-lg bg-kumo-base p-1 text-kumo-default ring-0 [box-shadow:0_0_0_1px_var(--color-page-line),0_8px_24px_oklch(0%_0_0/0.12)]!"
        >
          <DropdownMenu.Item variant="danger" className="min-h-0 leading-5" onClick={() => setArchiveOpen(true)}>
            Archive
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
      <ArchiveDialog repository={repository} open={archiveOpen} onOpenChange={setArchiveOpen} />
    </div>
  );
}

/** Creates the project of the name in the form. */
function create(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const name = new FormData(event.currentTarget).get("name");
  router.post("/projects", { name: typeof name === "string" ? name : "" });
}

/** The form that creates a project: its name, Create project, and Cancel when the host gives it. */
function CreateProject({
  error,
  onCancel,
}: {
  readonly error?: string | null | undefined;
  readonly onCancel?: (() => void) | null | undefined;
}) {
  return (
    <form onSubmit={create} className="flex flex-col gap-3">
      <Input name="name" label="Project name" {...(error == null ? {} : { error })} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary">
          Create project
        </Button>
        {onCancel == null ? null : (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

/** The published videos of a project as the playlist of the home page: a library shows each
 * series title; a project of one video or one series does not. */
function projectPlaylist(repository: string, kind: RepositoryRow["kind"], series: RepositoryRow["series"]) {
  return (
    <Playlist
      series={series.map((one, at): PlaylistSeries => ({
        id: `${repository}-${String(at)}`,
        title: kind === "video" ? repository : one.title,
        videos: one.videos.map(playlistVideo),
      }))}
      strings={PLAYLIST_STRINGS}
      showSeriesTitles={kind === "library"}
      headingLevel={3}
      onPlay={(video) => visit(video.href)}
    />
  );
}

export function Videos({ bar, repositories, errors }: VideosProps) {
  const [creating, setCreating] = useState(errors.name != null);
  return (
    <Shell bar={bar} tabs={<HomeTabs current="repositories" />}>
      {repositories.length === 0 ? (
        <Empty
          title="No project yet"
          description="An agent makes one with the MCP tool remote, or create one here."
          contents={<CreateProject error={errors.name} />}
        />
      ) : (
        <ul className="flex flex-col gap-8 pb-12 upto640:gap-6">
          {repositories.map(({ repository, kind, series }) => {
            const videos = series.flatMap((one) => one.videos);
            return (
              <li key={repository} aria-label={`Project ${repository}`}>
                <LayerCard>
                  <LayerCard.Secondary className="flex flex-wrap items-center gap-3">
                    <Icon name="project" className="size-5 text-kumo-default" />
                    <Text
                      variant="heading"
                      size="lg"
                      as="h2"
                      DANGEROUS_className="text-[18px] leading-6 font-semibold text-kumo-strong"
                    >
                      <Link href={repositoryUrl(repository)} className="capitalize hover:underline">
                        {repository}
                      </Link>
                    </Text>
                    <span className={SMALL}>{countLine(kind === "library" ? series.length : null, videos.length)}</span>
                    <span className="ml-auto">
                      <RepositoryMenu repository={repository} />
                    </span>
                  </LayerCard.Secondary>
                  <LayerCard.Primary>
                    {videos.length === 0 ? (
                      <p className="text-lg leading-6 text-kumo-subtle">
                        Nothing is published yet. A draft becomes the published version when you publish it.{" "}
                        <Link href={`${repositoryUrl(repository)}/drafts`} className="underline">
                          Drafts
                        </Link>
                      </p>
                    ) : (
                      projectPlaylist(repository, kind, series)
                    )}
                  </LayerCard.Primary>
                </LayerCard>
              </li>
            );
          })}
          <li aria-label="New project">
            {creating ? (
              <LayerCard>
                <LayerCard.Primary>
                  <CreateProject error={errors.name} onCancel={() => setCreating(false)} />
                </LayerCard.Primary>
              </LayerCard>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="flex min-h-24 w-full items-center justify-center rounded-xl border border-dashed border-kumo-line text-[15px] font-medium"
                onClick={() => setCreating(true)}
              >
                New project
              </Button>
            )}
          </li>
        </ul>
      )}
    </Shell>
  );
}

/** The page of a project: its heading line, then its series, each with the cards of its videos.
 * A project of one video has no series heading. */
export function Repository({ bar, repository, kind, series }: RepositoryProps) {
  const videos = series.flatMap((one) => one.videos);
  return (
    <ProjectShell bar={bar} repository={repository} tab="videos">
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg" as="h1" DANGEROUS_className="capitalize">
          {repository}
        </Text>
        <span className={SMALL}>{countLine(kind === "library" ? series.length : null, videos.length)}</span>
        <div className="ml-auto flex items-center gap-2">
          <Link
            href={historyUrl(repository)}
            className="inline-flex min-h-8 items-center rounded-md border border-kumo-line bg-kumo-base px-3 text-sm font-medium text-kumo-strong hover:underline"
          >
            History
          </Link>
          <RepositoryMenu repository={repository} />
        </div>
      </div>
      {videos.length === 0 && (
        <p className="text-lg leading-6 text-kumo-subtle">
          Nothing is published yet. A draft becomes the published version when you publish it.{" "}
          <Link href={`${repositoryUrl(repository)}/drafts`} className="underline">
            Drafts
          </Link>
        </p>
      )}
      <Playlist
        series={series.map((one, at): PlaylistSeries => ({
          id: String(at),
          title: kind === "video" ? repository : one.title,
          videos: one.videos.map(playlistVideo),
        }))}
        strings={PLAYLIST_STRINGS}
        showSeriesTitles={kind !== "video"}
        onPlay={(video) => visit(video.href)}
        className="pb-12"
      />
    </ProjectShell>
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

/** Renames a draft: its branch stays its id in git (ADR 31). */
const renameDraft = (repository: string, branch: string, name: string): void => {
  router.post(branchUrl(repository, branch), { action: "rename", name });
};

/** The look and the label of the state dot of a draft. */
const draftDot = (state: DraftState, check: Check): { readonly label: string; readonly className: string } => {
  if (state === "published") return { label: "Published", className: "bg-kumo-info" };
  if (state === "closed") {
    return { label: "Closed", className: "border-2 border-current bg-transparent text-kumo-subtle" };
  }
  if (check.state === "passed") return { label: "Open, ready", className: "bg-kumo-success" };
  if (check.state === "building" || check.state === "none") {
    return { label: "Open, building", className: "bg-kumo-warning" };
  }
  return { label: "Open, build failed", className: "bg-kumo-danger" };
};

/** The state of a draft as one dot of 10 px. Its accessible name and its tooltip say the state. */
function StateDot({ state, check }: { readonly state: DraftState; readonly check: Check }) {
  const { label, className } = draftDot(state, check);
  return (
    <Tooltip
      content={label}
      render={
        <span
          role="img"
          aria-label={label}
          title={label}
          className={`inline-block size-2.5 shrink-0 rounded-full upto640:mt-1 ${className}`}
        />
      }
    />
  );
}

/** The Drafts tab: every draft of the project, newest first. A row opens the draft page. */
export function Branches({ bar, repository, branches }: BranchesProps) {
  return (
    <ProjectShell bar={bar} repository={repository} tab="branches">
      {branches.length === 0 ? (
        <Empty title="No draft yet" description="An agent pushes its work to a draft." />
      ) : (
        <TooltipProvider>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.Head>Draft</Table.Head>
                <Table.Head className="upto640:hidden">Id</Table.Head>
                <Table.Head>Updated</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {branches.map((draft) => {
                const href = branchUrl(repository, draft.branch);
                return (
                  <Table.Row
                    key={draft.branch}
                    className="cursor-pointer hover:bg-kumo-tint"
                    onClick={() => router.visit(href)}
                  >
                    <Table.Cell>
                      <span className="flex min-w-0 items-center gap-2 upto640:items-start">
                        <StateDot state={draft.state} check={draft.check} />
                        <span className="flex min-w-0 flex-col">
                          <Link
                            href={href}
                            className="font-medium text-kumo-strong"
                            onClick={(event) => event.stopPropagation()}
                          >
                            {draft.name}
                          </Link>
                          <span className="hidden font-mono text-kumo-subtle upto640:inline">{draft.branch}</span>
                        </span>
                      </span>
                    </Table.Cell>
                    <Table.Cell className="upto640:hidden">
                      <span className="font-mono text-kumo-subtle">{draft.branch}</span>
                    </Table.Cell>
                    <Table.Cell>
                      <time className="whitespace-nowrap" dateTime={draft.time} title={shortTime(draft.time)}>
                        {draft.updated}
                      </time>
                    </Table.Cell>
                  </Table.Row>
                );
              })}
            </Table.Body>
          </Table>
        </TooltipProvider>
      )}
      {branches.some((branch) => branch.check.state === "building") && <ReloadWhileBuilding only={["branches"]} />}
    </ProjectShell>
  );
}

/** The code diff of a draft against main, tip against tip: main and a draft share no commit, as
 * each publish is a squash commit with the old main as its only parent. */
function BranchDiff({ repository, base, head }: { repository: string; base: string; head: string }) {
  const compare = useCompareCommits({ repo: repository, base, head });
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

/** Publishes a draft with its name as the title of the new version of main. */
function publishDraft(repository: string, branch: string, commit: string) {
  router.post(branchUrl(repository, branch), { action: "publish", commit });
}

/** The actions of a draft in the menu of the top bar: Publish when it is not published, and Close
 * draft when it is open. The page keeps its own Publish button and its Close button. */
function draftActions(
  repository: string,
  branch: string,
  commit: string,
  state: DraftState,
  check: Check,
): TopBarAction[] {
  const actions: TopBarAction[] = [];
  if (state !== "published") {
    actions.push({
      label: "Publish",
      disabled: check.state !== "passed",
      onSelect: () => router.post(branchUrl(repository, branch), { action: "publish", commit }),
    });
  }
  if (state === "open") {
    actions.push({ label: "Close draft", danger: true, onSelect: () => closeDraft(repository, branch, commit) });
  }
  return actions;
}

/** Retries a job by hand: starts a new job of the same kind and input, then shows the new job or the
 * commit's list. */
function retryJob(job: Pick<JobRow, "project" | "commit" | "kind" | "n">, redirect: "job" | "commit"): void {
  router.post(retryJobUrl(job.project, job.commit, job.kind, job.n), { redirect });
}

/** The newest job of a list: the one with the greatest number. */
const newestJob = (jobs: readonly JobRow[]): JobRow | null | undefined =>
  jobs.reduce<JobRow | null | undefined>((newest, job) => (newest == null || job.n > newest.n ? job : newest), null);

/** A part of the page of a draft or of a version: a Kumo layer card with its title, and actions
 * at the end of the title. */
function Part({
  label,
  title,
  actions,
  children,
}: {
  label: string;
  title: ReactNode;
  actions?: ReactNode | null | undefined;
  children: ReactNode;
}) {
  return (
    <section aria-label={label}>
      <LayerCard>
        <LayerCard.Secondary className="flex flex-wrap items-center gap-3">
          <span className="font-medium text-kumo-strong">{title}</span>
          {actions != null && <span className="ml-auto flex items-center gap-2">{actions}</span>}
        </LayerCard.Secondary>
        <LayerCard.Primary className="flex flex-col gap-3">{children}</LayerCard.Primary>
      </LayerCard>
    </section>
  );
}

/** The commits of a draft or of a version: each subject links to its commit page. */
function CommitList({
  repository,
  commits,
  codeMode,
}: {
  repository: string;
  commits: readonly Squashed[];
  codeMode: boolean;
}) {
  return (
    <ul className="flex flex-col gap-1">
      {commits.map((one) => (
        <li key={one.commit} className="flex min-w-0 gap-2">
          {codeMode && <span className="font-mono text-kumo-subtle">{one.commit.slice(0, 7)}</span>}
          <Link className="truncate text-kumo-link hover:underline" href={commitUrl(repository, one.commit)}>
            {one.subject || "(no message)"}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The page of a draft, in the order of a review: its name and branch, its build, its videos or
 * its errors, what it changes, Publish, and the commits that Publish squashes. A click on the name
 * in the top bar renames the draft. Code mode adds every build of the head commit and the code
 * diff against main. */
export function Branch({
  bar,
  repository,
  name,
  branch,
  commit,
  author,
  time,
  main,
  state,
  version,
  check,
  builds,
  commits,
  changes,
  changesFrom,
  refused,
  behind,
  site,
  artifacts,
}: BranchProps & StoryArtifacts) {
  return (
    <Shell
      bar={bar}
      actions={draftActions(repository, branch, commit, state, check)}
      onRename={(next) => renameDraft(repository, branch, next)}
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <Text variant="heading" size="lg" as="h1">
            {name}
          </Text>
          <StateBadge state={state} />
          <span className="ml-auto flex items-center gap-2">
            <OpenPlayer {...openPlayerOf(check, site)} />
            {state === "open" && (
              <Button variant="secondary" onClick={() => closeDraft(repository, branch, commit)}>
                Close
              </Button>
            )}
          </span>
        </div>
        <p className={`flex flex-wrap items-center gap-2 ${SMALL}`}>
          <span className="font-mono">{branch}</span>
          <span aria-hidden="true">·</span>
          <span>{author}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={time}>{shortTime(time)}</time>
          {bar.codeMode && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono" title={commit}>
                {commit.slice(0, 7)}
              </span>
            </>
          )}
        </p>
      </div>
      {behind != null && behind !== "" && <Banner variant="alert" title="Older aula" description={behind} />}
      {check.state === "building" && (
        <ReloadWhileBuilding only={["check", "videos", "builds", "retryable", "behind", "changes"]} />
      )}
      {bar.codeMode && (check.state === "failed" || check.state === "refused" || check.state === "stopped") && (
        <Part label="Errors" title="Errors">
          <pre className="m-0 overflow-x-auto text-xs whitespace-pre-wrap">{check.errors}</pre>
        </Part>
      )}
      <VideoChanges changes={changes} check={check} codeMode={bar.codeMode} base={changesFrom} />
      <Part label="Publish" title="Publish">
        {state === "published" ? (
          <p>
            {version == null ? (
              "Published."
            ) : (
              <>
                Published as{" "}
                <Link className="font-medium text-kumo-link hover:underline" href={versionUrl(repository, version)}>
                  version {String(version)}
                </Link>
                .
              </>
            )}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={check.state !== "passed"}
              onClick={() => publishDraft(repository, branch, commit)}
            >
              Publish
            </Button>
            <span className="text-kumo-subtle">
              {"The version title is the draft's name: "}
              {name}.
            </span>
          </div>
        )}
        {check.state !== "passed" && state !== "published" && (
          <p className="text-kumo-subtle">Publish is possible when the build passes.</p>
        )}
        {refused != null && <Banner variant="error" title="Publish refused" description={refused} />}
      </Part>
      <Part
        label="Commits"
        title={commits.length === 0 ? "Commits" : `${plural(commits.length, "commit", "commits")} to publish`}
        actions={
          <Link className="text-kumo-link hover:underline" href={commitsUrl(repository, branch)}>
            All commits
          </Link>
        }
      >
        {commits.length === 0 ? (
          <p className="text-kumo-subtle">Nothing new to publish.</p>
        ) : (
          <CommitList repository={repository} commits={commits} codeMode={bar.codeMode} />
        )}
      </Part>
      {bar.codeMode && (
        <section aria-label="Builds" className="flex flex-col gap-2">
          <Text variant="heading">Builds of {commit.slice(0, 7)}</Text>
          <JobsTable
            jobs={builds}
            empty={{ title: "No build yet", description: "A push to a draft starts a build." }}
          />
        </section>
      )}
      {bar.codeMode && (
        <section aria-label="Code diff" className="flex flex-col gap-2">
          <Text variant="heading">Code diff against main</Text>
          {main == null ? (
            <Empty title="main has no commit yet" description="Publish makes main." />
          ) : (
            <ArtifactsScope artifacts={artifacts}>
              <BranchDiff repository={repository} base={main} head={commit} />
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
export function Code({ bar, repository, location, artifacts }: CodeProps & StoryArtifacts) {
  return (
    <ProjectShell bar={bar} repository={repository} tab="code">
      <CodeBrowser repository={repository} location={artifactsLocation(location)} artifacts={artifacts} />
    </ProjectShell>
  );
}

/** The first line of a commit message, or a placeholder. */
const commitSubject = (message: string): string => message.split("\n")[0]?.trim() || "(no message)";

/** The rest of a commit message after its first line. */
const commitBody = (message: string): string => {
  const at = message.indexOf("\n");
  return at < 0 ? "" : message.slice(at + 1).trim();
};

/** The history of a draft, newest first: each change with its author and time. Code mode
 * also shows the short hash and the state of the build. The author of a commit of main is who
 * published it. A page has 30 commits. */
export function Commits({ bar, repository, name, branch, commits, offset, hasMore }: CommitsProps) {
  const newer = offset > 0 ? Math.max(0, offset - COMMITS_PER_PAGE) : null;
  const older = hasMore ? offset + COMMITS_PER_PAGE : null;
  const published = branch === "main";
  return (
    <Shell bar={bar}>
      <div className="flex flex-col gap-1">
        <Text variant="heading" size="lg" as="h1">
          {published ? `Published versions of ${repository}` : `History of ${name}`}
        </Text>
        {!published && <span className="font-mono text-sm text-kumo-subtle">{branch}</span>}
      </div>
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
                className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-kumo-tint"
              >
                <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                  <span className="font-medium text-kumo-strong">{commitSubject(commit.message)}</span>
                  <span className="text-sm text-kumo-subtle">
                    {commit.author} · <time dateTime={commit.time}>{shortTime(commit.time)}</time>
                  </span>
                </span>
                {bar.codeMode && (
                  <span className="shrink-0 font-mono text-sm text-kumo-subtle" title={commit.hash}>
                    {commit.hash.slice(0, 7)}
                  </span>
                )}
                {bar.codeMode && <CheckBadge check={commit.check} />}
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
              className="inline-flex min-h-8 items-center rounded-md border border-kumo-line px-3 text-sm font-medium text-kumo-strong hover:underline"
            >
              Newer
            </Link>
          )}
          {older != null && (
            <Link
              href={commitsUrl(repository, branch, older)}
              className="inline-flex min-h-8 items-center rounded-md border border-kumo-line px-3 text-sm font-medium text-kumo-strong hover:underline"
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
 * passed, and, with code mode on, the code diff against its parent. */
export function Commit({
  bar,
  repository,
  name,
  branch,
  commit,
  changes,
  behind,
  retryable,
  artifacts,
}: CommitProps & StoryArtifacts) {
  const body = commitBody(commit.message);
  const latest = newestJob(commit.jobs);
  return (
    <Shell bar={bar}>
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg" as="h1">
          {commitSubject(commit.message)}
        </Text>
        {bar.codeMode && <CheckBadge check={commit.check} />}
        <span className="ml-auto">
          <OpenVideo {...openVideoOf(commit.check, commit.videos[0]?.link)} />
        </span>
      </div>
      {commit.check.state === "building" && <ReloadWhileBuilding only={["commit", "changes", "behind", "retryable"]} />}
      {body !== "" && (
        <pre className="m-0 font-app text-[14px] leading-5 break-words whitespace-pre-wrap text-kumo-subtle">
          {body}
        </pre>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm text-kumo-subtle">
        {branch != null && branch !== "main" && (
          <>
            <span>{name ?? branch}</span>
            <span className="font-mono">{branch}</span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span>{commit.author}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={commit.time}>{shortTime(commit.time)}</time>
        {bar.codeMode && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono" title={commit.hash}>
              {commit.hash.slice(0, 7)}
            </span>
          </>
        )}
      </div>
      {behind != null && behind !== "" && <Banner variant="alert" title="Older aula" description={behind} />}
      {bar.codeMode &&
        (commit.check.state === "failed" || commit.check.state === "refused" || commit.check.state === "stopped") && (
          <pre className="overflow-x-auto rounded-lg border border-kumo-hairline p-4 text-xs">
            {commit.check.errors}
          </pre>
        )}
      <VideoChanges changes={changes} check={commit.check} codeMode={bar.codeMode} />
      {bar.codeMode && commit.jobs.length > 0 && (
        <section aria-label="Jobs" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Text variant="heading">Jobs</Text>
            {latest != null && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => retryJob(latest, "commit")}
                disabled={!retryable}
                title={retryable ? undefined : "A job of this commit is not ended."}
              >
                Retry
              </Button>
            )}
          </div>
          <ul className="flex flex-col gap-1">
            {commit.jobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-2">
                <Link className="underline" href={jobUrl(job.project, job.commit, job.kind, job.n)}>
                  {job.kind} {String(job.n)}
                </Link>
                <JobStateBadge state={job.state} />
                <Text variant="mono-secondary">{job.id}</Text>
                {job.error != null && job.error !== "" && <span className="text-kumo-subtle">{job.error}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {bar.codeMode && (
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

/** A job row of a plain list: a deployment row also names its draft from the version of main. */
type ListedJob = JobRow & { readonly draft?: string | null | undefined };

/** The plain table of jobs, newest first: state, project, draft, commit and time. A row opens the
 * page of its job. */
function JobsTable({
  jobs,
  empty,
}: {
  readonly jobs: readonly ListedJob[];
  readonly empty: { readonly title: string; readonly description: string };
}) {
  if (jobs.length === 0) return <Empty title={empty.title} description={empty.description} />;
  return (
    <Table>
      <Table.Header>
        <Table.Row>
          <Table.Head>State</Table.Head>
          <Table.Head>Project</Table.Head>
          <Table.Head>Draft</Table.Head>
          <Table.Head>Commit</Table.Head>
          <Table.Head>Time</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {jobs.map((job) => {
          const href = jobUrl(job.project, job.commit, job.kind, job.n);
          return (
            <Table.Row key={job.id} className="cursor-pointer hover:bg-kumo-tint" onClick={() => router.visit(href)}>
              <Table.Cell>
                <JobStateBadge state={job.state} />
              </Table.Cell>
              <Table.Cell>{job.project}</Table.Cell>
              <Table.Cell>{job.draft ?? job.branch}</Table.Cell>
              <Table.Cell>
                <Link href={href} onClick={(event) => event.stopPropagation()}>
                  <Text variant="mono-secondary">{job.commit.slice(0, 7)}</Text>
                </Link>
              </Table.Cell>
              <Table.Cell>{job.time}</Table.Cell>
            </Table.Row>
          );
        })}
      </Table.Body>
    </Table>
  );
}

/** The global page of the builds: every build job, newest first. */
export function Builds({ bar, builds }: BuildsProps) {
  return (
    <Shell bar={bar} tabs={<HomeTabs current="builds" />}>
      <Text variant="heading" size="lg">
        Builds
      </Text>
      <JobsTable jobs={builds} empty={{ title: "No build yet", description: "A push to a draft starts a build." }} />
    </Shell>
  );
}

/** The page of the builds of one repository. */
export function RepositoryBuilds({ bar, repository, builds }: RepositoryBuildsProps) {
  return (
    <ProjectShell bar={bar} repository={repository} tab="builds">
      <Text variant="heading" size="lg">
        Builds of {repository}
      </Text>
      <JobsTable jobs={builds} empty={{ title: "No build yet", description: "A push to a draft starts a build." }} />
    </ProjectShell>
  );
}

/** The global page of the deployments: the build jobs of main (one for each publish), newest
 * first. */
export function Deployments({ bar, deployments }: DeploymentsProps): ReactNode {
  return (
    <Shell bar={bar} tabs={<HomeTabs current="deployments" />}>
      <Text variant="heading" size="lg">
        Deployments
      </Text>
      <JobsTable
        jobs={deployments}
        empty={{ title: "No deployment yet", description: "Publish a draft to make a deployment." }}
      />
    </Shell>
  );
}

/** The page of the deployments of one repository. */
export function RepositoryDeployments({ bar, repository, deployments }: RepositoryDeploymentsProps) {
  return (
    <ProjectShell bar={bar} repository={repository} tab="deployments">
      <Text variant="heading" size="lg">
        Deployments of {repository}
      </Text>
      <JobsTable
        jobs={deployments}
        empty={{ title: "No deployment yet", description: "Publish a draft to make a deployment." }}
      />
    </ProjectShell>
  );
}

/** The page of one job: its kind, state, steps and times, the failed step and its errors, its
 * video links and its version. */
export function Job({ bar, job, retryable }: JobProps) {
  return (
    <Shell bar={bar} actions={retryable ? [{ label: "Retry build", onSelect: () => retryJob(job, "job") }] : []}>
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg">
          {job.kind} <span className="font-mono text-[16px]">{job.commit.slice(0, 7)}</span>{" "}
          <span className="font-mono text-[16px]">#{String(job.n)}</span>
        </Text>
        <JobStateBadge state={job.state} />
        <Button
          variant="secondary"
          className="ml-auto"
          onClick={() => retryJob(job, "job")}
          disabled={!retryable}
          title={retryable ? undefined : "A job of this commit is not ended."}
        >
          Retry
        </Button>
      </div>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5">
        <dt className="text-kumo-subtle">Project</dt>
        <dd>
          <Link href={repositoryUrl(job.project)}>{job.project}</Link>
        </dd>
        <dt className="text-kumo-subtle">Draft</dt>
        <dd>
          <Link href={branchUrl(job.project, job.branch)}>{job.branch}</Link>
        </dd>
        <dt className="text-kumo-subtle">Commit</dt>
        <dd>
          <Text variant="mono-secondary">{job.commit}</Text>
        </dd>
        <dt className="text-kumo-subtle">Job</dt>
        <dd>
          <Text variant="mono-secondary">{job.id}</Text>
        </dd>
        <dt className="text-kumo-subtle">Started</dt>
        <dd>{job.time}</dd>
        {job.endedTime != null && (
          <>
            <dt className="text-kumo-subtle">Ended</dt>
            <dd>{job.endedTime}</dd>
          </>
        )}
        {job.step != null && (
          <>
            <dt className="text-kumo-subtle">
              {job.state === "accepted" || job.state === "queued" || job.state === "running" ? "Step" : "Failed step"}
            </dt>
            <dd>{job.step}</dd>
          </>
        )}
        {job.version != null && (
          <>
            <dt className="text-kumo-subtle">Version</dt>
            <dd>
              <Link href={versionUrl(job.project, job.version)}>Version {String(job.version)}</Link>
            </dd>
          </>
        )}
      </dl>
      {job.steps != null && job.steps.length > 0 && (
        <section aria-label="Steps" className="flex flex-col gap-2">
          <Text variant="heading">Steps</Text>
          <ul className="flex flex-col gap-1">
            {job.steps.map((step, at) => (
              <li key={`${step.step}-${String(at)}`} className="flex gap-2">
                <span>{step.step}</span>
                <span className="text-kumo-subtle">{String(Math.round(step.ms / 1000))} s</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {job.errors != null && (
        <pre className="overflow-x-auto rounded-lg border border-kumo-hairline p-4 text-xs">{job.errors}</pre>
      )}
      {job.videos.length > 0 && (
        <section aria-label="Videos" className="flex flex-col gap-2">
          <Text variant="heading">Videos</Text>
          <ul className="flex flex-col gap-1">
            {job.videos.map((video) => (
              <li key={video.video}>
                <Link className="underline" href={video.link}>
                  {video.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(job.state === "accepted" || job.state === "queued" || job.state === "running") && (
        <p className="text-kumo-subtle">The job is not ended.</p>
      )}
    </Shell>
  );
}

/** The page of a video link: the app's top bar, then the video in a frame of the media origin.
 * The address bar keeps the app's URL. */
export function Video({ bar, title, frame }: VideoProps) {
  const { url } = usePage();
  return (
    <div className={`flex h-dvh flex-col ${PAGE}`}>
      <TopBar
        full
        data={bar}
        onNavigate={visit}
        onSignOut={signOut}
        onCodeModeChange={(on) => changeCodeMode(on, url)}
      />
      <main className="min-h-0 flex-1">
        <VideoFrame title={title} src={frame} full />
      </main>
    </div>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A date of a version (ISO 8601, UTC) as `19 Dec 2026`. */
const versionDate = (date: string): string =>
  `${String(Number(date.slice(8, 10)))} ${MONTHS[Number(date.slice(5, 7)) - 1] ?? ""} ${date.slice(0, 4)}`;

/** The History tab: the versions of main, newest first. Each opens what it changed. */
export function History({ bar, repository, versions }: HistoryProps) {
  return (
    <ProjectShell bar={bar} repository={repository} tab="history">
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
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-kumo-tint"
              >
                <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                  <span className="font-medium text-kumo-strong">
                    Version {String(version.number)} · {version.title}
                  </span>
                  <span className="text-sm text-kumo-subtle">
                    {version.publishedBy} published it ·{" "}
                    <time dateTime={version.date}>{versionDate(version.date)}</time>
                  </span>
                  {version.summary != null && <span className="text-sm text-kumo-default">{version.summary}</span>}
                </span>
                {bar.codeMode && (
                  <span className="shrink-0 font-mono text-sm text-kumo-subtle" title={version.commit}>
                    {version.commit.slice(0, 7)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </ProjectShell>
  );
}

/** The page of one version, in the order of a review: the version, its videos, what it changed
 * (its draft, the commits that it squashed, and the changes of its videos), then, with code
 * mode on, its commits and the code diff against the version before it. */
export function Version({
  bar,
  repository,
  version,
  check,
  videos,
  changes,
  artifacts,
}: VersionProps & StoryArtifacts) {
  return (
    <Shell bar={bar}>
      <div className="flex flex-col gap-2">
        <Text variant="heading" size="lg" as="h1">
          Version {String(version.number)} · {version.title}
        </Text>
        <p className={`flex flex-wrap items-center gap-2 ${SMALL}`}>
          <span>{version.publishedBy} published it</span>
          <span aria-hidden="true">·</span>
          <time dateTime={version.date}>{versionDate(version.date)}</time>
        </p>
      </div>
      <Part label="Videos" title={check.state === "passed" ? plural(videos.length, "video", "videos") : "Videos"}>
        {check.state !== "passed" ? (
          <div className="flex flex-wrap items-center gap-3">
            <CheckBadge check={check} />
            <span className="text-kumo-subtle">The videos show when the build passes.</span>
          </div>
        ) : videos.length === 0 ? (
          <p className="text-kumo-subtle">This version has no video.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {videos.map((video) => (
              <li key={video.video}>
                <Link className="font-medium text-kumo-link hover:underline" href={video.link}>
                  {video.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Part>
      <Part label="What changed" title="What changed">
        <p>
          From the draft{" "}
          <Link className="font-medium text-kumo-link hover:underline" href={branchUrl(repository, version.draft)}>
            {version.draft}
          </Link>
          , {plural(version.squashed.length, "commit", "commits")}:
        </p>
        <CommitList repository={repository} commits={version.squashed} codeMode={bar.codeMode} />
      </Part>
      <VideoChanges
        changes={changes}
        check={check}
        codeMode={bar.codeMode}
        base={version.number === 1 ? "nothing" : `version ${String(version.number - 1)}`}
      />
      {bar.codeMode && (
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5">
          <dt className="text-kumo-subtle">aula</dt>
          <dd>{version.aula}</dd>
          <dt className="text-kumo-subtle">Commit</dt>
          <dd className="font-mono">{version.commit}</dd>
          <dt className="text-kumo-subtle">Source</dt>
          <dd className="font-mono">
            <Link href={commitUrl(repository, version.source)}>{version.source}</Link>
          </dd>
        </dl>
      )}
      {bar.codeMode && version.number > 1 && (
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

/** An error answer of the web app: the shell, the top bar, the HTTP status and the message. */
export function Error({ bar, status, message }: ErrorProps) {
  return (
    <Shell bar={bar}>
      <Text variant="heading" size="lg" as="h1">
        Error {String(status)}
      </Text>
      <p className="text-lg leading-6 text-kumo-subtle">{message}</p>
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

/** The page of the diff of one video of a draft or of a version. */
export function VideoDiff({ bar, video, changes, check, from, base }: VideoDiffProps) {
  return (
    <Shell bar={bar}>
      <div className="flex flex-col gap-2">
        <VideoDiffHead video={video} />
        <p className={SMALL}>
          {from.label}{" "}
          <Link className="font-medium text-kumo-link hover:underline" href={from.href}>
            {from.name}
          </Link>
        </p>
      </div>
      {check.state !== "passed" ? (
        <p className="text-kumo-subtle">The changes show when the build passes.</p>
      ) : (
        <section aria-label="Changes" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Text variant="heading">Changes from {base}</Text>
            <p>{videoChangesLine(video)}</p>
            {changes.many && changes.aula != null && (
              <p className="text-kumo-subtle">
                Built with aula {changes.aula.to}, was {changes.aula.from}.
              </p>
            )}
          </div>
          <VideoChapterChanges video={video} codeMode={bar.codeMode} many={changes.many} />
        </section>
      )}
    </Shell>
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
  Deployments,
  RepositoryDeployments,
  Job,
  History,
  Version,
  Video,
  VideoDiff,
  Error,
};
