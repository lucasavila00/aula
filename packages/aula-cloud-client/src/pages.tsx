// The pages of the web app: each shows the props that its route of the server gives
// (src/web.ts). The home page shows each project as one panel, with one row for each playlist, and
// its button New project opens the dialog that creates a project. The page of a project has tabs
// for its published videos, its drafts, its history (the versions of main), the MP4 files (Downloads) and its settings, and its
// code and builds with code mode on. A video opens at its published link, in the player of its aula version. code.tsx has the
// code browser and the changed files. The list of playlists is `Playlists` of aula-ui
// (#2155), at its small size. Each card shows the thumbnail that the build stored.
//
// Each move between pages of the app is an Inertia visit (#2246), through the `inertia` capability
// of the bag (capabilities.ts) that each page gets as its `capabilities` prop and passes down: a
// `InertiaLink` of aula-inertia, `navigate` (the `onNavigate` of the top bar, the `onPlay` of the
// playlist, a click on a table row), and the actions of `cloudApp` (`useAction`, or
// `capabilities.inertia.post`). Only a move out of the app (sign in, sign out) loads a document.
import type { Capabilities } from "@beff/diy";
import {
  Badge,
  Banner,
  Button,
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
import { usePage } from "@inertiajs/react";
import { CaretDownIcon, DownloadSimpleIcon, FolderOpenIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { PageLink } from "aula-inertia";
import { InertiaLink, navigate, useAction } from "aula-inertia/react";
import { useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { cloudApp, type CloudDecl } from "./app.ts";
import { BuildButtons } from "./active-build.tsx";
import { CodeBrowser, CodeDiff } from "./code.tsx";
import type {
  ActivityProps,
  ActivityRow,
  AuthorizeProps,
  BranchProps,
  BranchesProps,
  BuildsProps,
  CodeChanges,
  CodeProps,
  CommitProps,
  CommitsProps,
  DownloadsProps,
  ErrorProps,
  HistoryProps,
  IssuesProps,
  Level,
  NarrationUrlsProps,
  PeopleProps,
  PersonRow,
  PlaylistProps,
  ProjectHead,
  TabVideos,
  BuildProps,
  Base,
  BuildRow,
  CommitRow,
  ProjectBuildsProps,
  ProjectProps,
  ProjectSettingsProps,
  Squashed,
  TopBarData,
  VersionProps,
  VideoDiffProps,
  VideoProps,
  WatchProps,
  OrgsProps,
  WelcomeProps,
  ListedHomeProps,
  PageHead,
  ListedPlaylistProps,
  ListedProjectProps,
  VideosProps,
} from "./generated/contract.ts";
import {
  actorOf,
  codeLink,
  dayName,
  dayTime,
  hour,
  isActive,
  plural,
  shortTime,
  videoChangesLine,
} from "./page-texts.ts";
import { Annotations, DraftErrors } from "./annotations.tsx";
import { BuildReport } from "./build-report.tsx";
import { DoneByLine, Person } from "./done-by.tsx";
import { BranchBuilds, BuildsList, BuildTime, QueueAndBuilds } from "./builds-table.tsx";
import { DownloadsList } from "./downloads-table.tsx";
import { DraftBadge } from "./draft-badge.tsx";
import { TopBar, type TopBarProps } from "./top-bar.tsx";
import type {
  AppearanceCapability,
  CalendarCapability,
  CloudInertiaCapability,
  CloudShellCapability,
  HttpCapability,
} from "./capabilities.ts";
import { ArchivedBadge } from "./archived-badge.tsx";
import { ConnectDialog, ConnectSteps, FirstVideo } from "./agent-steps.tsx";
import { changesHeading, VideoChapterChanges, VideoChanges } from "./changes.tsx";
import { VideoIssues } from "./issues.tsx";
import { useWayBack } from "./way-back.tsx";
import { DraftComments } from "./draft-comments.tsx";
import { DraftIssues, DraftIssuesLine, DraftVideoIssues } from "./draft-issues.tsx";
import { DraftLink } from "./draft-link.tsx";
import { InfoMenu } from "./info-menu.tsx";
import { follow } from "./links.ts";
import { CreateOrgDialog, NewProjectDialog, RenameOrgDialog } from "./name-dialog.tsx";
import { Icon } from "aula-ui/icon";
import { PageHeader } from "aula-ui/page-header";
import { PageAfterControls, PageControls } from "./page-controls.tsx";
import { PlaylistPage } from "aula-ui/playlist-page";
import { FactsLine } from "./facts-line.tsx";
import { BranchRef, BuildStateLabel, CommitRef, stateText, WarningBadge } from "./git-parts.tsx";
import { CommitBuilds } from "./commit-builds.tsx";
import { CommitsTable } from "./commits-table.tsx";
import { ItemHead } from "./item-head.tsx";
import { LocalTime } from "./local-time.tsx";
import { RetryButton } from "./retry-button.tsx";
import { RowsPart, WHOLE_ROW } from "./part.tsx";
import { ProjectIssues } from "./project-issues.tsx";
import { AskAgent } from "./prompt-dialog.tsx";
import { NarrationUrlsList } from "./narration-urls.tsx";
import { buildPrompt, NEW_NARRATION_URL } from "./prompts.ts";
import { clockOf } from "./clock.ts";
import { NewIssueDialog } from "./new-issue-dialog.tsx";
import { NewThreadDialog } from "./new-thread-dialog.tsx";
import { useField } from "./reason-dialog.tsx";
import { onPlayer, PLAYER_FRAME, type PlayerHeard, sendMode, sendTakes } from "./player-messages.ts";
import {
  PLAYLIST_STRINGS,
  PlaylistRows,
  ProjectBox,
  ProjectCountsLine,
  ProjectPanel,
  videoOfList,
} from "./project.tsx";
import { SettingsSections } from "./project-settings.tsx";
import { ReloadWhileBuilding } from "./reload-while-building.tsx";
import { RenameDialog } from "./rename-dialog.tsx";
import { ListedRows } from "./listed.tsx";
import { DocumentHead } from "./document-head.tsx";
import { ShareButton } from "./share.tsx";
import { VISIBILITY } from "./visibility.ts";
import { CodeId, VideoList } from "./videos.tsx";

/** The look of every page of the app: the mockup's 14 px/20 px text on Kumo's light tokens. */
const PAGE = "font-app text-[14px] leading-5 text-kumo-default";
/** The focus ring of every control of a page: 2 px, 2 px out, in the brand colour. */
const FOCUS =
  "[:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-solid [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-kumo-brand";
/** A list of names and values, with a long id that breaks at the edge of the screen. */
const FACTS = "grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5 wrap-anywhere";
/** The focus ring of a link in a box that cuts what is out of it (a list with round corners): the ring is
 * inside the link. */
const FOCUS_INSIDE = "focus-visible:-outline-offset-2";
/** The shell of the pages: one column of 1360 px with the gutter of the mockup. */
const SHELL = "mx-auto flex max-w-[1360px] flex-col gap-6 px-10 pt-8 pb-16 upto640:gap-4 upto640:px-4 upto640:pt-5";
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

/** What the profile menu of the bar does. A page of no organization of the person has no settings. After a change of a
 * setting, the server sends the browser back to the page `back` (303): Inertia loads its new props and keeps the open
 * menu. */
const profileActions = (
  capabilities: Capabilities<CloudInertiaCapability>,
  { org }: TopBarData,
  back: string,
): Pick<TopBarProps, "onSignOut" | "onCodeModeChange" | "onShowArchivedChange"> => {
  /** Ends the session in the app and at the issuer. */
  const onSignOut = (): void => void capabilities.inertia.post("/actions/sign-out", {}, {});
  if (org == null) return { onSignOut };
  const stays = { preserveState: true, preserveScroll: true };
  return {
    onSignOut,
    onCodeModeChange: (codeMode) =>
      void capabilities.inertia.post("/{org}/actions/code-mode", { org }, { codeMode, back }, stays),
    onShowArchivedChange: (shown) =>
      void capabilities.inertia.post(
        "/{org}/actions/archived-projects",
        { org },
        { showArchived: shown, back },
        stays,
      ),
  };
};

/** One tab. With a link it is a page; without one it is a state of the page (ADR 48). */
type TabItem<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly link?: PageLink<CloudDecl> | null | undefined;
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
        // The row scrolls, so it cuts what is out of it. Its space at the top and the two ends holds the
        // focus ring, which Kumo draws 2 px out of the tab.
        listClassName="h-9.5 px-0.5 pt-2"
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

type HomeTab = "projects" | "activity" | "people" | "narrationUrls" | "builds";

/** The tabs of the home pages: Projects, Activity and People, Narration URLs for who makes them, then Builds with code mode
 * on. */
function HomeTabs({
  capabilities,
  org,
  bar: { codeMode, narrationUrls },
  current,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly bar: TopBarData;
  readonly current: HomeTab;
}) {
  const tabs: TabItem<HomeTab>[] = [
    { id: "projects", link: { to: "/{org}", params: { org } }, label: "Projects" },
    { id: "activity", link: { to: "/{org}/activity", params: { org } }, label: "Activity" },
    { id: "people", link: { to: "/{org}/people", params: { org } }, label: "People" },
  ];
  if (narrationUrls)
    tabs.push({
      id: "narrationUrls",
      link: { to: "/{org}/narration-urls", params: { org } },
      label: "Narration URLs",
    });
  const codeTabs: TabItem<HomeTab>[] = [
    { id: "builds", link: { to: "/{org}/builds", params: { org } }, label: "Builds" },
  ];
  // The tab of this page stays when a person turns code mode off on it.
  tabs.push(...codeTabs.filter(({ id }) => codeMode || id === current));
  return <PageTabs capabilities={capabilities} label="Home tabs" current={current} tabs={tabs} />;
}

type ProjectTab = "videos" | "code" | "branches" | "issues" | "builds" | "history" | "downloads" | "settings";

/** A page of the app: the top bar, then the page on its grey background. */
function Shell({
  capabilities,
  bar,
  head,
  children,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly bar: TopBarData;
  readonly head: PageHead;
  readonly children: ReactNode;
}) {
  const { url } = usePage();
  return (
    <div className="min-h-dvh bg-page-canvas">
      <DocumentHead head={head} />
      <TopBar
        capabilities={capabilities}
        data={bar}
        onNavigate={(href) => navigate(capabilities, { href })}
        {...profileActions(capabilities, bar, url)}
        onCopy={(text) => capabilities.clipboard.writeText(text)}
      />
      <main className={`app-page ${PAGE} ${SHELL} ${FOCUS}`}>{children}</main>
    </div>
  );
}

/** A tab of a project: the name of the project with its counts, its tabs (Videos, Drafts, Issues, History, Downloads,
 * then Code and Builds with code mode on, then Settings), then the content of the tab. */
function ProjectShell({
  capabilities,
  bar,
  head,
  project: { org, address, name, visibility, archived, share, counts, openDrafts, openIssues },
  tab,
  children,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly bar: TopBarData;
  readonly head: PageHead;
  readonly project: ProjectHead;
  readonly tab: ProjectTab;
  readonly children: ReactNode;
}) {
  const params = { org, address };
  const tabs: TabItem<ProjectTab>[] = [
    { id: "videos", link: { to: "/{org}/projects/{address}", params }, label: "Videos" },
    {
      id: "branches",
      link: { to: "/{org}/projects/{address}/drafts", params },
      label: "Drafts",
      counter: { count: openDrafts, name: `Drafts, ${String(openDrafts)} open` },
    },
    {
      id: "issues",
      link: { to: "/{org}/projects/{address}/issues", params },
      label: "Issues",
      counter: { count: openIssues, name: `Issues, ${String(openIssues)} open` },
    },
    { id: "history", link: { to: "/{org}/projects/{address}/history", params }, label: "History" },
    { id: "downloads", link: { to: "/{org}/projects/{address}/downloads", params }, label: "Downloads" },
  ];
  const codeTabs: TabItem<ProjectTab>[] = [
    { id: "code", link: { to: "/{org}/projects/{address}/tree", params }, label: "Code" },
    { id: "builds", link: { to: "/{org}/projects/{address}/builds", params }, label: "Builds" },
  ];
  // The tab of this page stays when a person turns code mode off on it.
  tabs.push(...codeTabs.filter(({ id }) => bar.codeMode || id === tab));
  // Nobody changes an archived project.
  if (!bar.archived)
    tabs.push({ id: "settings", link: { to: "/{org}/projects/{address}/settings", params }, label: "Settings" });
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
        below={
          <ProjectCountsLine
            codeMode={bar.codeMode}
            org={org}
            address={address}
            counts={counts}
            archived={archived}
          />
        }
      >
        {share == null ? null : <ShareButton title={name} share={share} large />}
      </PageHeader>
      <PageTabs capabilities={capabilities} label="Project tabs" current={tab} tabs={tabs} />
      {children}
    </Shell>
  );
}

/** A video in the player of its aula version, in a frame. The name of the frame gives the
 * player the mode of the page before its first paint. The mode can change before the player listens, so a frame
 * that loaded gets it again. */
function VideoFrame({
  capabilities,
  title,
  src,
  full,
  takes,
  heard,
}: {
  capabilities: Capabilities<AppearanceCapability>;
  title: string;
  src: string;
  full?: boolean | null | undefined;
  /** What a person can write: the player shows its write button. */
  takes?: VideoProps["takes"] | null | undefined;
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
      onLoad={({ currentTarget: frame }) => {
        sendMode(frame, mode());
        if (takes != null) sendTakes(frame, takes);
      }}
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
  org,
  orgName,
  app,
  connector,
  projects,
}: VideosProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const [creating, setCreating] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const { url } = usePage();
  const button = (
    <Button variant="primary" size="lg" onClick={() => setCreating(true)}>
      New project
    </Button>
  );
  const menu = bar.level === "admin" && (
    <MoreMenu name={orgName}>
      <DropdownMenu.Item onClick={() => setRenaming(true)}>Rename</DropdownMenu.Item>
    </MoreMenu>
  );
  const tabs = <HomeTabs capabilities={capabilities} org={org} bar={bar} current="projects" />;
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      {projects.length === 0 ? (
        <>
          <PageHeader type={orgName} title="Projects">
            {menu}
          </PageHeader>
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
          <PageHeader type={orgName} title="Projects" stacked>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="lg" onClick={() => setConnecting(true)}>
                Connect your agent
              </Button>
              {button}
              {menu}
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
      <NewProjectDialog
        capabilities={capabilities}
        org={org}
        app={app}
        open={creating}
        onOpenChange={setCreating}
      />
      <RenameOrgDialog
        capabilities={capabilities}
        org={org}
        name={orgName}
        app={app}
        back={url}
        open={renaming}
        onOpenChange={setRenaming}
      />
    </Shell>
  );
}

/** The home page of a person with no sign-in, when a listed project has a published video: these projects. */
export function ListedHome({
  capabilities,
  bar,
  head,
  org,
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
            "/{org}/actions/projects/show",
            { org },
            { cursor },
            { only: ["projects"], preserveState: true },
          )
        }
      />
    </Shell>
  );
}

/** The page `/`: the organizations of the person. */
export function Orgs({
  capabilities,
  bar,
  head,
  app,
  canCreate,
  orgs,
}: OrgsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const [creating, setCreating] = useState(false);
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Your organizations" stacked>
        {canCreate && (
          <Button variant="primary" size="lg" onClick={() => setCreating(true)}>
            Create organization
          </Button>
        )}
      </PageHeader>
      {orgs.length === 0 ? (
        <Empty title="No organization yet" description="An organization has the projects of a team or of one person." />
      ) : (
        <LayerCard render={<ul />}>
          {orgs.map(({ name, href }) => (
            <li key={href} className="px-4 py-3">
              <InertiaLink capabilities={capabilities} href={href}>
                {name}
              </InertiaLink>
            </li>
          ))}
        </LayerCard>
      )}
      <CreateOrgDialog capabilities={capabilities} app={app} open={creating} onOpenChange={setCreating} />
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
  playlists,
}: ProjectProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { address, name } = project;
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="videos">
      {playlists.length === 0 && bar.archived ? (
        <Empty title="No video" />
      ) : playlists.length === 0 ? (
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
            playlists={playlists}
            archived={project.archived}
            headingLevel={2}
          />
        </LayerCard>
      )}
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
  const { org, address } = project;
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
                  to: "/{org}/projects/{address}/drafts/{...branch}",
                  params: { org, address, branch: draft.branch },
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
                            <BuildStateLabel
                              capabilities={capabilities}
                              org={org}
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
                            <BranchRef
                              capabilities={capabilities}
                              org={org}
                              address={address}
                              branch={draft.branch}
                            />
                          </span>
                        )}
                      </span>
                    </Table.Cell>
                    {bar.codeMode && (
                      <Table.Cell className="upto640:hidden">
                        <BranchRef capabilities={capabilities} org={org} address={address} branch={draft.branch} />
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

/** The Issues tab: the issues of all the videos of the project, the open or the closed ones, the newest first. */
export function Issues({
  capabilities,
  bar,
  head,
  project,
  ...list
}: IssuesProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="issues">
      <ProjectIssues
        capabilities={capabilities}
        codeMode={bar.codeMode}
        org={project.org}
        address={project.address}
        archived={bar.archived}
        open={project.openIssues}
        {...list}
      />
    </ProjectShell>
  );
}

/** The color of the title and of the icon of a `StateBanner`. */
const TONE_COLOR = { error: "text-kumo-danger", alert: "text-kumo-warning", default: "text-kumo-info" } as const;

/** The banner of the state of a build, on the page of a draft, of a version, of a commit and of a build. `building`: the
 * build waits or runs, and the icon is a spinner. On a phone, the action is below the text. */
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
      className="text-[14px] leading-5 text-kumo-default upto640:[&>div]:flex-col upto640:[&>div]:items-start"
      icon={
        building === true ? (
          <span aria-hidden="true" className={`mt-0.5 block shrink-0 ${TONE_COLOR[tone]}`}>
            <Loader size="sm" />
          </span>
        ) : (
          <WarningCircleIcon size={16} aria-hidden="true" className={`mt-0.5 shrink-0 ${TONE_COLOR[tone]}`} />
        )
      }
      description={<span className="wrap-anywhere">{children}</span>}
      action={action}
    />
  );
}

