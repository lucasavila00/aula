// The pages of the web app: each shows the props that its route of the server gives
// (src/web.ts). The home page shows each project as one panel, with one row for each playlist, and
// its button New project opens the dialog that creates a project. The page of a project has tabs
// for its published videos, its drafts, its history (the versions of main) and its settings, and its
// code and builds with code mode on. A video opens at its published link, in the player of its aula version. The git views of a draft and
// of the code page are Cloudflare's Kumo block (kumo/artifacts/, copied in by
// `npx @cloudflare/kumo add Artifacts`) and the hooks of @cloudflare/artifacts, which read the
// server at /api/artifacts/. The playlist of videos is `Playlist` of aula-ui
// (#2155), at its small size. Each card shows the thumbnail that the build stored.
//
// Each move between pages of the app is an Inertia visit (#2246), through the `inertia` capability
// of the bag (capabilities.ts) that each page gets as its `capabilities` prop and passes down: a
// `Link` of aula-inertia, `navigate` (the `onNavigate` of the top bar, the `onPlay` of the
// playlist, a click on a table row), and the actions of `cloudApp` (`useAction`, or
// `capabilities.inertia.post`). Only a move out of the app (sign in, sign out) loads a document.
import type { Capabilities } from "@beff/diy";
import {
  Badge,
  Banner,
  Button,
  Collapsible,
  DropdownMenu,
  Empty,
  LayerCard,
  Link,
  LinkButton,
  Loader,
  Select,
  Table,
  Tabs,
  Text,
} from "@cloudflare/kumo";
import { MODE_FRAME } from "aula-engine/contract";
import { ArtifactsProvider, useArtifactsLoaders, useCommitDiff, useCompareCommits } from "@cloudflare/artifacts/react";
import { usePage } from "@inertiajs/react";
import { CaretDownIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { Link as LinkOf } from "aula-inertia";
import { Link as InertiaLink, navigate, useAction } from "aula-inertia/react";
import { useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { cloudApp, type CloudDecl } from "./app.ts";
import { appArtifactsUrl } from "./artifacts.ts";
import { ARTIFACTS_API } from "./generated/contract.ts";
import type {
  ActivityProps,
  ActivityRow,
  AuthorizeProps,
  BranchProps,
  BranchesProps,
  BuildsProps,
  CodeLocation,
  CodeProps,
  CommitProps,
  CommitsProps,
  ErrorProps,
  HistoryProps,
  Level,
  PeopleProps,
  PersonRow,
  PlaylistProps,
  ProjectHead as ProjectHeadData,
  TabVideos,
  BuildProps,
  BuildRow,
  ProjectBuildsProps,
  ProjectProps,
  ProjectSettingsProps,
  Squashed,
  TopBarData,
  VersionProps,
  VideoDiffProps,
  VideoProps,
  WatchProps,
  WelcomeProps,
  ListedHomeProps,
  PageHead as PageHeadData,
  ListedPlaylistProps,
  ListedProjectProps,
  VideosProps,
} from "./generated/contract.ts";
import {
  actorOf,
  codeUrl,
  dayName,
  dayTime,
  hour,
  isActive,
  plural,
  shortTime,
  videoChangesLine,
} from "./page-texts.ts";
import { Annotations } from "./annotations.tsx";
import { BuildReport } from "./build-report.tsx";
import { DoneBy, Person } from "./done-by.tsx";
import { BuildsList, BuildTime, QueueAndBuilds } from "./builds-table.tsx";
import { DraftBadge } from "./draft-badge.tsx";
import { TopBar } from "./top-bar.tsx";
import {
  ArtifactsLayout,
  ArtifactsDiffBrowser,
  type ArtifactsProps,
  type ArtifactsRepoLocation,
} from "./kumo/artifacts/artifacts.tsx";
import { ArtifactsProvider as ArtifactsBlockProvider } from "./kumo/artifacts/artifacts-context.tsx";
import { ArtifactsRepoBrowser } from "./kumo/artifacts/artifacts-repo-browser.tsx";
import type {
  AppearanceCapability,
  CalendarCapability,
  CloudInertiaCapability,
  CloudShellCapability,
  HttpCapability,
} from "./capabilities.ts";
import { ArchivedBadge } from "./archived-badge.tsx";
import { ConnectDialog, ConnectSteps, FirstVideo } from "./agent-steps.tsx";
import { changesHeading, versionName, VideoChapterChanges, VideoChanges } from "./changes.tsx";
import { DeletedVideoComments, VideoComments } from "./comments.tsx";
import { useWayBack } from "./way-back.tsx";
import { DraftComments, DraftCommentsLine } from "./draft-comments.tsx";
import { InfoMenu } from "./info-menu.tsx";
import { follow, pageLink, visitHref } from "./links.ts";
import { NewProjectDialog } from "./new-project-dialog.tsx";
import { Icon } from "aula-ui/icon";
import { PageHeader } from "aula-ui/page-header";
import { PageControls } from "./page-controls.tsx";
import { PlaylistPage } from "aula-ui/playlist-page";
import { FactsLine } from "./facts-line.tsx";
import { Errors } from "./errors.tsx";
import { BranchRef, BuildState, CommitRef, stateText, WarningCount } from "./git-parts.tsx";
import { RowsPart } from "./part.tsx";
import { AskAgentButton } from "./prompt-dialog.tsx";
import { buildPrompt } from "./prompts.ts";
import { clockOf } from "./clock.ts";
import { NewCommentDialog } from "./new-comment-dialog.tsx";
import { NewThreadDialog } from "./new-thread-dialog.tsx";
import { useField } from "./reason-dialog.tsx";
import { onPlayer, PLAYER_FRAME, type PlayerHeard, sendMode } from "./player-messages.ts";
import { PLAYLIST_STRINGS, PlaylistRows, ProjectBox, ProjectCounts, ProjectPanel } from "./project.tsx";
import { SettingsSections } from "./project-settings.tsx";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";
import { RenameDialog } from "./rename-dialog.tsx";
import { ListedRows, listedVideo } from "./listed.tsx";
import { PageHead } from "./page-head.tsx";
import { Share } from "./share.tsx";
import { VISIBILITY } from "./visibility.ts";
import { CodeId, VideoList } from "./videos.tsx";

/** The namespace of the git views, as the server names it. */
const NAMESPACE = "default";

/** The look of every page of the app: the mockup's 14 px/20 px text on Kumo's light tokens. */
const PAGE = "font-app text-[14px] leading-5 text-kumo-default";
/** The focus ring of every control of a page: 2 px, 2 px out, in the brand colour. */
const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";
/** A list of names and values, with a long id that breaks at the edge of the screen. */
const FACTS = "grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5 wrap-anywhere";
/** The focus ring of a link in a box that cuts what is out of it (the row of tabs, a list with round
 * corners): the ring is inside the link. */
const FOCUS_INSIDE = "focus-visible:-outline-offset-2";
/** The shell of the pages: one column of 1360 px with the gutter of the mockup. */
const SHELL = "mx-auto flex max-w-[1360px] flex-col gap-6 px-10 pt-8 pb-16 upto640:gap-4 upto640:px-4 upto640:pt-5";
/** The main link of a row: a click on the row opens it. The other links of the row are above it (`relative`). */
const WHOLE_ROW =
  "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-solid focus-visible:after:outline-kumo-brand";
/** The box of the steps to connect an agent. */
const STEPS = "max-w-[720px] p-6 upto640:p-4";

/** The button that opens the first video of a commit. It is there when the build passed. */
function OpenVideo({
  capabilities,
  href,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly href: string;
}) {
  return (
    <LinkButton variant="primary" size="sm" href={href} onClick={(event) => follow(capabilities, event, href)}>
      Open video
    </LinkButton>
  );
}

/** Whether a build ended and did not pass. */
const isBroken = (build: Pick<BuildRow, "state">): boolean => !isActive(build) && build.state !== "passed";

/** Signs the viewer out: ends the session in the app and at the issuer. */
const signOut = (capabilities: Capabilities<CloudInertiaCapability>): void => {
  void capabilities.inertia.post("/actions/sign-out", {});
};

/** Turns code mode on or off for the signed-in person. The server saves it and sends the
 * browser back to the page `back` (303): Inertia loads its new props and keeps the open menu. */
const changeCodeMode = (capabilities: Capabilities<CloudInertiaCapability>, codeMode: boolean, back: string): void => {
  void capabilities.inertia.post(
    "/actions/code-mode",
    { codeMode, back },
    { preserveState: true, preserveScroll: true },
  );
};

/** Shows the archived projects to an admin, or hides them, as `changeCodeMode` does. */
const showArchived = (capabilities: Capabilities<CloudInertiaCapability>, shown: boolean, back: string): void => {
  void capabilities.inertia.post(
    "/actions/archived-projects",
    { showArchived: shown, back },
    { preserveState: true, preserveScroll: true },
  );
};

/** One tab. With a link it is a page; without one it is a state of the page (ADR 48). */
type TabItem<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly link?: LinkOf<CloudDecl> | null | undefined;
  /** A number after the label. On a link, a screen reader reads `name` in the place of the two. */
  readonly counter?: { readonly count: number; readonly name: string } | null | undefined;
};

/** Scrolls a row of tabs that is wider than the screen to its current tab. A ref callback: it runs
 * when the page opens. */
const showCurrentTab = (row: HTMLElement | null | undefined): void => {
  const current = row?.querySelector<HTMLElement>("[aria-selected=true]");
  const list = current?.parentElement;
  if (list == null || current == null) return;
  list.scrollTo({ left: current.offsetLeft + current.offsetWidth - list.clientWidth });
};

/** The row of tabs of a page, under its head. */
function PageTabs<Id extends string>({
  capabilities,
  label,
  current,
  tabs,
  onTab,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly label: string;
  readonly current: Id;
  readonly tabs: readonly TabItem<Id>[];
  readonly onTab?: ((id: Id) => void) | null | undefined;
}) {
  return (
    <div ref={showCurrentTab}>
      <Tabs
        variant="underline"
        aria-label={label}
        value={current}
        onValueChange={(value) => {
          const tab = tabs.find(({ id }) => id === value);
          if (tab != null) onTab?.(tab.id);
        }}
        listClassName="h-10 gap-1 border-kumo-line pb-0"
        // Above the tab: the background of a tab under the mouse must not hide the line.
        indicatorClassName="z-3 pointer-events-none"
        tabs={tabs.map(({ id, label: text, link, counter }) => ({
          value: id,
          label:
            counter == null ? (
              text
            ) : (
              <span className="flex items-center gap-2">
                {text}
                <Badge variant="outline">{counter.count}</Badge>
              </span>
            ),
          className: `px-3 py-0 text-[14px] leading-5 font-medium text-kumo-subtle aria-selected:text-kumo-strong ${FOCUS_INSIDE}`,
          ...(link == null
            ? {}
            : {
                nativeButton: false,
                render: (
                  <InertiaLink
                    capabilities={capabilities}
                    {...link}
                    {...(counter == null ? {} : { "aria-label": counter.name })}
                  />
                ),
              }),
        }))}
      />
    </div>
  );
}

type HomeTab = "projects" | "activity" | "people" | "builds";

/** The tabs of the home pages: Projects, Activity and People, then Builds with code mode on. */
function HomeTabs({
  capabilities,
  codeMode,
  current,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly current: HomeTab;
}) {
  const tabs: TabItem<HomeTab>[] = [
    { id: "projects", link: { to: "/" }, label: "Projects" },
    { id: "activity", link: { to: "/activity" }, label: "Activity" },
    { id: "people", link: { to: "/people" }, label: "People" },
  ];
  const codeTabs: TabItem<HomeTab>[] = [{ id: "builds", link: { to: "/builds" }, label: "Builds" }];
  // The tab of this page stays when a person turns code mode off on it.
  tabs.push(...codeTabs.filter(({ id }) => codeMode || id === current));
  return <PageTabs capabilities={capabilities} label="Home tabs" current={current} tabs={tabs} />;
}

type ProjectTab = "videos" | "code" | "branches" | "builds" | "history" | "settings";

/** A page of the app: the top bar, then the page on its grey background. */
function Shell({
  capabilities,
  bar,
  head,
  children,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly bar: TopBarData;
  readonly head: PageHeadData;
  readonly children: ReactNode;
}) {
  const { url } = usePage();
  return (
    <div className="min-h-dvh bg-page-canvas">
      <PageHead head={head} />
      <TopBar
        capabilities={capabilities}
        data={bar}
        onNavigate={(href) => visitHref(capabilities, href)}
        onSignOut={() => signOut(capabilities)}
        onCodeModeChange={(on) => changeCodeMode(capabilities, on, url)}
        onShowArchivedChange={(on) => showArchived(capabilities, on, url)}
        onCopy={(text) => capabilities.clipboard.writeText(text)}
      />
      <main className={`app-page ${PAGE} ${SHELL} ${FOCUS}`}>{children}</main>
    </div>
  );
}

/** A tab of a project: the name of the project with its counts, its tabs (Videos, Drafts, History,
 * then Code and Builds with code mode on, then Settings), then the content of the tab. */
function ProjectShell({
  capabilities,
  bar,
  head,
  project: { address, name, visibility, archived, share, counts, openDrafts },
  tab,
  children,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly bar: TopBarData;
  readonly head: PageHeadData;
  readonly project: ProjectHeadData;
  readonly tab: ProjectTab;
  readonly children: ReactNode;
}) {
  const params = { address };
  const tabs: TabItem<ProjectTab>[] = [
    { id: "videos", link: { to: "/projects/{address}", params }, label: "Videos" },
    {
      id: "branches",
      link: { to: "/projects/{address}/drafts", params },
      label: "Drafts",
      counter: { count: openDrafts, name: `Drafts, ${String(openDrafts)} open` },
    },
    { id: "history", link: { to: "/projects/{address}/history", params }, label: "History" },
  ];
  const codeTabs: TabItem<ProjectTab>[] = [
    { id: "code", link: { to: "/projects/{address}/tree", params }, label: "Code" },
    { id: "builds", link: { to: "/projects/{address}/builds", params }, label: "Builds" },
  ];
  // The tab of this page stays when a person turns code mode off on it.
  tabs.push(...codeTabs.filter(({ id }) => bar.codeMode || id === tab));
  // Nobody changes an archived project.
  if (!bar.archived)
    tabs.push({ id: "settings", link: { to: "/projects/{address}/settings", params }, label: "Settings" });
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader
        type={
          <>
            Project
            {bar.archived ? (
              // Nobody watches it with no sign-in, whatever its visibility was.
              <ArchivedBadge />
            ) : (
              visibility !== "private" && <Badge variant="outline">{VISIBILITY[visibility]}</Badge>
            )}
          </>
        }
        title={name}
        below={<ProjectCounts codeMode={bar.codeMode} address={address} counts={counts} archived={archived} />}
      >
        {share == null ? null : <Share title={name} share={share} large />}
      </PageHeader>
      <PageTabs capabilities={capabilities} label="Project tabs" current={tab} tabs={tabs} />
      {children}
    </Shell>
  );
}