/** The banner of a commit, or of a build of a commit, that is not the newest one of its draft. */
function NewerCommit({
  capabilities,
  org,
  address,
  newest: { commit, subject },
  action,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly newest: Squashed;
  readonly action?: ReactNode | null | undefined;
}) {
  return (
    <StateBanner tone="default" action={action}>
      The draft has a newer commit:{" "}
      <CommitRef capabilities={capabilities} org={org} address={address} commit={commit} />{" "}
      <Link
        variant="plain"
        render={
          <InertiaLink
            capabilities={capabilities}
            to="/{org}/projects/{address}/commit/{commit}"
            params={{ org, address, commit }}
          />
        }
      >
        {subject}
      </Link>
    </StateBanner>
  );
}

/** The banner of a draft or of a version whose commit has no build, with Retry when the commit can get one. */
function NoBuildBanner({
  capabilities,
  title,
  org,
  address,
  commit,
  retryable,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly title: string;
  readonly org: string;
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
          <RetryButton
            capabilities={capabilities}
            org={org}
            address={address}
            commit={commit}
            back={url}
            size="sm"
          />
        )
      }
    >
      <span className={`font-medium ${TONE_COLOR.default}`}>{title}</span>.{children}
    </StateBanner>
  );
}

/** What code mode adds to the head of a draft and of a version: the state of the newest build of its commit, the commit
 * and the branch. */
const gitFacts = (
  capabilities: Capabilities<CloudInertiaCapability>,
  {
    org,
    address,
    build,
    commit,
    branch,
  }: {
    readonly org: string;
    readonly address: string;
    readonly build: BuildRow | null | undefined;
    readonly commit: string;
    readonly branch: string;
  },
) => [
  {
    id: "state",
    fact: (
      <BuildStateLabel
        capabilities={capabilities}
        org={org}
        address={address}
        build={build}
        place={build?.place}
        link
      />
    ),
  },
  { id: "commit", fact: <CommitRef capabilities={capabilities} org={org} address={address} commit={commit} /> },
  { id: "branch", fact: <BranchRef capabilities={capabilities} org={org} address={address} branch={branch} /> },
];

/** The column of a draft page and of a version page: 24 px between its parts. */
const REVIEW = "flex flex-col gap-6 upto640:gap-5";

/** A tab of a draft page and of a version page: a state of the page in the browser (ADR 48). Only a draft has comments and
 * issues. */
type PageView = "changes" | "videos" | "comments" | "issues" | "commits" | "builds";

/** The tabs of a draft page and of a version page. The page has the data of all of them. */
const viewTabs = (
  codeMode: boolean,
  commitCount: number,
  ofDraft: readonly TabItem<PageView>[],
): readonly TabItem<PageView>[] => [
  { id: "changes", label: "Changes" },
  { id: "videos", label: "Videos" },
  ...ofDraft,
  ...(codeMode
    ? ([
        {
          id: "commits",
          label: "Commits",
          counter: { count: commitCount, name: plural(commitCount, "commit", "commits") },
        },
        { id: "builds", label: "Builds" },
      ] as const)
    : []),
];