/** A video in the player of its aula version, in a frame of the media origin. The name of the frame gives the
 * player the mode of the page before its first paint. The mode can change before the player listens, so a frame
 * that loaded gets it again. */
function VideoFrame({
  capabilities,
  title,
  src,
  full,
  heard,
}: {
  capabilities: Capabilities<AppearanceCapability>;
  title: string;
  src: string;
  full?: boolean | null | undefined;
  /** What the page does with the messages of the player. */
  heard?: PlayerHeard | null | undefined;
}) {
  const { subscribe, mode } = capabilities.appearance;
  return (
    <iframe
      {...{ [PLAYER_FRAME]: "" }}
      ref={(frame) => (frame == null || heard == null ? undefined : onPlayer(frame, heard))}
      name={MODE_FRAME + useSyncExternalStore(subscribe, mode)}
      title={title}
      src={src}
      onLoad={(event) => sendMode(event.currentTarget, mode())}
      // The frame is on the media origin: `*`, as the default allowlist is the origin of the link.
      allow="autoplay *; fullscreen *; screen-wake-lock *"
      className={full ? "block h-full w-full border-0" : "w-full rounded-lg border border-kumo-hairline"}
      {...(full ? {} : { style: { height: 480 } })}
    />
  );
}

/** The home page: its title with the buttons Connect your agent and New project, then a panel for each
 * project. With no project, it says what a project is, with New project below that sentence, and then
 * shows the steps to connect. */
export function Videos({
  capabilities,
  bar,
  head,
  app,
  connector,
  projects,
}: VideosProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const [creating, setCreating] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const button = (
    <Button variant="primary" size="lg" onClick={() => setCreating(true)}>
      New project
    </Button>
  );
  const tabs = <HomeTabs capabilities={capabilities} codeMode={bar.codeMode} current="projects" />;
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      {projects.length === 0 ? (
        <>
          <PageHeader title="Projects" />
          {tabs}
          <div className="flex flex-col items-start gap-6">
            <p className="m-0 text-[17px] leading-6">A project keeps related videos together in playlists.</p>
            {button}
          </div>
          <LayerCard className={STEPS}>
            <ConnectSteps capabilities={capabilities} connector={connector} />
          </LayerCard>
        </>
      ) : (
        <>
          <PageHeader title="Projects" stacked>
            <div className="flex gap-2">
              <Button variant="secondary" size="lg" onClick={() => setConnecting(true)}>
                Connect your agent
              </Button>
              {button}
            </div>
          </PageHeader>
          {tabs}
          <ul className="flex flex-col gap-6 upto640:gap-4">
            {projects.map((project) => (
              <li key={project.address} aria-label={`Project ${project.name}`}>
                <ProjectPanel capabilities={capabilities} codeMode={bar.codeMode} {...project} />
              </li>
            ))}
          </ul>
          <ConnectDialog
            capabilities={capabilities}
            connector={connector}
            open={connecting}
            onOpenChange={setConnecting}
          />
        </>
      )}
      <NewProjectDialog capabilities={capabilities} app={app} open={creating} onOpenChange={setCreating} />
    </Shell>
  );
}

/** The home page of a person with no sign-in, when a listed project has a published video: these projects. */
export function ListedHome({
  capabilities,
  bar,
  head,
  projects,
}: ListedHomeProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Projects" />
      <ul className="flex flex-col gap-6 upto640:gap-4">
        {projects.items.map((project) => (
          <li key={project.address} aria-label={`Project ${project.name}`}>
            <ProjectBox capabilities={capabilities} codeMode={false} project={project}>
              <ListedRows capabilities={capabilities} project={project} headingLevel={3} />
            </ProjectBox>
          </li>
        ))}
      </ul>
      <PageControls
        page={projects}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/actions/projects/show",
            { cursor },
            { only: ["projects"], preserveState: true },
          )
        }
      />
    </Shell>
  );
}

/** The home page of a person with no sign-in, when no listed project has a published video: what aula-cloud is, and
 * Sign in. */
export function Welcome({ signIn }: WelcomeProps) {
  return (
    <main
      className={`flex min-h-dvh flex-col items-center justify-center bg-page-canvas px-6 py-10 text-center ${PAGE} ${FOCUS}`}
    >
      {/* The box of the mark has empty space above the ink: with it, the block is too low. */}
      <Icon name="aula" className="-mt-6 size-24 upto640:-mt-5 upto640:size-20" />
      <h1 className="m-0 mt-4 text-[40px] leading-12 font-bold tracking-tight upto640:text-[32px] upto640:leading-10">
        aula-cloud
      </h1>
      <p className="m-0 mt-3 max-w-[340px] text-[18px] leading-7 text-balance text-kumo-subtle">
        Narrated videos for your team. Sign in to watch and make them.
      </p>
      <LinkButton variant="primary" size="lg" className="mt-8 h-12 px-8 text-[16px] font-semibold" href={signIn}>
        Sign in
      </LinkButton>
    </main>
  );
}