/** The tab on the screen: a person can turn code mode off on one of its tabs. */
const shownView = (view: PageView, codeMode: boolean): PageView =>
  !codeMode && (view === "commits" || view === "builds") ? "changes" : view;

/** The tab Commits of a draft and of a version. */
function CommitsView({
  capabilities,
  org,
  address,
  branch,
  commits,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly org: string;
  readonly address: string;
  /** The branch of the draft. */
  readonly branch: string;
  readonly commits: readonly CommitRow[];
}) {
  return (
    <section aria-label="Commits" className="flex flex-col items-start gap-4 *:w-full">
      {commits.length === 0 ? (
        <Empty title="No new commit" description="Each commit of this draft is in a version." />
      ) : (
        <CommitsTable
          capabilities={capabilities}
          label="Commits"
          org={org}
          address={address}
          commits={commits}
          codeMode={true}
        />
      )}
      <p className="m-0">
        <Link
          variant="plain"
          render={
            <InertiaLink
              capabilities={capabilities}
              to="/{org}/projects/{address}/commits/{...branch}"
              params={{ org, address, branch }}
            />
          }
        >
          All commits of the branch
        </Link>
      </p>
    </section>
  );
}

/** The changes of the code of a draft or of a version, from its base. */
function ChangedCode({
  capabilities,
  org,
  address,
  base,
  changes,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly base: Base;
  readonly changes: CodeChanges | null | undefined;
}) {
  return (
    <section aria-label="Code changes" className="flex flex-col gap-2">
      {base.kind === "version" ? (
        <>
          <Text variant="heading">
            Code changes from version {String(base.number)}{" "}
            <CommitRef capabilities={capabilities} org={org} address={address} commit={base.commit} />
          </Text>
          {changes != null && <CodeDiff changes={changes} />}
        </>
      ) : (
        <>
          <Text variant="heading">Code changes</Text>
          <Empty title="No base commit" description="The draft has no earlier version." />
        </>
      )}
    </section>
  );
}

/** The banner of a draft whose head build did not pass, or passed with warnings: what the head build does, as a
 * link to its page, and, on the Videos tab, the build whose videos the list shows. */
function HeadBanner({
  capabilities,
  org,
  address,
  commit,
  retryable,
  check,
  current,
  videos,
  codeMode,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  org: string;
  address: string;
  commit: string;
  retryable: boolean;
  check: BranchProps["check"];
  current: TabVideos | null | undefined;
  videos: boolean;
  codeMode: boolean;
}) {
  const passed = check?.state === "passed";
  const warnings = passed ? check.warningCount : 0;
  if (passed && warnings === 0) return null;
  const failed = check != null && isBroken(check);
  const building = check != null && isActive(check);
  const title =
    warnings > 0
      ? `The newest build passed with ${plural(warnings, "warning", "warnings")}`
      : building
        ? check.state === "queued"
          ? "The newest push waits for its turn"
          : "Building the newest push"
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
            <CommitRef capabilities={capabilities} org={org} address={address} commit={current.commit} />)
          </>
        )}
        .
      </>
    ) : null;
  if (check == null) {
    return (
      <NoBuildBanner
        capabilities={capabilities}
        title="The newest push has no build"
        org={org}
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
        to="/{org}/projects/{address}/builds/{commit}/{n}"
        params={{ org, address, commit: check.commit, n: check.n }}
        className={`font-medium underline underline-offset-2 ${TONE_COLOR[tone]}`}
      >
        {title}
      </InertiaLink>
      .{below}
    </StateBanner>
  );
}

/** The actions of a draft. **Publish** is the main one. The other ones are in a menu, with Info. When nobody
 * can publish the draft, **Publish** is disabled, and the reason is below the title. A draft of an archived project has only Info. */
function DraftActions({
  capabilities,
  draft: { bar, org, address, branch, commit, name, state, notPublishable, base, info },
  openComments,
  onComments,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly draft: Pick<
    BranchProps,
    "bar" | "org" | "address" | "branch" | "commit" | "name" | "state" | "notPublishable" | "base" | "info"
  >;
  /** The number of the open comments on the draft. */
  readonly openComments: number;
  /** Shows the comments. */
  readonly onComments: () => void;
}) {
  const publish = useAction(capabilities, "/{org}/actions/draft/publish", { org });
  const close = useAction(capabilities, "/{org}/actions/draft/close", { org });
  const rename = useAction(capabilities, "/{org}/actions/draft/rename", { org });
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
          disabled={notPublishable != null}
          loading={publish.pending}
          onClick={() =>
            void publish.submit(
              { address, branch, commit, base: base.kind === "version" ? base.commit : null },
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
 * the Videos of its newest passed build, its Comments, and the Issues that it closes), and in code mode the commits that Publish squashes.
 * Code mode adds the ids, the commit hash and the code diff against its reviewed base. */
export function Branch({
  capabilities,
  bar,
  head,
  org,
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
  errors,
  retryable,
  builds,
  commits,
  commitCount,
  current,
  changes,
  base,
  codeChanges,
  notPublishable,
  newLinks,
  refused,
  issues,
  threads,
  takesComment,
  info,
}: BranchProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const [chosen, setView] = useState<PageView>("changes");
  const view = shownView(chosen, bar.codeMode);
  const views = useRef<HTMLDivElement>(null);
  const openComments = threads.filter((thread) => thread.open).length;
  const tabs = viewTabs(bar.codeMode, commitCount, [
    {
      id: "comments",
      label: "Comments",
      counter:
        openComments === 0
          ? null
          : { count: openComments, name: plural(openComments, "open comment", "open comments") },
    },
    {
      id: "issues",
      label: "Issues",
      counter: issues.length === 0 ? null : { count: issues.length, name: plural(issues.length, "issue", "issues") },
    },
  ]);
  const when = (
    <time dateTime={time} title={shortTime(time)}>
      {dayTime(time)}
    </time>
  );
  const show = (next: PageView): void => {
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
                <DoneByLine what="Closed" by={closed} />
              ) : version == null ? null : (
                <>
                  Published as{" "}
                  <Link
                    variant="plain"
                    render={
                      <InertiaLink
                        capabilities={capabilities}
                        to="/{org}/projects/{address}/history/{version}"
                        params={{ org, address, version }}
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
                  ? gitFacts(capabilities, {
                      org,
                      address,
                      build: builds.find((build) => build.commit === commit),
                      commit,
                      branch,
                    })
                  : []),
                { id: "author", fact: <Person email={author} /> },
                { id: "time", fact: when },
              ]}
            />
            {state !== "published" && !bar.archived && (
              <>
                {notPublishable != null && (
                  <p className="m-0 text-[14px] text-kumo-subtle first-letter:uppercase">{notPublishable}</p>
                )}
                <DraftIssuesLine issues={issues} onIssues={() => show("issues")} />
              </>
            )}
          </>
        }
      >
        <DraftActions
          capabilities={capabilities}
          draft={{ bar, org, address, branch, commit, name, state, notPublishable, base, info }}
          openComments={openComments}
          onComments={() => show("comments")}
        />
      </PageHeader>
      <div className={REVIEW}>
        {refused != null && <Banner variant="error" description={refused} />}
        {((check != null && isActive(check)) || builds.some(isActive)) && <ReloadWhileBuilding />}
        {bar.codeMode && check != null && errors.length > 0 && (
          <DraftErrors
            capabilities={capabilities}
            archived={bar.archived}
            build={{ ...check, id: `${address}@${check.commit}/${String(check.n)}`, org, address, branch }}
            errors={errors}
          />
        )}
        <div ref={views} tabIndex={-1} className="flex flex-col gap-4">
          <PageTabs capabilities={capabilities} label="Draft views" current={view} tabs={tabs} onTab={setView} />
          <HeadBanner
            capabilities={capabilities}
            org={org}
            address={address}
            commit={commit}
            retryable={retryable}
            check={check}
            current={current}
            videos={view === "videos"}
            codeMode={bar.codeMode}
          />
          {newLinks.length > 0 && (
            <StateBanner tone="alert">
              {newLinks.length === 1
                ? `Publish changes the link of the video ${newLinks.join()}. The old link then opens nothing.`
                : `Publish changes the links of these videos: ${newLinks.join(", ")}. The old links then open nothing.`}
            </StateBanner>
          )}
          {view === "comments" ? (
            <DraftComments
              capabilities={capabilities}
              codeMode={bar.codeMode}
              draft={{ org, address, branch, threads, takesComment }}
              belowVideo={false}
            />
          ) : view === "issues" ? (
            <DraftIssues
              capabilities={capabilities}
              codeMode={bar.codeMode}
              draft={{ org, address, branch, state, issues }}
              archived={bar.archived}
            />
          ) : view === "videos" ? (
            <VideoList
              capabilities={capabilities}
              org={org}
              address={address}
              current={current}
              codeMode={bar.codeMode}
              build={check?.state === "passed"}
            />
          ) : view === "commits" ? (
            <CommitsView
              capabilities={capabilities}
              org={org}
              address={address}
              branch={branch}
              commits={commits}
            />
          ) : view === "builds" ? (
            <BranchBuilds capabilities={capabilities} builds={builds} />
          ) : (
            <>
              <VideoChanges
                capabilities={capabilities}
                org={org}
                address={address}
                changes={changes}
                codeMode={bar.codeMode}
                base={base}
              />
              {bar.codeMode && (
                <ChangedCode
                  capabilities={capabilities}
                  org={org}
                  address={address}
                  base={base}
                  changes={codeChanges}
                />
              )}
            </>
          )}
        </div>
      </div>
    </Shell>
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
  branches,
  tree,
  file,
}: CodeProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="code">
      {location == null ? (
        <Empty title="Nothing is published yet" description="The code shows when you publish a draft." />
      ) : (
        <CodeBrowser
          capabilities={capabilities}
          org={project.org}
          address={project.address}
          data={{ location, branches, tree, file }}
        />
      )}
    </ProjectShell>
  );
}

/** The commits of a draft, newest first, each with the person who pushed it and its time. Code mode
 * also shows the branch, the hash and the state of the build. The person of a commit of main
 * is who published it. */
export function Commits({
  capabilities,
  bar,
  head,
  org,
  address,
  projectName,
  name,
  branch,
  commits,
}: CommitsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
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
                    to="/{org}/projects/{address}/drafts/{...branch}"
                    params={{ org, address, branch }}
                  />
                }
              >
                {name}
              </Link>
            </>
          )}
        </Text>
        {bar.codeMode && !published && (
          <FactsLine
            facts={[
              {
                id: "branch",
                fact: <BranchRef capabilities={capabilities} org={org} address={address} branch={branch} />,
              },
              { id: "total", fact: plural(commits.total, "commit", "commits") },
            ]}
          />
        )}
      </div>
      {commits.items.length === 0 ? (
        <Empty
          title={published ? "Nothing is published yet" : "No change yet"}
          description={
            published ? "A draft becomes the published version when you publish it." : "This draft has no change yet."
          }
        />
      ) : (
        <CommitsTable
          capabilities={capabilities}
          label={published ? "Published versions" : "Commits"}
          org={org}
          address={address}
          commits={commits.items}
          codeMode={bar.codeMode}
        />
      )}
      <PageControls
        page={commits}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/{org}/actions/commits/show",
            { org },
            { address, branch, cursor },
            { only: ["commits"], preserveScroll: true, preserveState: true },
          )
        }
      />
    </Shell>
  );
}

/** One commit: what it is in one head, with the state of its newest build, and the changes of its videos. Code mode adds
 * its parent, its branch, its files, its builds, and the code diff against its parent. */