/** The Videos tab of a project: its playlists, or the steps to a first video. */
export function Project({
  capabilities,
  bar,
  head,
  project,
  connector,
  kind,
  series,
  comments,
  closed,
}: ProjectProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { address, name } = project;
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="videos">
      {series.length === 0 && bar.archived ? (
        <Empty title="No video" />
      ) : series.length === 0 ? (
        <LayerCard className={STEPS}>
          <FirstVideo capabilities={capabilities} name={name} connector={connector} />
        </LayerCard>
      ) : (
        <LayerCard>
          <PlaylistRows
            capabilities={capabilities}
            codeMode={bar.codeMode}
            address={address}
            name={name}
            kind={kind}
            series={series}
            archived={project.archived}
            headingLevel={2}
          />
        </LayerCard>
      )}
      <DeletedVideoComments
        capabilities={capabilities}
        codeMode={bar.codeMode}
        address={address}
        archived={bar.archived}
        comments={comments}
        closed={closed}
      />
    </ProjectShell>
  );
}

/** The Drafts tab: every draft of the project, newest first, with the person of its newest commit. A row opens the
 * draft page. Code mode adds the branch of each draft. */
export function Branches({
  capabilities,
  bar,
  head,
  project,
  branches,
}: BranchesProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { address } = project;
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="branches">
      {branches.length === 0 ? (
        <Empty
          title="No draft yet"
          {...(bar.archived ? {} : { description: "An agent pushes its work to a draft." })}
        />
      ) : (
        <LayerCard>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.Head className="upto640:w-full">Draft</Table.Head>
                {bar.codeMode && <Table.Head className="upto640:hidden">Branch</Table.Head>}
                <Table.Head className="upto640:hidden">Author</Table.Head>
                <Table.Head>Updated</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {branches.map((draft) => {
                const link = {
                  to: "/projects/{address}/drafts/{...branch}",
                  params: { address, branch: draft.branch },
                } as const;
                return (
                  <Table.Row
                    key={draft.branch}
                    className="cursor-pointer hover:bg-kumo-tint"
                    onClick={() => navigate(capabilities, link)}
                  >
                    <Table.Cell>
                      <span className="flex min-w-0 flex-col">
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <InertiaLink
                            capabilities={capabilities}
                            {...link}
                            className="font-medium text-kumo-strong"
                            onClick={(event) => event.stopPropagation()}
                          >
                            {draft.name}
                          </InertiaLink>
                          <DraftBadge state={draft.state} />
                          {draft.state === "open" && draft.check?.state !== "passed" && (
                            <BuildState
                              capabilities={capabilities}
                              address={address}
                              build={draft.check}
                              place={bar.codeMode ? draft.check?.place : null}
                              link={bar.codeMode}
                            />
                          )}
                        </span>
                        <span className="hidden text-kumo-subtle upto640:flex upto640:w-0 upto640:min-w-full">
                          <Person email={draft.author} />
                        </span>
                        {bar.codeMode && (
                          <span className="mt-1 hidden upto640:flex upto640:w-0 upto640:min-w-full">
                            <BranchRef capabilities={capabilities} address={address} branch={draft.branch} />
                          </span>
                        )}
                      </span>
                    </Table.Cell>
                    {bar.codeMode && (
                      <Table.Cell className="upto640:hidden">
                        <BranchRef capabilities={capabilities} address={address} branch={draft.branch} />
                      </Table.Cell>
                    )}
                    <Table.Cell className="upto640:hidden">
                      <span className="flex max-w-60">
                        <Person email={draft.author} />
                      </span>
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
        </LayerCard>
      )}
      {branches.some((branch) => branch.check != null && isActive(branch.check)) && <ReloadWhileBuilding />}
    </ProjectShell>
  );
}

/** Compare the exact trees of the reviewed pair. */
function BranchDiff({ address, base, head }: { address: string; base: string; head: string }) {
  const compare = useCompareCommits({ repo: address, base, head });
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

/** Why Retry is disabled. The build that runs can be a newer one than the build of the page. */
const RETRY_LATER = "A build of this commit is not finished yet.";

/** The button Retry: a new build of the commit, or its first one. It shows the page `back`, or the page of the new
 * build, while the build runs. */
function RetryButton({
  capabilities,
  address,
  commit,
  back,
  retryable,
  size,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly commit: string;
  readonly back?: string | null | undefined;
  readonly retryable: boolean;
  readonly size?: "sm" | null | undefined;
}) {
  const retry = useAction(capabilities, "/actions/build/retry");
  return (
    <Button
      variant="secondary"
      {...(size == null ? {} : { size })}
      onClick={() => void retry.submit({ address, commit, back })}
      loading={retry.pending}
      disabled={!retryable}
      title={retryable ? undefined : RETRY_LATER}
    >
      Retry
    </Button>
  );
}

/** The color of the title and of the icon of a `StateBanner`. */
const TONE_COLOR = { error: "text-kumo-danger", alert: "text-kumo-warning", default: "text-kumo-info" } as const;

/** The banner of the state of a build, on the page of a draft, of a version and of a build. `building`: the build
 * waits or runs, and the icon is a spinner. */
function StateBanner({
  tone,
  building,
  action,
  children,
}: {
  readonly tone: "error" | "alert" | "default";
  readonly building?: boolean | null | undefined;
  readonly action?: ReactNode | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Banner
      role="status"
      variant={tone}
      className="text-[14px] leading-5 text-kumo-default"
      icon={
        building === true ? (
          <span aria-hidden="true" className={`mt-0.5 block shrink-0 ${TONE_COLOR[tone]}`}>
            <Loader size="sm" />
          </span>
        ) : (
          <WarningCircleIcon size={16} aria-hidden="true" className={`mt-0.5 shrink-0 ${TONE_COLOR[tone]}`} />
        )
      }
      description={<span>{children}</span>}
      action={action}
    />
  );
}

/** The banner of a draft or of a version whose commit has no build, with Retry when the commit can get one. */
function NoBuildBanner({
  capabilities,
  title,
  address,
  commit,
  retryable,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly title: string;
  readonly address: string;
  readonly commit: string;
  readonly retryable: boolean;
  readonly children?: ReactNode | null | undefined;
}) {
  const { url } = usePage();
  return (
    <StateBanner
      tone="default"
      action={
        retryable && (
          <RetryButton capabilities={capabilities} address={address} commit={commit} back={url} retryable size="sm" />
        )
      }
    >
      <span className={`font-medium ${TONE_COLOR.default}`}>{title}</span>.{children}
    </StateBanner>
  );
}

/** The newest build of a list: the one with the greatest number. */
const newestBuild = (builds: readonly BuildRow[]): BuildRow | null | undefined =>
  builds.reduce<BuildRow | null | undefined>(
    (newest, build) => (newest == null || build.n > newest.n ? build : newest),
    null,
  );

/** The commits of a draft or of a version in code mode: one disclosure row with the number of
 * commits and All commits, and under it each commit hash and subject. A subject links to its commit
 * page. */
function CommitsRow({
  capabilities,
  address,
  branch,
  title,
  commits,
  startOpen,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  address: string;
  branch: string;
  title: string;
  commits: readonly Squashed[];
  startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <LayerCard render={<section aria-label="Commits" />}>
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        <div className="flex min-h-11 items-center gap-2 px-4">
          <Collapsible.DefaultTrigger className="min-h-7">{title}</Collapsible.DefaultTrigger>
          <Link
            variant="plain"
            className="ml-auto"
            render={
              <InertiaLink
                capabilities={capabilities}
                to="/projects/{address}/commits/{...branch}"
                params={{ address, branch }}
              />
            }
          >
            All commits
          </Link>
        </div>
        <Collapsible.Panel>
          {commits.length === 0 ? (
            <p className="border-t border-kumo-hairline px-4 py-3 text-kumo-subtle">Nothing new to publish.</p>
          ) : (
            <ul className="flex flex-col gap-1 border-t border-kumo-hairline px-4 pt-2 pb-3">
              {commits.map((one) => (
                <li key={one.commit} className="flex min-w-0 gap-2">
                  <CommitRef capabilities={capabilities} address={address} commit={one.commit} />
                  <Link
                    variant="plain"
                    className="min-w-0"
                    render={
                      <InertiaLink
                        capabilities={capabilities}
                        to="/projects/{address}/commit/{commit}"
                        params={{ address, commit: one.commit }}
                      />
                    }
                  >
                    {one.subject || "(no message)"}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Collapsible.Panel>
      </Collapsible.Root>
    </LayerCard>
  );
}

/** The column of a draft page and of a version page: 24 px between its parts. */
const REVIEW = "flex flex-col gap-6 upto640:gap-5";

/** A tab of a draft page and of a version page: a state of the page in the browser (ADR 48). */
type PageView = "changes" | "videos";

/** The tabs of a draft page and of a version page. The page has the data of both. */
const VIEW_TABS: readonly TabItem<PageView>[] = [
  { id: "changes", label: "Changes" },
  { id: "videos", label: "Videos" },
];

/** A tab of a draft page: a version page has no comments. */
type DraftView = PageView | "comments";

/** The banner of a draft whose head build did not pass, or passed with warnings: what the head build does, as a
 * link to its page, and, on the Videos tab, the build whose videos the list shows. */
function HeadBanner({
  capabilities,
  address,
  commit,
  retryable,
  check,
  builds,
  current,
  videos,
  codeMode,
  archived,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  address: string;
  commit: string;
  retryable: boolean;
  check: BranchProps["check"];
  builds: readonly BuildRow[];
  current: TabVideos | null | undefined;
  videos: boolean;
  codeMode: boolean;
  archived: boolean;
}) {
  const passed = check?.state === "passed";
  const newest = newestBuild(passed ? builds.filter(({ state }) => state === "passed") : builds);
  const warnings = passed ? (newest?.warningCount ?? 0) : 0;
  if (passed && warnings === 0) return null;
  const failed = check != null && isBroken(check);
  const building = check != null && isActive(check);
  const title =
    warnings > 0
      ? `The newest build passed with ${plural(warnings, "warning", "warnings")}`
      : building
        ? "Building the newest push"
        : `The newest build ${check?.state === "refused" ? "was refused" : (check?.state ?? "")}`;
  const tone = failed ? "error" : passed ? "alert" : "default";
  const below =
    videos && !passed && current != null ? (
      <>
        {" Below: the videos of the build of "}
        {dayTime(current.time)}
        {codeMode && (
          <>
            {" ("}
            <CommitRef capabilities={capabilities} address={address} commit={current.commit} />)
          </>
        )}
        .
      </>
    ) : null;
  if (newest == null) {
    return (
      <NoBuildBanner
        capabilities={capabilities}
        title="The newest push has no build"
        address={address}
        commit={commit}
        retryable={retryable}
      >
        {below}
      </NoBuildBanner>
    );
  }
  return (
    <StateBanner tone={tone} building={building}>
      <InertiaLink
        capabilities={capabilities}
        to="/projects/{address}/builds/{commit}/{n}"
        params={{ address: newest.address, commit: newest.commit, n: newest.n }}
        className={`font-medium underline underline-offset-2 ${TONE_COLOR[tone]}`}
      >
        {title}
      </InertiaLink>
      .{failed && !archived && " Publish is possible when a build passes."}
      {below}
    </StateBanner>
  );
}

/** The actions of a draft. **Publish** is the main one. The other ones are in a menu, with Info. A draft of an
 * archived project has only Info. */
function DraftActions({
  capabilities,
  draft: { bar, address, branch, commit, name, state, check, base, info },
  openComments,
  onComments,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly draft: Pick<
    BranchProps,
    "bar" | "address" | "branch" | "commit" | "name" | "state" | "check" | "base" | "info"
  >;
  /** The number of the open comments on the draft: one stops Publish. */
  readonly openComments: number;
  /** Shows the comments. */
  readonly onComments: () => void;
}) {
  const publish = useAction(capabilities, "/actions/draft/publish");
  const close = useAction(capabilities, "/actions/draft/close");
  const rename = useAction(capabilities, "/actions/draft/rename");
  const [renaming, setRenaming] = useState(false);
  if (bar.archived) return info == null ? null : <InfoMenu name={name} info={info} app={bar.about.version} />;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {state !== "published" && openComments > 0 && (
        <Button variant="ghost" className="text-accent" onClick={onComments}>
          {plural(openComments, "open comment", "open comments")}
        </Button>
      )}
      {state !== "published" && (
        <Button
          variant="primary"
          size="lg"
          disabled={check?.state !== "passed" || openComments > 0}
          loading={publish.pending}
          onClick={() =>
            void publish.submit(
              { address, branch, commit, base: base.kind === "version" ? base.commit : "none" },
              { preserveScroll: true },
            )
          }
        >
          Publish
        </Button>
      )}
      <InfoMenu name={name} info={info} app={bar.about.version}>
        <DropdownMenu.Item onClick={() => setRenaming(true)}>Rename</DropdownMenu.Item>
        {state === "open" && (
          <DropdownMenu.Item
            variant="danger"
            disabled={close.pending}
            onClick={() => void close.submit({ address, branch, commit })}
          >
            Close
          </DropdownMenu.Item>
        )}
      </InfoMenu>
      <RenameDialog
        name={name}
        pending={rename.pending}
        open={renaming}
        onOpenChange={setRenaming}
        onRename={(next) => rename.submit({ address, branch, name: next }, { preserveScroll: true })}
      />
    </div>
  );
}

/** The page of a draft, in the order of a review: its name with its actions, why
 * an action was refused, its errors in code mode, its tabs (Changes from its base, the first one,
 * the Videos of its newest passed build, and its Comments), and in code mode the commits that Publish squashes.
 * Code mode adds the ids, the commit hash and the code diff against its reviewed base. */
export function Branch({
  capabilities,
  bar,
  head,
  address,
  name,
  branch,
  commit,
  author,
  time,
  state,
  closed,
  version,
  check,
  retryable,
  builds,
  commits,
  current,
  changes,
  base,
  refused,
  comments,
  threads,
  info,
}: BranchProps & { readonly capabilities: Capabilities<CloudShellCapability | HttpCapability> }) {
  const [view, setView] = useState<DraftView>("changes");
  const views = useRef<HTMLDivElement>(null);
  const openComments = threads.filter((thread) => thread.open).length;
  const tabs: readonly TabItem<DraftView>[] = [
    ...VIEW_TABS,
    {
      id: "comments",
      label: "Comments",
      counter:
        openComments === 0
          ? null
          : { count: openComments, name: plural(openComments, "open comment", "open comments") },
    },
  ];
  const when = (
    <time dateTime={time} title={shortTime(time)}>
      {dayTime(time)}
    </time>
  );
  const show = (next: DraftView): void => {
    setView(next);
    views.current?.focus();
  };
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader
        type={
          <>
            Draft{" "}
            <DraftBadge state={state}>
              {closed != null ? (
                <DoneBy what="Closed" by={closed} />
              ) : version == null ? null : (
                <>
                  Published as{" "}
                  <Link
                    variant="plain"
                    render={
                      <InertiaLink
                        capabilities={capabilities}
                        to="/projects/{address}/history/{version}"
                        params={{ address, version }}
                      />
                    }
                  >
                    version {String(version)}
                  </Link>
                </>
              )}
            </DraftBadge>
          </>
        }
        title={name}
        stacked
        below={
          <>
            <FactsLine
              facts={[
                ...(bar.codeMode
                  ? [
                      {
                        id: "branch",
                        fact: <BranchRef capabilities={capabilities} address={address} branch={branch} />,
                      },
                    ]
                  : []),
                { id: "author", fact: <Person email={author} /> },
                { id: "time", fact: when },
                ...(bar.codeMode
                  ? [
                      {
                        id: "commit",
                        fact: <CommitRef capabilities={capabilities} address={address} commit={commit} />,
                      },
                      {
                        id: "state",
                        fact: (
                          <BuildState
                            capabilities={capabilities}
                            address={address}
                            build={check}
                            place={check?.place}
                            link
                          />
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            {state !== "published" && !bar.archived && (
              <DraftCommentsLine comments={comments} onComments={() => show("comments")} />
            )}
          </>
        }
      >
        <DraftActions
          capabilities={capabilities}
          draft={{ bar, address, branch, commit, name, state, check, base, info }}
          openComments={openComments}
          onComments={() => show("comments")}
        />
      </PageHeader>
      <div className={REVIEW}>
        {refused != null && <Banner variant="error" description={refused} />}
        {check != null && isActive(check) && <ReloadWhileBuilding />}
        {bar.codeMode && check != null && check.errors.length > 0 && (
          <Errors
            capabilities={capabilities}
            address={address}
            commit={check.commit}
            step={check.step}
            errors={check.errors}
          />
        )}
        <div ref={views} tabIndex={-1} className="flex flex-col gap-4">
          <PageTabs capabilities={capabilities} label="Draft views" current={view} tabs={tabs} onTab={setView} />
          <HeadBanner
            capabilities={capabilities}
            address={address}
            commit={commit}
            retryable={retryable}
            check={check}
            builds={builds}
            current={current}
            videos={view === "videos"}
            codeMode={bar.codeMode}
            archived={bar.archived}
          />
          {view === "comments" ? (
            <DraftComments
              capabilities={capabilities}
              codeMode={bar.codeMode}
              draft={{ address, branch, state, threads, comments }}
              archived={bar.archived}
            />
          ) : view === "videos" ? (
            <VideoList
              capabilities={capabilities}
              address={address}
              current={current}
              codeMode={bar.codeMode}
              build={check?.state === "passed"}
            />
          ) : (
            <>
              <VideoChanges
                capabilities={capabilities}
                address={address}
                changes={changes}
                codeMode={bar.codeMode}
                base={base}
              />
              {bar.codeMode && (
                <section aria-label="Code diff" className="flex flex-col gap-2">
                  <Text variant="heading">
                    {base.kind === "version" ? `Code diff against ${versionName(base)}` : "Code diff"}
                  </Text>
                  {base.kind === "version" ? (
                    <ArtifactsScope capabilities={capabilities}>
                      <BranchDiff address={address} base={base.commit} head={commit} />
                    </ArtifactsScope>
                  ) : (
                    <Empty title="No base commit" description="The draft has no earlier version." />
                  )}
                </section>
              )}
            </>
          )}
        </div>
        {bar.codeMode && (
          <CommitsRow
            capabilities={capabilities}
            address={address}
            branch={branch}
            title={
              commits.length === 0
                ? "Commits"
                : `${plural(commits.length, "commit", "commits")}${bar.archived ? "" : " to publish"}`
            }
            commits={commits}
            startOpen={check?.state === "passed"}
          />
        )}
      </div>
    </Shell>
  );
}

/** The tab of the code browser, and the open commit of the commits tab: a state of the page in the
 * browser (ADR 48). */
interface CodeView {
  readonly tab: "files" | "commits";
  readonly commit?: string | null | undefined;
}

/** The place of a page as the Kumo Artifacts block takes it: a missing field is left out. */
function artifactsLocation(location: CodeLocation, view: CodeView): ArtifactsRepoLocation {
  if (view.tab === "commits") {
    return {
      repo: location.repo,
      ref: location.ref,
      tab: "commits",
      ...(view.commit == null ? {} : { commit: view.commit }),
    };
  }
  return {
    repo: location.repo,
    ref: location.ref,
    ...(location.path == null ? {} : { path: location.path }),
    ...(location.file == null ? {} : { file: location.file }),
  };
}

/** The Artifacts provider of a page: it reads the git views of the server. The library gives each
 * URL to `fetch` as a string. */
function ArtifactsScope({
  capabilities,
  children,
}: {
  readonly capabilities: Capabilities<HttpCapability>;
  readonly children: ReactNode;
}) {
  return (
    <ArtifactsProvider
      config={{
        baseUrl: ARTIFACTS_API,
        fetch: (input, init) => capabilities.http(typeof input === "string" ? appArtifactsUrl(input) : input, init),
      }}
      namespace={NAMESPACE}
    >
      {children}
    </ArtifactsProvider>
  );
}

/** The code browser of a project: the Kumo Artifacts block, at the ref and the path of the
 * URL of the page. The tab and the open commit are its state. */
function CodeBrowser({
  capabilities,
  address,
  location,
}: {
  capabilities: Capabilities<CloudInertiaCapability | HttpCapability>;
  address: string;
  location: CodeLocation;
}) {
  return (
    <ArtifactsScope capabilities={capabilities}>
      <CodeBlock capabilities={capabilities} address={address} location={location} />
    </ArtifactsScope>
  );
}

function CodeBlock({
  capabilities,
  address,
  location,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  address: string;
  location: CodeLocation;
}) {
  const loaders = useArtifactsLoaders();
  const [view, setView] = useState<CodeView>({ tab: "files" });
  // Compare stays out of this page: a branch page shows the diff of a branch against main. Without
  // the loader the block hides its Compare tab.
  const { compare: _compare, ...read } = loaders;
  const props: ArtifactsProps = {
    ...read,
    location: artifactsLocation(location, view),
    onLocationChange: (next, details) => {
      if (next == null || next.view === "create") return;
      const commits = next.tab === "commits";
      setView(commits ? { tab: "commits", commit: next.commit } : { tab: "files" });
      // Another tab of the same ref keeps the page: its folder or its file shows again on the tab Files.
      const tabOnly = commits || (view.tab === "commits" && next.path == null && next.file == null);
      if (tabOnly && next.ref === location.ref) return;
      navigate(capabilities, pageLink(codeUrl(address, next)), { preserveState: true, replace: details.replace });
    },
    getHref: (next) => {
      if (next == null) return cloudApp.href({ to: "/projects/{address}", params: { address } });
      if (next.view !== "create" && next.commit != null) {
        return cloudApp.href({
          to: "/projects/{address}/commit/{commit}",
          params: { address, commit: next.commit },
        });
      }
      return codeUrl(address, next);
    },
  };
  // The block has no prop for the layout of one repository: the provider takes the props and
  // `ArtifactsLayout` takes the repository view, without the repository picker.
  return (
    <ArtifactsBlockProvider props={props}>
      <ArtifactsLayout repository={<ArtifactsRepoBrowser back={false} />} />
    </ArtifactsBlockProvider>
  );
}

/** The page of the code of a project: its files, a file, its README, and its commits. A project with
 * nothing published has no published code. */
export function Code({
  capabilities,
  bar,
  head,
  project,
  location,
}: CodeProps & { readonly capabilities: Capabilities<CloudShellCapability | HttpCapability> }) {
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="code">
      {location == null ? (
        <Empty title="Nothing is published yet" description="The code shows when you publish a draft." />
      ) : (
        <CodeBrowser capabilities={capabilities} address={project.address} location={location} />
      )}
    </ProjectShell>
  );
}

/** The commits of a draft, newest first, each with the person who pushed it and its time. Code mode
 * also shows the branch, the hash and the state of the build. The person of a commit of main
 * is who published it. **Show more** adds the next commits below the list. */
export function Commits({
  capabilities,
  bar,
  head,
  address,
  projectName,
  name,
  branch,
  commits,
  hasMore,
}: CommitsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const more = useAction(capabilities, "/actions/commits/show");
  const published = branch === "main";
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <div className="flex flex-col gap-1">
        <Text variant="heading" size="lg" as="h1">
          {published ? (
            `Published versions of ${projectName}`
          ) : (
            <>
              Commits of{" "}
              <Link
                variant="plain"
                render={
                  <InertiaLink
                    capabilities={capabilities}
                    to="/projects/{address}/drafts/{...branch}"
                    params={{ address, branch }}
                  />
                }
              >
                {name}
              </Link>
            </>
          )}
        </Text>
        {bar.codeMode && !published && (
          <span className="flex min-w-0">
            <BranchRef capabilities={capabilities} address={address} branch={branch} />
          </span>
        )}
      </div>
      {commits.length === 0 ? (
        <Empty
          title={published ? "Nothing is published yet" : "No change yet"}
          description={
            published ? "A draft becomes the published version when you publish it." : "This draft has no change yet."
          }
        />
      ) : (
        <LayerCard render={<ul aria-label={published ? "Published versions" : "Commits"} />}>
          {commits.map((commit) => (
            <li
              key={commit.hash}
              className="relative flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-kumo-hairline px-4 py-3 last:border-b-0 hover:bg-kumo-tint"
            >
              <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                <InertiaLink
                  capabilities={capabilities}
                  to="/projects/{address}/commit/{commit}"
                  params={{ address, commit: commit.hash }}
                  className={`font-medium text-kumo-strong ${WHOLE_ROW}`}
                >
                  {commit.subject}
                </InertiaLink>
                <span className="flex min-w-0 text-sm whitespace-pre text-kumo-subtle">
                  <Person email={commit.author} />
                  {" · "}
                  <time dateTime={commit.time}>{shortTime(commit.time)}</time>
                </span>
              </span>
              {bar.codeMode && (
                <span className="relative flex flex-none items-center gap-3">
                  <BuildState
                    capabilities={capabilities}
                    address={address}
                    build={commit.check}
                    place={commit.check?.place}
                    link
                    word="label"
                  />
                  <CommitRef capabilities={capabilities} address={address} commit={commit.hash} />
                </span>
              )}
            </li>
          ))}
        </LayerCard>
      )}
      {hasMore && (
        <Button
          variant="secondary"
          className="self-start"
          loading={more.pending}
          onClick={() =>
            void more.submit({ address, branch, shown: commits.length }, { preserveScroll: true, preserveState: true })
          }
        >
          Show more
        </Button>
      )}
    </Shell>
  );
}

/** The code diff of one commit against its parent, from the Kumo Artifacts block. */
function CommitDiff({ address, hash }: { address: string; hash: string }) {
  const diff = useCommitDiff({ repo: address, hash });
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
  capabilities,
  bar,
  head,
  address,
  name,
  branch,
  commit,
  changes,
  base,
  info,
  retryable,
}: CommitProps & { readonly capabilities: Capabilities<CloudShellCapability | HttpCapability> }) {
  // The body of a commit of main is the trailers of its version: ids, for code mode. Its line `Aula:` is
  // in Info.
  const body = branch !== "main" ? commit.body : bar.codeMode ? commit.body.replace(/^Aula: .*\n?/m, "") : "";
  const video = commit.check?.state === "passed" ? commit.videos[0] : null;
  const { url } = usePage();
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg" as="h1">
          {commit.subject}
        </Text>
        <span className="ml-auto flex items-center gap-2">
          {video != null && <OpenVideo capabilities={capabilities} href={video.link} />}
          {info != null && <InfoMenu name={commit.subject} info={info} app={bar.about.version} />}
        </span>
      </div>
      {commit.builds.some(isActive) && <ReloadWhileBuilding />}
      {body !== "" && (
        <pre className="m-0 font-app text-[14px] leading-5 break-words whitespace-pre-wrap text-kumo-subtle">
          {body}
        </pre>
      )}
      <FactsLine
        facts={[
          ...(bar.codeMode
            ? [
                {
                  id: "commit",
                  fact: <CommitRef capabilities={capabilities} address={address} commit={commit.hash} link={false} />,
                },
              ]
            : []),
          ...(branch === "main"
            ? []
            : [
                {
                  id: "draft",
                  fact: (
                    <Link
                      variant="plain"
                      render={
                        <InertiaLink
                          capabilities={capabilities}
                          to="/projects/{address}/drafts/{...branch}"
                          params={{ address, branch }}
                        />
                      }
                    >
                      {name}
                    </Link>
                  ),
                },
              ]),
          ...(bar.codeMode
            ? [
                {
                  id: "branch",
                  fact: <BranchRef capabilities={capabilities} address={address} branch={branch} />,
                },
              ]
            : []),
          { id: "author", fact: <Person email={commit.author} /> },
          { id: "time", fact: <time dateTime={commit.time}>{shortTime(commit.time)}</time> },
          {
            id: "state",
            fact: (
              <BuildState
                capabilities={capabilities}
                address={address}
                build={commit.check}
                place={bar.codeMode ? commit.check?.place : null}
                link
              />
            ),
          },
        ]}
      />
      {bar.codeMode && commit.check != null && commit.check.errors.length > 0 && (
        <Errors
          capabilities={capabilities}
          address={address}
          commit={commit.hash}
          step={commit.check.step}
          errors={commit.check.errors}
        />
      )}
      <VideoChanges
        capabilities={capabilities}
        address={address}
        changes={changes}
        codeMode={bar.codeMode}
        base={base}
      />
      {bar.codeMode && (
        <section aria-label="Builds" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Text variant="heading">Builds</Text>
            {(retryable || commit.builds.length > 0) && !bar.archived && (
              <RetryButton
                capabilities={capabilities}
                address={address}
                commit={commit.hash}
                back={url}
                retryable={retryable}
                size="sm"
              />
            )}
          </div>
          {commit.builds.length === 0 ? (
            <p className="text-kumo-subtle">This commit has no build.</p>
          ) : (
            <ul className="flex flex-col gap-1 wrap-anywhere">
              {commit.builds.map((build) => (
                <li key={build.id} className="flex flex-wrap items-center gap-2">
                  <BuildState capabilities={capabilities} address={address} build={build} place={build.place} link />
                  <span className="text-kumo-subtle">
                    Attempt {String(build.n)} · {build.time}
                  </span>
                  {build.error != null && build.error !== "" && <span className="text-kumo-subtle">{build.error}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {bar.codeMode && (
        <section aria-label="Code diff" className="flex flex-col gap-2">
          <Text variant="heading">Code diff against parent</Text>
          <ArtifactsScope capabilities={capabilities}>
            <CommitDiff address={address} hash={commit.hash} />
          </ArtifactsScope>
        </section>
      )}
    </Shell>
  );
}

/** One action of the activity: the hour, who did what, and how many times in a row. The row opens what the
 * action names. */
function ActivityItem({
  capabilities,
  row,
  local,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly row: ActivityRow;
  /** The time of the row in the zone of the person. */
  readonly local: string;
}) {
  const box = "block px-4 py-3 wrap-anywhere";
  const content = (
    <>
      <time className="mr-2 text-kumo-subtle tabular-nums" dateTime={row.time} title={shortTime(row.time)}>
        {hour(local)}
      </time>{" "}
      <strong className="font-semibold text-kumo-strong">{actorOf(row)}</strong> {row.text}
      {row.times > 1 && (
        <>
          {" "}
          <span className="whitespace-nowrap text-kumo-subtle">· {String(row.times)} times</span>
        </>
      )}
    </>
  );
  return (
    <li className="border-b border-kumo-hairline last:border-b-0">
      {row.href == null ? (
        <div className={box}>{content}</div>
      ) : (
        <InertiaLink
          capabilities={capabilities}
          {...pageLink(row.href)}
          className={`${box} hover:bg-kumo-tint ${FOCUS_INSIDE}`}
        >
          {content}
        </InertiaLink>
      )}
    </li>
  );
}

/** The page of the activity: what each person or agent did in the projects, newest first, with a list for each
 * day. */
export function Activity({
  capabilities,
  bar,
  head,
  activity,
}: ActivityProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const items = activity.items.map((row) => ({ row, local: capabilities.calendar.local(row.time) }));
  const dates = [...new Set(items.map(({ local }) => local.slice(0, 10)))];
  // Each new page of the list reads the day of now again.
  const lists = dates.map((date) => ({ date, name: dayName(date, capabilities.calendar.days()) }));
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Activity" />
      <HomeTabs capabilities={capabilities} codeMode={bar.codeMode} current="activity" />
      {items.length === 0 ? (
        <Empty title="No activity yet" description="Each action in a project shows here." />
      ) : (
        lists.map(({ date, name }) => (
          <section key={date} className="flex flex-col gap-2">
            <Text variant="heading" as="h2">
              {name}
            </Text>
            <LayerCard render={<ul aria-label={`Activity, ${name}`} />}>
              {items
                .filter(({ local }) => local.startsWith(date))
                .map(({ row, local }, at) => (
                  <ActivityItem key={at} capabilities={capabilities} row={row} local={local} />
                ))}
            </LayerCard>
          </section>
        ))
      )}
      <PageControls
        page={activity}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/actions/activity/show",
            { cursor },
            { only: ["activity"], preserveScroll: true, preserveState: true },
          )
        }
      />
    </Shell>
  );
}

/** The names of the levels, in the order of the select. */
const LEVELS: Readonly<Record<Level, string>> = { admin: "Admin", write: "Write" };

/** A person of the list, with the select of their level. The server sets the level of the forced admin. */
function PersonItem({
  capabilities,
  person: { id, email, level, forced, levelSet },
  refusal,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly person: PersonRow;
  /** The id of the line that says why the signed-in person cannot change a level. Null: they can. */
  readonly refusal: string | null | undefined;
}) {
  const forcedLine = useId();
  const reason = forced ? forcedLine : refusal;
  return (
    <Table.Row>
      <Table.Cell className="w-full wrap-anywhere">{email}</Table.Cell>
      <Table.Cell>
        <div className="flex flex-col gap-x-3 gap-y-1 sm:flex-row sm:items-center">
          <Select
            aria-label={`Level of ${email}`}
            className="w-28"
            items={LEVELS}
            value={level}
            disabled={reason != null}
            {...(reason == null ? {} : { "aria-describedby": reason })}
            onValueChange={(next) => {
              if (next == null || next === level) return;
              void capabilities.inertia.post(
                "/actions/people/level",
                { person: id, level: next },
                { preserveScroll: true, preserveState: true },
              );
            }}
          />
          {forced && (
            <span className="whitespace-nowrap">
              <Text variant="secondary" as="span" id={forcedLine}>
                Set by the server
              </Text>
            </span>
          )}
        </div>
        {levelSet != null && (
          <div className="mt-1 max-w-80 text-kumo-subtle upto640:w-44">
            <DoneBy what="Set" by={levelSet} />
          </div>
        )}
      </Table.Cell>
    </Table.Row>
  );
}

/** The page of the people: each person who signed in, in the order of their emails. Only an admin changes a
 * level. */
export function People({
  capabilities,
  bar,
  head,
  people,
}: PeopleProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const refusal = useId();
  const admin = bar.level === "admin";
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="People" />
      <HomeTabs capabilities={capabilities} codeMode={bar.codeMode} current="people" />
      {!admin && (
        <Text variant="secondary" id={refusal}>
          Only an admin can change a level.
        </Text>
      )}
      <LayerCard>
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.Head>Email</Table.Head>
              <Table.Head>Level</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {people.items.map((person) => (
              <PersonItem
                key={person.id}
                capabilities={capabilities}
                person={person}
                refusal={admin ? null : refusal}
              />
            ))}
          </Table.Body>
        </Table>
      </LayerCard>
      <PageControls
        page={people}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/actions/people/show",
            { cursor },
            { only: ["people"], preserveScroll: true, preserveState: true },
          )
        }
      />
    </Shell>
  );
}

/** The global page of the builds: the queue, then each commit whose newest build ended, newest first. */
export function Builds({
  capabilities,
  bar,
  head,
  queue,
  builds,
}: BuildsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Builds" />
      <HomeTabs capabilities={capabilities} codeMode={bar.codeMode} current="builds" />
      <QueueAndBuilds capabilities={capabilities} queue={queue} builds={builds} />
    </Shell>
  );
}

/** The page of the builds of one project. */
export function ProjectBuilds({
  capabilities,
  bar,
  head,
  project,
  builds,
}: ProjectBuildsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="builds">
      <BuildsList capabilities={capabilities} builds={builds} address={project.address} />
    </ProjectShell>
  );
}

/** What a build is of: the version that it published, or its draft by its name. */
function BuildSubject({
  capabilities,
  build,
  name,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  build: BuildRow;
  name: string;
}) {
  if (build.version != null) {
    return (
      <Link
        variant="plain"
        render={
          <InertiaLink
            capabilities={capabilities}
            to="/projects/{address}/history/{version}"
            params={{ address: build.address, version: build.version }}
          />
        }
      >
        version {String(build.version)}
      </Link>
    );
  }
  if (build.branch === "main") return "the published version";
  return (
    <Link
      variant="plain"
      render={
        <InertiaLink
          capabilities={capabilities}
          to="/projects/{address}/drafts/{...branch}"
          params={{ address: build.address, branch: build.branch }}
        />
      }
    >
      {name}
    </Link>
  );
}

/** The menu of the builds of the commit, newest first. */
function Attempts({
  capabilities,
  build,
  attempts,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly build: BuildRow;
  readonly attempts: readonly BuildRow[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button variant="secondary" size="sm">
            {`Attempt ${String(build.n)} of ${String(attempts.length)}`}
            <CaretDownIcon size={12} aria-hidden="true" />
          </Button>
        }
      />
      <DropdownMenu.Content align="end" sideOffset={6} className="max-w-[min(420px,calc(100vw-16px))] min-w-[260px] font-app">
        {attempts.map((attempt) => (
          <DropdownMenu.Item
            key={attempt.n}
            onClick={() =>
              navigate(capabilities, {
                to: "/projects/{address}/builds/{commit}/{n}",
                params: { address: attempt.address, commit: attempt.commit, n: attempt.n },
              })
            }
          >
            <span className="flex w-full items-center gap-2">
              <BuildState
                capabilities={capabilities}
                address={attempt.address}
                build={attempt}
                link={false}
                word="label"
              />
              <span className={attempt.n === build.n ? "font-semibold" : ""}>Attempt {String(attempt.n)}</span>
              <span className="ml-auto flex min-w-0 pl-4 whitespace-pre text-kumo-subtle">
                <Person email={attempt.person} />
                {` · ${attempt.time}`}
              </span>
            </span>
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}

/** Who made a build: a push, a retry, or the publish of a version. */
const madeBy = ({ person, n, branch }: Pick<BuildRow, "person" | "n" | "branch">): string => {
  if (n > 1) return `${person} retried on`;
  return `${person} ${branch === "main" ? "published" : "pushed"} to`;
};

/** How a build is now, after "The newest attempt". */
const SAYS: Readonly<Record<BuildRow["state"], string>> = {
  accepted: "waits for its turn",
  queued: "waits for its turn",
  running: "is running",
  passed: "passed",
  failed: "failed",
  stopped: "was stopped",
  refused: "was refused",
};

/** The banner of a build that is not the newest one of its draft, with the way to that one. */
function OlderBuild({
  capabilities,
  build,
  attempts,
  newest,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly build: BuildRow;
  readonly attempts: number;
  readonly newest: NonNullable<BuildProps["newest"]>;
}) {
  const { address } = build;
  const { commit, n, subject, state } = newest;
  const href = cloudApp.href({ to: "/projects/{address}/builds/{commit}/{n}", params: { address, commit, n } });
  return (
    <StateBanner
      tone="default"
      action={
        <LinkButton variant="secondary" size="sm" href={href} onClick={(event) => follow(capabilities, event, href)}>
          Open the newest build
        </LinkButton>
      }
    >
      {commit === build.commit ? (
        `This is attempt ${String(build.n)} of ${String(attempts)} of this commit. The newest attempt ${SAYS[state]}.`
      ) : (
        <>
          The draft has a newer commit: <CommitRef capabilities={capabilities} address={address} commit={commit} />{" "}
          {subject}
        </>
      )}
    </StateBanner>
  );
}

/** Why a build stopped or did not start: the install is the cause, and not what the person made. */
function NotTheCommit({
  state,
  errors,
  codeMode,
}: Pick<BuildProps["build"], "errors"> & { readonly state: "stopped" | "refused"; readonly codeMode: boolean }) {
  return (
    <StateBanner tone="alert">
      <span className={`font-medium ${TONE_COLOR.alert}`}>The server {state} this build</span>
      <span className="block wrap-anywhere whitespace-pre-line first-letter:uppercase">
        {errors.map(({ message }) => message).join("\n")}
      </span>
      {state === "stopped" && (
        <span className="block">The {codeMode ? "commit is" : "videos are"} not the cause.</span>
      )}
    </StateBanner>
  );
}

/** The videos that a build made. */
function BuiltVideos({
  capabilities,
  videos,
  codeMode,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly videos: BuildProps["build"]["videos"];
  readonly codeMode: boolean;
}) {
  return (
    <RowsPart title="Videos" count={String(videos.length)}>
      <Table>
        <Table.Body>
          {videos.map(({ video, title, link, chapters, seconds }) => (
            <Table.Row key={video}>
              <Table.Cell className="pl-4 wrap-anywhere">
                <Link
                  variant="plain"
                  className="font-medium"
                  render={<InertiaLink capabilities={capabilities} {...pageLink(link)} />}
                >
                  {title}
                </Link>
                {codeMode && (
                  <span className="hidden upto640:block">
                    <CodeId>{video}</CodeId>
                  </span>
                )}
              </Table.Cell>
              {codeMode && (
                <Table.Cell className="upto640:hidden">
                  <CodeId>{video}</CodeId>
                </Table.Cell>
              )}
              <Table.Cell className="pr-4 text-right whitespace-nowrap text-kumo-subtle tabular-nums">
                {plural(chapters, "chapter", "chapters")} · {clockOf(seconds)}
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </RowsPart>
  );
}

/** The page of one build. For the person, the build is one item: its draft or its version, its state, its errors, its
 * warnings, its videos, **Ask agent** and one Retry that builds the commit again. Code mode adds the commit, the branch,
 * the attempts, and the steps with their log. A build that is not ended has no result: the page loads again until it
 * ends. */
export function Build({
  capabilities,
  bar,
  head,
  build,
  warnings,
  name,
  subject,
  attempts,
  newest,
  info,
  retryable,
}: BuildProps & { readonly capabilities: Capabilities<CloudShellCapability | HttpCapability> }) {
  const { codeMode } = bar;
  const { state, address, commit } = build;
  const active = isActive(build);
  const errors = state === "failed" ? build.errors : [];
  const copy = (text: string): void => void capabilities.clipboard.writeText(text);
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-[280px]">
            <Text variant="heading" size="lg" as="h1">
              <span className="flex items-center gap-2.5">
                <BuildState
                  capabilities={capabilities}
                  address={address}
                  build={build}
                  link={false}
                  word="label"
                  size={20}
                />
                <span className="min-w-0 wrap-anywhere">
                  Build of <BuildSubject capabilities={capabilities} build={build} name={name} />
                </span>
              </span>
            </Text>
          </div>
          <span className="flex flex-none items-center gap-2">
            {codeMode && attempts.length > 1 && (
              <Attempts capabilities={capabilities} build={build} attempts={attempts} />
            )}
            {!bar.archived && state === "failed" && (
              <AskAgentButton capabilities={capabilities} prompt={buildPrompt(build, errors)} />
            )}
            {!bar.archived && (
              <RetryButton
                capabilities={capabilities}
                address={address}
                commit={commit}
                retryable={retryable}
                size="sm"
              />
            )}
            {(codeMode || info != null) && (
              <InfoMenu name={`the build of ${name}`} info={info} app={bar.about.version}>
                {codeMode && (
                  <>
                    <DropdownMenu.Item onClick={() => copy(build.id)}>Copy the build id</DropdownMenu.Item>
                    <DropdownMenu.Item onClick={() => copy(commit)}>Copy the commit hash</DropdownMenu.Item>
                  </>
                )}
              </InfoMenu>
            )}
          </span>
        </div>
        {codeMode && (
          <p className="m-0 flex min-w-0 items-start gap-2">
            <CommitRef capabilities={capabilities} address={address} commit={commit} />
            <span className="min-w-0 wrap-anywhere">{subject}</span>
          </p>
        )}
        <FactsLine
          facts={[
            {
              id: "state",
              // With code mode off, the banner of a build that runs is the status.
              fact: (
                <span
                  {...(codeMode ? { role: "status" } : {})}
                  className="inline-flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <span className="font-medium text-kumo-default">
                    {stateText(state, codeMode ? build.place : null)}
                  </span>
                  {build.warningCount > 0 && <WarningCount count={build.warningCount} />}
                </span>
              ),
            },
            ...(codeMode && build.place != null
              ? [
                  {
                    id: "queue",
                    fact: (
                      <Link variant="plain" render={<InertiaLink capabilities={capabilities} to="/builds" />}>
                        See the queue
                      </Link>
                    ),
                  },
                ]
              : []),
            ...(codeMode
              ? [
                  {
                    id: "person",
                    fact: (
                      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        <span className="min-w-0">{madeBy(build)}</span>{" "}
                        <BranchRef capabilities={capabilities} address={address} branch={build.branch} />
                      </span>
                    ),
                  },
                  {
                    id: "start",
                    fact: (
                      <time dateTime={build.createdAt} title={shortTime(build.createdAt)}>
                        {build.time}
                      </time>
                    ),
                  },
                ]
              : []),
            ...(codeMode && build.milliseconds != null
              ? [{ id: "duration", fact: <BuildTime build={build} /> }]
              : []),
          ]}
        />
      </header>
      {active && !codeMode && (
        <>
          <ReloadWhileBuilding />
          <StateBanner tone="default" building>
            <span className={`font-medium ${TONE_COLOR.default}`}>
              {state === "running" ? "This build is running" : "This build waits for its turn"}
            </span>
            . Its result shows here when it ends.
          </StateBanner>
        </>
      )}
      {(state === "stopped" || state === "refused") && (
        <NotTheCommit state={state} errors={build.errors} codeMode={codeMode} />
      )}
      {codeMode && newest != null && (
        <OlderBuild capabilities={capabilities} build={build} attempts={attempts.length} newest={newest} />
      )}
      {codeMode ? (
        <BuildReport key={build.id} capabilities={capabilities} build={build} errors={errors} warnings={warnings} />
      ) : (
        <Annotations
          key={build.id}
          capabilities={capabilities}
          build={build}
          codeMode={false}
          errors={errors}
          warnings={warnings}
        />
      )}
      {build.videos.length > 0 && (
        <BuiltVideos capabilities={capabilities} videos={build.videos} codeMode={codeMode} />
      )}
    </Shell>
  );
}

/** The page of a playlist: its title, its description and its counts, **Play**, then its videos in order.
 * Each link goes to the build of the page: the published one, or the one of a commit. */
export function Playlist({
  capabilities,
  bar,
  head,
  title,
  description,
  share,
  videos,
}: PlaylistProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PlaylistPage
        title={title}
        description={description}
        stacked
        videos={videos.map((video) => ({
          id: video.video,
          title: video.title,
          description: video.description,
          chapters: video.chapters,
          href: video.link,
          still: video.still,
        }))}
        strings={{ ...PLAYLIST_STRINGS, play: "Play" }}
        actions={share != null && <Share title={title} share={share} large />}
        onPlay={(video) => visitHref(capabilities, video.href)}
      />
    </Shell>
  );
}

/** The page of a listed project for a person with no sign-in: its name, its counts, and its playlists. */
export function ListedProject({
  capabilities,
  bar,
  head,
  project,
}: ListedProjectProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { address, name, kind, series } = project;
  const counts = {
    playlists: kind === "video" ? null : series.length,
    videos: series.flatMap((one) => one.videos).length,
  };
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title={name} below={<ProjectCounts codeMode={false} address={address} counts={counts} />} />
      {series.length === 0 ? (
        <Empty title="No video yet" description="Each published video of this project shows here." />
      ) : (
        <LayerCard>
          <ListedRows capabilities={capabilities} project={project} headingLevel={2} />
        </LayerCard>
      )}
    </Shell>
  );
}

/** The page of a playlist of a listed project for a person with no sign-in. */
export function ListedPlaylist({
  capabilities,
  bar,
  head,
  videos,
}: ListedPlaylistProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PlaylistPage
        title={head.title}
        description={head.description}
        stacked
        videos={videos.map(listedVideo)}
        strings={{ ...PLAYLIST_STRINGS, play: "Play" }}
        onPlay={(video) => visitHref(capabilities, video.href)}
      />
    </Shell>
  );
}

/** The page of a video link: the app's top bar with the playlist of the video, then the player of the one
 * video in a frame of the media origin, then its comments. The bar and the frame fill the window less 4 rem, so the heading of the comments is in view. Each video gets a new frame. The address
 * bar keeps the app's URL. */
export function Video({
  capabilities,
  bar,
  head,
  frame,
  playlist,
  comments,
  draftComments,
  closed,
  link,
  threads,
  share,
  ...video
}: VideoProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { url } = usePage();
  const { address, draft, title, sentences } = video;
  const [writing, setWriting] = useState(false);
  /** The index of the sentence of the last press, or the one that the person selected in the dialog. */
  const [at, setAt] = useState(0);
  /** The text box of a new comment. */
  const field = useField();
  const way = useWayBack();
  const state = bar.draft?.state;
  /** The voice that the player has now. Null: the page does not know its times, or the player did not start. */
  const [narrator, setNarrator] = useState<string | null | undefined>(null);
  const sentence = sentences[at];
  return (
    <div className={`min-h-dvh bg-page-canvas ${PAGE}`}>
      <PageHead head={head} />
      <div className="flex h-[calc(100dvh-4rem)] flex-col">
        <TopBar
          capabilities={capabilities}
          full
          data={bar}
          playlist={playlist}
          onNavigate={(href) => visitHref(capabilities, href)}
          onSignOut={() => signOut(capabilities)}
          onCodeModeChange={(on) => changeCodeMode(capabilities, on, url)}
          onShowArchivedChange={(on) => showArchived(capabilities, on, url)}
          onCopy={(text) => capabilities.clipboard.writeText(text)}
        >
          {share != null && <Share title={title} share={share} />}
        </TopBar>
        <main className="grid min-h-0 flex-1">
          <VideoFrame
            key={frame}
            capabilities={capabilities}
            title={title}
            src={frame}
            full
            heard={{
              onComment: ({ chapterNumber, number }) => {
                // The frame can send a false sentence.
                const index = sentences.findIndex(
                  (one) => one.chapterNumber === chapterNumber && one.number === number,
                );
                if (index < 0) return;
                setAt(index);
                setWriting(true);
                // The dialog can be open: the person then writes on the new sentence.
                field.current?.focus();
              },
              onNarrator: setNarrator,
            }}
          />
        </main>
      </div>
      <div className={`px-4 pt-3 pb-16 medium:px-aula-6 wide:px-aula-3 ${FOCUS}`}>
        {draft == null || state == null ? (
          <VideoComments
            capabilities={capabilities}
            codeMode={bar.codeMode}
            address={address}
            archived={bar.archived}
            comments={comments}
            closed={closed}
            video={{ link, sentences, narrator, way }}
          />
        ) : (
          <DraftComments
            capabilities={capabilities}
            codeMode={bar.codeMode}
            draft={{ address, branch: draft, state, threads, comments: draftComments }}
            archived={bar.archived}
            closed={closed}
            video={{ link, sentences, narrator, way }}
          />
        )}
      </div>
      {bar.archived ? null : draft == null ? (
        <NewCommentDialog
          capabilities={capabilities}
          video={video}
          narrator={narrator}
          at={at}
          onAt={setAt}
          field={field}
          open={writing}
          onOpenChange={setWriting}
        />
      ) : (
        <NewThreadDialog
          capabilities={capabilities}
          address={address}
          branch={draft}
          place={`Video "${title}", chapter "${sentence?.title ?? ""}": "${sentence?.text ?? ""}"`}
          field={field}
          open={writing}
          onOpenChange={setWriting}
        />
      )}
    </div>
  );
}

/** The History tab: the versions of main, newest first. Each opens what it changed. */
export function History({
  capabilities,
  bar,
  head,
  project,
  versions,
}: HistoryProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="history">
      {versions.length === 0 ? (
        <Empty title="No version yet" description="Publish a draft to make the first version." />
      ) : (
        <LayerCard render={<ol aria-label="Versions" />}>
          {versions.map((version) => (
            <li
              key={version.commit}
              className="relative flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-kumo-hairline px-4 py-3 last:border-b-0 hover:bg-kumo-tint"
            >
              <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                <InertiaLink
                  capabilities={capabilities}
                  to="/projects/{address}/history/{version}"
                  params={{ address: project.address, version: version.number }}
                  className={`font-medium text-kumo-strong ${WHOLE_ROW}`}
                >
                  Version {String(version.number)}
                </InertiaLink>
                <span className="text-kumo-subtle">
                  {version.publishedBy} published it ·{" "}
                  <time dateTime={version.date} title={shortTime(version.date)}>
                    {dayTime(version.date)}
                  </time>{" "}
                  · from the draft <span className="text-kumo-default">{version.draftName}</span>
                </span>
                {version.summary != null && <span>{version.summary}</span>}
              </span>
              {bar.codeMode && (
                <span className="relative flex flex-none">
                  <CommitRef capabilities={capabilities} address={project.address} commit={version.commit} />
                </span>
              )}
            </li>
          ))}
        </LayerCard>
      )}
    </ProjectShell>
  );
}

/** The Settings tab: the name, the address, who can watch, and the archive. */
export function ProjectSettings({
  capabilities,
  bar,
  head,
  project,
  app,
}: ProjectSettingsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="settings">
      <SettingsSections capabilities={capabilities} app={app} level={bar.level} project={project} />
    </ProjectShell>
  );
}

/** The page of one version: who published it, when, and from which draft, then the same tabs as
 * the page of a draft (Changes from the version before it, the default, and its Videos). A version
 * is read-only: it has no Publish and no Close. Code mode adds the ids, the commits that it
 * squashed, and the code diff against the version before it. */
export function Version({
  capabilities,
  bar,
  head,
  address,
  version,
  draftName,
  check,
  retryable,
  current,
  changes,
  base,
  info,
}: VersionProps & { readonly capabilities: Capabilities<CloudShellCapability | HttpCapability> }) {
  const [view, setView] = useState<PageView>("changes");
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      {check != null && isActive(check) && <ReloadWhileBuilding />}
      <PageHeader
        title={`Version ${String(version.number)}`}
        below={
          <FactsLine
            facts={[
              { id: "author", fact: `${version.publishedBy} published it` },
              {
                id: "time",
                fact: (
                  <time dateTime={version.date} title={shortTime(version.date)}>
                    {dayTime(version.date)}
                  </time>
                ),
              },
              {
                id: "draft",
                fact: (
                  <>
                    from the draft{" "}
                    <Link
                      variant="plain"
                      render={
                        <InertiaLink
                          capabilities={capabilities}
                          to="/projects/{address}/drafts/{...branch}"
                          params={{ address, branch: version.draft }}
                        />
                      }
                    >
                      {draftName}
                    </Link>
                  </>
                ),
              },
              ...(bar.codeMode
                ? [
                    {
                      id: "commit",
                      fact: <CommitRef capabilities={capabilities} address={address} commit={version.commit} />,
                    },
                    {
                      id: "state",
                      fact: (
                        <BuildState
                          capabilities={capabilities}
                          address={address}
                          build={check}
                          place={check?.place}
                          link
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        }
      >
        {info != null && <InfoMenu name={`version ${String(version.number)}`} info={info} app={bar.about.version} />}
      </PageHeader>
      <div className={REVIEW}>
        <div className="flex flex-col gap-4">
          <PageTabs capabilities={capabilities} label="Version views" current={view} tabs={VIEW_TABS} onTab={setView} />
          {check != null && isActive(check) && (
            <StateBanner tone="default" building>
              <span className={`font-medium ${TONE_COLOR.default}`}>Building this version</span>.
            </StateBanner>
          )}
          {check == null && (
            <NoBuildBanner
              capabilities={capabilities}
              title="This version has no build"
              address={address}
              commit={version.commit}
              retryable={retryable}
            />
          )}
          {view === "videos" ? (
            <VideoList
              capabilities={capabilities}
              address={address}
              current={current}
              codeMode={bar.codeMode}
              build={false}
            />
          ) : (
            <>
              <VideoChanges
                capabilities={capabilities}
                address={address}
                changes={changes}
                codeMode={bar.codeMode}
                base={base}
              />
              {bar.codeMode && base.kind === "version" && (
                <section aria-label="Code diff" className="flex flex-col gap-2">
                  <Text variant="heading">Code diff against {versionName(base)}</Text>
                  <ArtifactsScope capabilities={capabilities}>
                    <BranchDiff address={address} base={base.commit} head={version.source} />
                  </ArtifactsScope>
                </section>
              )}
            </>
          )}
        </div>
        {bar.codeMode && (
          <CommitsRow
            capabilities={capabilities}
            address={address}
            branch={version.draft}
            title={plural(version.squashed.length, "commit", "commits")}
            commits={version.squashed}
            startOpen={false}
          />
        )}
        {bar.codeMode && (
          <dl className={FACTS}>
            <dt className="text-kumo-subtle">Reviewed commit</dt>
            <dd>
              <CommitRef capabilities={capabilities} address={address} commit={version.source} />
            </dd>
          </dl>
        )}
      </div>
    </Shell>
  );
}

/** An error answer of the web app: the shell, the top bar, the HTTP status, the message, and the ways to go on: the
 * page that the person came from, and the home page. */
export function Error({
  capabilities,
  bar,
  head,
  status,
  message,
  back,
}: ErrorProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <Text variant="heading" size="lg" as="h1">
        Error {String(status)}
      </Text>
      <p className="text-lg leading-6 text-kumo-subtle">{message}</p>
      <div className="flex gap-2">
        {back != null && (
          <LinkButton variant="primary" href={back} onClick={(event) => follow(capabilities, event, back)}>
            Go back
          </LinkButton>
        )}
        <LinkButton
          variant={back == null ? "primary" : "secondary"}
          href={bar.home}
          onClick={(event) => follow(capabilities, event, bar.home)}
        >
          Home
        </LinkButton>
      </div>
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
      <Text variant="secondary">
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

/** The page of a published video of a public project, for anyone with its link: the top bar with Sign in, the player,
 * then the title and the description. Only for a listed project, the bar has the playlist and the next video. */
export function Watch({
  capabilities,
  bar,
  head,
  frame,
  playlist,
  next,
}: WatchProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { title, description } = head;
  return (
    <div className={`min-h-dvh bg-page-canvas ${PAGE}`}>
      <div className="flex h-[calc(100dvh-4rem)] flex-col">
        <PageHead head={head} />
        <TopBar
          capabilities={capabilities}
          full
          data={bar}
          playlist={playlist}
          next={next}
          onNavigate={(href) => visitHref(capabilities, href)}
          onCopy={(text) => capabilities.clipboard.writeText(text)}
        />
        <main className="grid min-h-0 flex-1">
          <VideoFrame key={frame} capabilities={capabilities} title={title} src={frame} full />
        </main>
      </div>
      <div className="max-w-[960px] px-4 py-4 medium:px-aula-6 wide:px-aula-3">
        <PageHeader
          title={title}
          below={description != null && <p className="m-0 text-[17px] leading-6 wrap-anywhere">{description}</p>}
        />
      </div>
    </div>
  );
}

/** The page of the changes of one video of a draft or of a version. */
export function VideoDiff({
  capabilities,
  bar,
  head,
  video,
  changes,
  from,
  base,
}: VideoDiffProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { link } = video;
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader
        type="Changes of a video"
        title={video.title}
        stacked
        below={
          <p className="m-0 text-kumo-subtle">
            {from.kind === "draft" ? "from the draft" : "in"}{" "}
            <Link variant="plain" render={<InertiaLink capabilities={capabilities} {...pageLink(from.href)} />}>
              {from.name}
            </Link>
          </p>
        }
      >
        {link != null && (
          <LinkButton variant="secondary" size="lg" href={link} onClick={(event) => follow(capabilities, event, link)}>
            Watch
          </LinkButton>
        )}
      </PageHeader>
      <section aria-label="Changes" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Text variant="heading">{changesHeading(base)}</Text>
          <p>
            {base.kind === "version" ? videoChangesLine(video) : plural(video.chapters.length, "chapter", "chapters")}
          </p>
        </div>
        <LayerCard className="px-4 pt-3 pb-1">
          <VideoChapterChanges capabilities={capabilities} video={video} codeMode={bar.codeMode} many={changes.many} />
        </LayerCard>
      </section>
    </Shell>
  );
}

/** The component of each page, by the name that the server gives. */
export const pages = {
  Authorize,
  Playlist,
  Videos,
  Welcome,
  ListedHome,
  Project,
  Code,
  Branches,
  Branch,
  Commits,
  Commit,
  Builds,
  ProjectBuilds,
  Activity,
  People,
  Build,
  History,
  ProjectSettings,
  Version,
  Video,
  Watch,
  ListedProject,
  ListedPlaylist,
  VideoDiff,
  Error,
};