export function Commit({
  capabilities,
  bar,
  head,
  org,
  address,
  name,
  branch,
  commit,
  newest,
  changes,
  base,
  codeChanges,
  info,
  retryable,
}: CommitProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  // The body of a commit of main is the trailers of its version: ids, for code mode. Its line `Aula:` is
  // in Info.
  const body = branch !== "main" ? commit.body : bar.codeMode ? commit.body.replace(/^Aula: .*\n?/m, "") : "";
  const build = commit.builds[0];
  const { hash, parent } = commit;
  const files = cloudApp.href(codeLink({ org, address }, { ref: hash }));
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <ItemHead
        title={commit.subject}
        actions={
          <>
            {commit.video != null && <OpenVideo capabilities={capabilities} href={commit.video} />}
            {bar.codeMode && (
              <LinkButton
                variant="secondary"
                size="sm"
                icon={<FolderOpenIcon size={14} aria-hidden="true" />}
                href={files}
                onClick={(event) => follow(capabilities, event, files)}
              >
                Browse files
              </LinkButton>
            )}
            {info != null && <InfoMenu name={commit.subject} info={info} app={bar.about.version} />}
          </>
        }
      >
        {body !== "" && (
          <pre className="m-0 font-app text-[14px] leading-5 break-words whitespace-pre-wrap text-kumo-subtle">
            {body}
          </pre>
        )}
        <FactsLine
          facts={[
            {
              id: "state",
              fact: (
                <BuildStateLabel
                  capabilities={capabilities}
                  org={org}
                  address={address}
                  build={build}
                  place={bar.codeMode ? build?.place : null}
                  link
                />
              ),
            },
            ...(bar.codeMode
              ? [
                  {
                    id: "commit",
                    fact: (
                      <span className="whitespace-nowrap">
                        Commit{" "}
                        <CommitRef
                          capabilities={capabilities}
                          org={org}
                          address={address}
                          commit={hash}
                          link={false}
                        />
                      </span>
                    ),
                  },
                  ...(parent == null
                    ? []
                    : [
                        {
                          id: "parent",
                          fact: (
                            <span className="whitespace-nowrap">
                              Parent{" "}
                              <CommitRef capabilities={capabilities} org={org} address={address} commit={parent} />
                            </span>
                          ),
                        },
                      ]),
                  {
                    id: "branch",
                    fact: <BranchRef capabilities={capabilities} org={org} address={address} branch={branch} />,
                  },
                ]
              : []),
            ...(branch === "main"
              ? []
              : [
                  {
                    id: "draft",
                    fact: (
                      <DraftLink
                        capabilities={capabilities}
                        org={org}
                        address={address}
                        branch={branch}
                        name={name}
                      />
                    ),
                  },
                ]),
            { id: "author", fact: <Person email={commit.author} /> },
            { id: "time", fact: <LocalTime capabilities={capabilities} time={commit.time} /> },
          ]}
        />
      </ItemHead>
      {commit.builds.some(isActive) && <ReloadWhileBuilding />}
      {bar.codeMode && newest != null && (
        <NewerCommit capabilities={capabilities} org={org} address={address} newest={newest} />
      )}
      {bar.codeMode && (
        <CommitBuilds
          capabilities={capabilities}
          org={org}
          address={address}
          commit={hash}
          builds={commit.builds}
          retryable={retryable}
        />
      )}
      <VideoChanges
        capabilities={capabilities}
        org={org}
        address={address}
        changes={changes}
        codeMode={bar.codeMode}
        base={base}
      />
      {codeChanges != null && (
        <section aria-label="Changes of the code" className="flex flex-col gap-2">
          <Text variant="heading" as="h2">
            Changes of the code
          </Text>
          {codeChanges.files.length === 0 ? (
            <p className="m-0 text-kumo-subtle">This commit changes no file.</p>
          ) : (
            <CodeDiff changes={codeChanges} />
          )}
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
          href={row.href}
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
  org,
  activity,
}: ActivityProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const items = activity.items.map((row) => ({ row, local: capabilities.calendar.local(row.time) }));
  const dates = [...new Set(items.map(({ local }) => local.slice(0, 10)))];
  // Each new page of the list reads the day of now again.
  const lists = dates.map((date) => ({ date, name: dayName(date, capabilities.calendar.days()) }));
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Activity" />
      <HomeTabs capabilities={capabilities} org={org} bar={bar} current="activity" />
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
      <PageAfterControls
        page={activity}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/{org}/actions/activity/show",
            { org },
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
  org,
  person: { id, email, level, forced, lastAdmin, levelSet },
  refusal,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly person: PersonRow;
  /** The id of the line that says why the signed-in person cannot change a level. Null: they can. */
  readonly refusal: string | null | undefined;
}) {
  const fixedLine = useId();
  const fixed = forced ? "Set by the server" : lastAdmin ? "The only admin" : null;
  const reason = fixed == null ? refusal : fixedLine;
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
                "/{org}/actions/people/level",
                { org },
                { person: id, level: next },
                { preserveScroll: true, preserveState: true },
              );
            }}
          />
          {fixed != null && (
            <span className="whitespace-nowrap">
              <Text variant="secondary" as="span" id={fixedLine}>
                {fixed}
              </Text>
            </span>
          )}
        </div>
        {levelSet != null && (
          <div className="mt-1 max-w-80 text-kumo-subtle upto640:w-44">
            <DoneByLine what="Set" by={levelSet} />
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
  org,
  people,
}: PeopleProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const refusal = useId();
  const admin = bar.level === "admin";
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="People" />
      <HomeTabs capabilities={capabilities} org={org} bar={bar} current="people" />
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
                org={org}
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
            "/{org}/actions/people/show",
            { org },
            { cursor },
            { only: ["people"], preserveScroll: true, preserveState: true },
          )
        }
      />
    </Shell>
  );
}

/** The page of the narration URLs, only for an admin. It changes nothing: the agent of the admin makes and expires a
 * URL. */
export function NarrationUrls({
  capabilities,
  bar,
  head,
  org,
  urls,
}: NarrationUrlsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Narration URLs">
        <AskAgent capabilities={capabilities} prompt={NEW_NARRATION_URL} place="page" />
      </PageHeader>
      <HomeTabs capabilities={capabilities} org={org} bar={bar} current="narrationUrls" />
      <NarrationUrlsList capabilities={capabilities} urls={urls.items} />
      <PageAfterControls
        page={urls}
        onCursor={(cursor) =>
          void capabilities.inertia.post(
            "/{org}/actions/narration-urls/show",
            { org },
            { cursor },
            { only: ["urls"], preserveScroll: true, preserveState: true },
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
  org,
  queue,
  builds,
}: BuildsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Builds" />
      <HomeTabs capabilities={capabilities} org={org} bar={bar} current="builds" />
      <QueueAndBuilds capabilities={capabilities} org={org} queue={queue} builds={builds} />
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
      <BuildsList capabilities={capabilities} builds={builds} org={project.org} address={project.address} />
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
            to="/{org}/projects/{address}/history/{version}"
            params={{ org: build.org, address: build.address, version: build.version }}
          />
        }
      >
        version {String(build.version)}
      </Link>
    );
  }
  if (build.branch === "main") return "the published version";
  return (
    <DraftLink
      capabilities={capabilities}
      org={build.org}
      address={build.address}
      branch={build.branch}
      name={name}
    />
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
      <DropdownMenu.Content
        align="end"
        sideOffset={6}
        className="max-w-[min(420px,calc(100vw-16px))] min-w-[260px] font-app"
      >
        {attempts.map((attempt) => (
          <DropdownMenu.Item
            key={attempt.n}
            onClick={() =>
              navigate(capabilities, {
                to: "/{org}/projects/{address}/builds/{commit}/{n}",
                params: { org: attempt.org, address: attempt.address, commit: attempt.commit, n: attempt.n },
              })
            }
          >
            <span className="flex w-full items-center gap-2">
              <BuildStateLabel
                capabilities={capabilities}
                org={attempt.org}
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
  const { org, address } = build;
  const { commit, n, state } = newest;
  const href = cloudApp.href({
    to: "/{org}/projects/{address}/builds/{commit}/{n}",
    params: { org, address, commit, n },
  });
  const open = (
    <LinkButton variant="secondary" size="sm" href={href} onClick={(event) => follow(capabilities, event, href)}>
      Open the newest build
    </LinkButton>
  );
  if (commit !== build.commit) {
    return <NewerCommit capabilities={capabilities} org={org} address={address} newest={newest} action={open} />;
  }
  return (
    <StateBanner tone="default" action={open}>
      This is attempt {String(build.n)} of {String(attempts)} of this commit. The newest attempt {SAYS[state]}.
    </StateBanner>
  );
}

/** Why a build stopped or did not start: a person or the install is the cause, and not what the commit has. */
function NotTheCommit({
  state,
  errors,
  stoppedBy,
  codeMode,
}: Pick<BuildProps["build"], "errors" | "stoppedBy"> & {
  readonly state: "stopped" | "refused";
  readonly codeMode: boolean;
}) {
  if (stoppedBy != null) {
    return (
      <StateBanner tone="alert">
        <span className={`font-medium wrap-anywhere ${TONE_COLOR.alert}`}>{stoppedBy} stopped this build</span>
      </StateBanner>
    );
  }
  return (
    <StateBanner tone="alert">
      <span className={`font-medium ${TONE_COLOR.alert}`}>The server {state} this build</span>
      <span className="block wrap-anywhere whitespace-pre-line first-letter:uppercase">
        {errors.map(({ message }) => message).join("\n")}
      </span>
      {state === "stopped" && <span className="block">The {codeMode ? "commit is" : "videos are"} not the cause.</span>}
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
              <Table.Cell className="wrap-anywhere">
                <Link
                  variant="plain"
                  className="font-medium"
                  render={<InertiaLink capabilities={capabilities} href={link} />}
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
              <Table.Cell className="text-right whitespace-nowrap text-kumo-subtle tabular-nums">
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
 * warnings, its videos, **Ask agent**, and Retry when the newest build of the commit did not pass, or Move to top, Restart and Stop while it is not ended. Code mode adds the commit, the branch,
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
  newSentences,
  newCharacters,
  retryable,
}: BuildProps & { readonly capabilities: Capabilities<CloudShellCapability | HttpCapability | CalendarCapability> }) {
  const { codeMode } = bar;
  const { state, org, address, commit } = build;
  const active = isActive(build);
  const errors = state === "failed" ? build.errors : [];
  const copy = (text: string): void => void capabilities.clipboard.writeText(text);
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <ItemHead
        title={
          <span className="flex items-center gap-2.5">
            <BuildStateLabel
              capabilities={capabilities}
              org={org}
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
        }
        actions={
          <>
            {codeMode && attempts.length > 1 && (
              <Attempts capabilities={capabilities} build={build} attempts={attempts} />
            )}
            {!bar.archived && state === "failed" && (
              <AskAgent capabilities={capabilities} prompt={buildPrompt(build, errors)} place="page" />
            )}
            {active ? (
              <BuildButtons
                capabilities={capabilities}
                build={build}
                archived={bar.archived}
                back={cloudApp.href({
                  to: "/{org}/projects/{address}/builds/{commit}/{n}",
                  params: { org, address, commit, n: build.n },
                })}
              />
            ) : (
              retryable && (
                <RetryButton capabilities={capabilities} org={org} address={address} commit={commit} size="sm" />
              )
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
          </>
        }
      >
        {codeMode && (
          <p className="m-0 flex min-w-0 items-start gap-2">
            <CommitRef capabilities={capabilities} org={org} address={address} commit={commit} />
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
                  {build.warningCount > 0 && <WarningBadge count={build.warningCount} />}
                </span>
              ),
            },
            ...(codeMode && build.place != null
              ? [
                  {
                    id: "queue",
                    fact: (
                      <Link
                        variant="plain"
                        render={<InertiaLink capabilities={capabilities} to="/{org}/builds" params={{ org }} />}
                      >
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
                        <BranchRef capabilities={capabilities} org={org} address={address} branch={build.branch} />
                      </span>
                    ),
                  },
                  {
                    id: "start",
                    fact: <LocalTime capabilities={capabilities} time={build.createdAt} />,
                  },
                ]
              : []),
            ...(codeMode && build.milliseconds != null ? [{ id: "duration", fact: <BuildTime build={build} /> }] : []),
            ...(newSentences > 0
              ? [
                  {
                    id: "speech",
                    fact: `${plural(newSentences, "new sentence", "new sentences")}, ${plural(newCharacters, "character", "characters")}`,
                  },
                ]
              : []),
          ]}
        />
      </ItemHead>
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
        <NotTheCommit state={state} errors={build.errors} stoppedBy={build.stoppedBy} codeMode={codeMode} />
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
      {build.videos.length > 0 && <BuiltVideos capabilities={capabilities} videos={build.videos} codeMode={codeMode} />}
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
        videos={videos.map((video) => videoOfList(video, false))}
        strings={{ ...PLAYLIST_STRINGS, play: "Play" }}
        actions={share != null && <ShareButton title={title} share={share} large />}
        onPlay={(video) => navigate(capabilities, { href: video.href })}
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
  const { address, name, kind, playlists } = project;
  const counts = {
    playlists: kind === "video" ? null : playlists.length,
    videos: playlists.flatMap((one) => one.videos).length,
  };
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title={name} below={<ProjectCountsLine codeMode={false} address={address} counts={counts} />} />
      {playlists.length === 0 ? (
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
        videos={videos.map((video) => videoOfList(video, true))}
        strings={{ ...PLAYLIST_STRINGS, play: "Play" }}
        onPlay={(video) => navigate(capabilities, { href: video.href })}
      />
    </Shell>
  );
}

/** The page of a video link: the app's top bar with the playlist of the video, then the player of the one
 * video in a frame, then its issues and, on a draft, first its comments. The bar and the frame fill the window less 4 rem, so the heading of the first list is in view. Each video gets a new frame. The address
 * bar keeps the app's URL. */
export function Video({
  capabilities,
  bar,
  head,
  frame,
  playlist,
  issues,
  draftIssues,
  closed,
  link,
  threads,
  takes,
  share,
  ...video
}: VideoProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { url } = usePage();
  const { org, address, draft, title, paragraphs } = video;
  const [writing, setWriting] = useState(false);
  /** The index of the paragraph of the last press, or the one that the person selected in the dialog. */
  const [at, setAt] = useState(0);
  /** The text box of a new issue or of a new comment. */
  const field = useField();
  const way = useWayBack();
  const state = bar.draft?.state;
  /** The voice that the player has now. Null: the page does not know its times, or the player did not start. */
  const [narrator, setNarrator] = useState<string | null | undefined>(null);
  const paragraph = paragraphs[at];
  const downloads = cloudApp.href({
    to: "/{org}/projects/{address}/downloads",
    params: { org, address },
    search: { video: video.video },
  });
  return (
    <div className={`min-h-dvh bg-page-canvas ${PAGE}`}>
      <DocumentHead head={head} />
      <div className="flex h-[calc(100dvh-4rem)] flex-col">
        <TopBar
          capabilities={capabilities}
          full
          data={bar}
          playlist={playlist}
          onNavigate={(href) => navigate(capabilities, { href })}
          {...profileActions(capabilities, bar, url)}
          onCopy={(text) => capabilities.clipboard.writeText(text)}
        >
          <LinkButton
            variant="ghost"
            shape="square"
            aria-label="Downloads of this video"
            title="Downloads of this video"
            icon={<DownloadSimpleIcon size={20} aria-hidden="true" />}
            href={downloads}
            onClick={(event) => follow(capabilities, event, downloads)}
          />
          {share != null && <ShareButton title={title} share={share} />}
        </TopBar>
        <main className="grid min-h-0 flex-1">
          <VideoFrame
            key={frame}
            capabilities={capabilities}
            title={title}
            src={frame}
            full
            takes={takes}
            heard={{
              onWrite: ({ chapterNumber, number }) => {
                if (takes == null) return;
                // The frame can send a false paragraph.
                const index = paragraphs.findIndex(
                  (one) => one.chapterNumber === chapterNumber && one.number === number,
                );
                if (index < 0) return;
                setAt(index);
                setWriting(true);
                // The dialog can be open: the person then writes on the new paragraph.
                field.current?.focus();
              },
              onNarrator: setNarrator,
            }}
          />
        </main>
      </div>
      <div className={`px-4 pt-3 pb-16 medium:px-aula-6 wide:px-aula-3 ${FOCUS}`}>
        {draft == null || state == null ? (
          <VideoIssues
            capabilities={capabilities}
            codeMode={bar.codeMode}
            org={org}
            address={address}
            archived={bar.archived}
            issues={issues}
            closed={closed}
            video={{ link, paragraphs, narrator, way }}
          />
        ) : (
          <div className="flex flex-col gap-8">
            <DraftComments
              capabilities={capabilities}
              codeMode={bar.codeMode}
              draft={{ org, address, branch: draft, threads, takesComment: takes != null }}
              belowVideo
            />
            <DraftVideoIssues
              capabilities={capabilities}
              codeMode={bar.codeMode}
              draft={{ org, address, branch: draft, state, issues: draftIssues }}
              archived={bar.archived}
              closed={closed}
              video={{ link, paragraphs, narrator, way }}
            />
          </div>
        )}
      </div>
      {draft == null ? (
        <NewIssueDialog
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
          org={org}
          address={address}
          branch={draft}
          place={`Video "${title}", chapter "${paragraph?.title ?? ""}": "${paragraph?.text ?? ""}"`}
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
                  to="/{org}/projects/{address}/history/{version}"
                  params={{ org: project.org, address: project.address, version: version.number }}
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
                <span>{version.summary}</span>
              </span>
              {bar.codeMode && (
                <span className="relative flex flex-none">
                  <CommitRef
                    capabilities={capabilities}
                    org={project.org}
                    address={project.address}
                    commit={version.commit}
                  />
                </span>
              )}
            </li>
          ))}
        </LayerCard>
      )}
    </ProjectShell>
  );
}

/** The Downloads tab: the MP4 files that people asked for, newest first. */
export function Downloads({
  capabilities,
  bar,
  head,
  project,
  ...files
}: DownloadsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const { url } = usePage();
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="downloads">
      <DownloadsList
        capabilities={capabilities}
        org={project.org}
        address={project.address}
        archived={bar.archived}
        {...files}
        back={url}
      />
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
  org,
  address,
  version,
  draftName,
  check,
  commits,
  commitCount,
  builds,
  retryable,
  current,
  changes,
  base,
  codeChanges,
  info,
}: VersionProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const [chosen, setView] = useState<PageView>("changes");
  const view = shownView(chosen, bar.codeMode);
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      {((check != null && isActive(check)) || builds.some(isActive)) && <ReloadWhileBuilding />}
      <PageHeader
        title={`Version ${String(version.number)}`}
        below={
          <FactsLine
            facts={[
              ...(bar.codeMode
                ? gitFacts(capabilities, { org, address, build: builds[0], commit: version.commit, branch: "main" })
                : []),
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
                          to="/{org}/projects/{address}/drafts/{...branch}"
                          params={{ org, address, branch: version.draft }}
                        />
                      }
                    >
                      {draftName}
                    </Link>
                  </>
                ),
              },
            ]}
          />
        }
      >
        {info != null && <InfoMenu name={`version ${String(version.number)}`} info={info} app={bar.about.version} />}
      </PageHeader>
      <div className={REVIEW}>
        <div className="flex flex-col gap-4">
          <PageTabs
            capabilities={capabilities}
            label="Version views"
            current={view}
            tabs={viewTabs(bar.codeMode, commitCount, [])}
            onTab={setView}
          />
          {check != null && isActive(check) && (
            <StateBanner tone="default" building>
              <span className={`font-medium ${TONE_COLOR.default}`}>Building this version</span>.
            </StateBanner>
          )}
          {check == null && (
            <NoBuildBanner
              capabilities={capabilities}
              title="This version has no build"
              org={org}
              address={address}
              commit={version.commit}
              retryable={retryable}
            />
          )}
          {view === "videos" ? (
            <VideoList
              capabilities={capabilities}
              org={org}
              address={address}
              current={current}
              codeMode={bar.codeMode}
              build={false}
            />
          ) : view === "commits" ? (
            <CommitsView
              capabilities={capabilities}
              org={org}
              address={address}
              branch={version.draft}
              commits={commits}
            />
          ) : view === "builds" ? (
            <BranchBuilds capabilities={capabilities} builds={builds} />
          ) : (
            <>
              <VideoChanges
                capabilities={capabilities}
                org={org}
                address={address}
                changes={changes}
                codeMode={bar.codeMode}
                base={base}
              />
              {bar.codeMode && base.kind === "version" && (
                <ChangedCode
                  capabilities={capabilities}
                  org={org}
                  address={address}
                  base={base}
                  changes={codeChanges}
                />
              )}
            </>
          )}
        </div>
        {bar.codeMode && (
          <dl className={FACTS}>
            <dt className="text-kumo-subtle">Reviewed commit</dt>
            <dd>
              <CommitRef capabilities={capabilities} org={org} address={address} commit={version.source} />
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
function Authorize({ action, client, redirectHost, local, handle }: AuthorizeProps) {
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
      <form method="post" action={action} className="flex gap-2">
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
        <DocumentHead head={head} />
        <TopBar
          capabilities={capabilities}
          full
          data={bar}
          playlist={playlist}
          next={next}
          onNavigate={(href) => navigate(capabilities, { href })}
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
            <Link variant="plain" render={<InertiaLink capabilities={capabilities} href={from.href} />}>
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
  Orgs,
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
  NarrationUrls,
  Issues,
  Build,
  History,
  Downloads,
  ProjectSettings,
  Version,
  Video,
  Watch,
  ListedProject,
  ListedPlaylist,
  VideoDiff,
  Error,
};
