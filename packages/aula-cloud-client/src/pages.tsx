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
// `InertiaLink` of aula-inertia, a button that is a link (page-button.tsx), a row that is a link (link-row.tsx), `navigate`
// (the `onPlay` of the playlist), and the actions of `cloudApp` (`useAction`, or `capabilities.inertia.post`). Only a move
// out of the app (sign in, sign out) loads a document.
import type { Capabilities } from "@beff/diy";
import {
  Banner,
  Button,
  DropdownMenu,
  Empty,
  LayerCard,
  Link,
  LinkButton,
  Select,
  Table,
  Tabs,
  Text,
} from "@cloudflare/kumo";
import { MODE_FRAME, type ShownView } from "aula-engine/contract";
import { usePage } from "@inertiajs/react";
import { FolderOpenIcon } from "@phosphor-icons/react";
import { InertiaLink, type Target, useAction } from "aula-inertia/react";
import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { cloudApp, type CloudDecl } from "./app.ts";
import { CodeBrowser, CodeDiff } from "./code.tsx";
import type {
  ActivityProps,
  ActivityRow,
  ActivityView,
  AuthorizeProps,
  BranchProps,
  BranchesProps,
  BranchRow,
  CodeChanges,
  CodeProps,
  CommitProps,
  CommitsProps,
  DownloadsProps,
  DraftState,
  ErrorProps,
  HistoryProps,
  InstallActivityProps,
  InstallOrgsProps,
  InstallPeopleProps,
  InstallSettingsProps,
  IssuesProps,
  OpenItems,
  OrgDraftsProps,
  OrgIssuesProps,
  NarrationProps,
  PageTab,
  PeopleProps,
  PersonRow,
  ProjectHead,
  Base,
  RunProps,
  RunsProps,
  RunState,
  CommitRow,
  ProjectRunsProps,
  ProjectProps,
  ProjectSettingsProps,
  Squashed,
  TopBarData,
  TopBarDraft,
  VersionProps,
  VideoDiffProps,
  VideoProps,
  WatchProps,
  OrgsProps,
  WelcomeProps,
  ListedHomeProps,
  PageHead,
  ListedProjectProps,
  VideosProps,
  OrgSettingsProps,
  Right,
  Role,
} from "./generated/contract.ts";
import {
  actorOf,
  buildState,
  codeLink,
  dayName,
  dayTime,
  hour,
  isActive,
  plural,
  shortTime,
  videoRowLine,
} from "./page-texts.ts";
import { DraftErrors } from "./annotations.tsx";
import { DoneByLine, Person } from "./done-by.tsx";
import { DownloadsList } from "./downloads-table.tsx";
import { DownloadButton } from "./download-button.tsx";
import { DraftBadge } from "./draft-badge.tsx";
import { DraftName, FOCUS, TopBar, type TopBarProps } from "./top-bar.tsx";
import type {
  AppearanceCapability,
  CalendarCapability,
  ClipboardCapability,
  CloudInertiaCapability,
  CloudShellCapability,
  HttpCapability,
  TextsCapability,
} from "./capabilities.ts";
import { ArchivedBadge } from "./archived-badge.tsx";
import { ConnectDialog, ConnectSteps, FirstVideo } from "./agent-steps.tsx";
import { ChangeBadge, changesHeading, VideoBody, VideoChanges } from "./changes.tsx";
import { DraftIssues, DraftIssuesLine, DraftVideoIssues, VideoIssues } from "./issues.tsx";
import { useWayBack } from "./way-back.tsx";
import { DraftComments } from "./draft-comments.tsx";
import { DraftLink } from "./draft-link.tsx";
import { InfoMenu } from "./info-menu.tsx";
import { PageButton } from "./page-button.tsx";
import { CreateOrgDialog, NewProjectDialog } from "./name-dialog.tsx";
import { Icon } from "aula-ui/icon";
import { AskAboutSounds } from "./prompt-menu.tsx";
import { PageHeader } from "aula-ui/page-header";
import { kindOf, PAGE_KIND, type PageKind, PageTag, tagWord } from "./page-tag.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { inQuery, type ListSearch, ONE_VIEW, usePageList, useServerList, withQuery } from "./use-list-search.ts";
import { Marked } from "./marked.tsx";
import { PageAfterControls, PageControls } from "./page-controls.tsx";
import { FactsLine } from "./facts-line.tsx";
import { BranchRef, CommitRef, runOfCheck, RunStateLabel, stateText, WarningBadge } from "./git-parts.tsx";
import { CommitsTable } from "./commits-table.tsx";
import { OrgsTable, PeopleTable } from "./install-lists.tsx";
import { InstallSettingsForm } from "./install-settings.tsx";
import { ItemHead } from "./item-head.tsx";
import { LocalTime } from "./local-time.tsx";
import { CallsTable, CostOfDays, Plan } from "./narration.tsx";
import { RetryButton } from "./retry-button.tsx";
import { RunButtons } from "./run-actions.tsx";
import { RunReport } from "./run-report.tsx";
import { BranchRuns, RunsList, RunTask, RunTime } from "./runs-table.tsx";
import { LinkRow, RowLink, RowPart } from "./link-row.tsx";
import { ProjectIssues } from "./project-issues.tsx";
import { AskAgent } from "./prompt-dialog.tsx";
import { notReadyPrompt, quoted, runPrompt } from "./prompts.ts";
import { NewIssueDialog } from "./new-issue-dialog.tsx";
import { NewCommentDialog } from "./new-comment-dialog.tsx";
import { useField } from "./reason-dialog.tsx";
import { onPlayer, PLAYER_FRAME, type PlayerHeard, sendMode, sendTakes } from "./player-messages.ts";
import { OrgSettingsSections } from "./org-settings.tsx";
import { PlaylistRows, ProjectBox, ProjectCountsLine } from "./project.tsx";
import { ProjectSearch } from "./project-search.tsx";
import { SettingsSections } from "./project-settings.tsx";
import { ReloadPage } from "./reload-page.tsx";
import { Revisions, RevisionState, ShownRevisionLine } from "./revisions.tsx";
import { NOT_READY, StateBanner, TONE_COLOR } from "./state-banner.tsx";
import { RenameDialog } from "./rename-dialog.tsx";
import { ListedRows } from "./listed.tsx";
import { DocumentHead } from "./document-head.tsx";
import { ShareButton } from "./share.tsx";
import { VisibilityBadge } from "./visibility.tsx";
import { FIRST_PLAYLISTS, matches } from "./search.ts";
import { VideoList } from "./videos.tsx";
import { WordCount } from "./word-count.tsx";

/** The look of every page of the app: the mockup's 14 px/20 px text on Kumo's light tokens. */
const PAGE = "font-app text-[14px] leading-5 text-kumo-default";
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
    <PageButton capabilities={capabilities} variant="primary" size="sm" href={href}>
      Open video
    </PageButton>
  );
}

/** What the profile menu of the bar does. A page of no organization of the person has no settings. After a change of a
 * setting, the server sends the browser back to the page `back` (303): Inertia loads its new props and keeps the open
 * menu. */
const profileActions = (
  capabilities: Capabilities<CloudInertiaCapability | TextsCapability>,
  { org, user }: TopBarData,
  back: string,
): Pick<TopBarProps, "onSignOut" | "onCodeModeChange"> => {
  /** Ends the session in the app and at the issuer. */
  const onSignOut = (): void => {
    if (user != null) capabilities.texts.forget(user);
    void capabilities.inertia.post("/actions/sign-out", {}, {});
  };
  if (org == null) return { onSignOut };
  const stays = { preserveState: true, preserveScroll: true };
  return {
    onSignOut,
    onCodeModeChange: (codeMode) =>
      void capabilities.inertia.post("/{org}/actions/code-mode", { org }, { codeMode, back }, stays),
  };
};

/** One tab: a link to a page, or to another query of the page on the screen. */
type TabItem<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly link: Target<CloudDecl>;
  /** A number after the label. A screen reader reads `name` in the place of the two. */
  readonly counter?: { readonly count: number; readonly name: string } | null | undefined;
  /** The tag of a tab of the page on the screen. That of a page comes from its path (page-tag.tsx). */
  readonly kind?: PageKind | null | undefined;
};

/** The tag of a tab, when not each person sees its page. */
const tagOf = ({ link, kind }: TabItem<string>): PageKind | null | undefined =>
  link.to == null ? kind : kindOf(link.to);

/** What a screen reader reads for a tab with a number: the words of the number, and those of the tag. */
const nameOfTab = (tab: TabItem<string>, counter: string): string => {
  const tag = tagOf(tab);
  return tag == null ? counter : `${counter}, ${tagWord(tag)}`;
};

/** The words of a tab, its number, and the icon of the tag of a page that not each person sees. */
function TabLabel({ tab }: { readonly tab: TabItem<string> }) {
  const { label, counter } = tab;
  const tag = tagOf(tab);
  const words = counter == null ? label : <WordCount word={label} count={counter.count} />;
  if (tag == null) return words;
  return (
    <span className="flex items-center gap-1.5">
      {words} <PageTag kind={tag} place="tab" />
    </span>
  );
}

/** The width of the fade at each end of a row of tabs that scrolls, in pixels: that of `--scroll-fade-width` below. Kumo
 * keeps the tab with the focus out of the two fades when the row has the space for it. Its own fade of 48 px leaves too
 * little on a phone for a tab with a number and a tag. */
const TABS_FADE = 24;

/** Scrolls a row of tabs that is wider than the screen to its current tab, out of the fade. A ref callback: it runs
 * when the page opens. */
const showCurrentTab = (row: HTMLElement | null | undefined): void => {
  const current = row?.querySelector<HTMLElement>("[aria-selected=true]");
  const list = current?.parentElement;
  if (list == null || current == null) return;
  list.scrollTo({ left: current.offsetLeft + current.offsetWidth + TABS_FADE - list.clientWidth });
};

/** The row of tabs of a page, under its head. `inPage`: the page on the screen has the data of each tab. */
function PageTabs<Id extends string>({
  capabilities,
  label,
  current,
  tabs,
  inPage,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly label: string;
  readonly current: Id;
  readonly tabs: readonly TabItem<Id>[];
  readonly inPage?: boolean | null | undefined;
}) {
  return (
    <div ref={showCurrentTab}>
      <Tabs
        variant="underline"
        aria-label={label}
        value={current}
        // The row scrolls, so it cuts what is out of it. Its space at the top and the two ends holds the
        // focus ring, which Kumo draws 2 px out of the tab.
        listClassName="h-9.5 px-0.5 pt-2 [--scroll-fade-width:24px]"
        tabs={tabs.map((tab) => ({
          value: tab.id,
          label: <TabLabel tab={tab} />,
          nativeButton: false,
          render: (
            <InertiaLink
              capabilities={capabilities}
              inPage={inPage}
              {...tab.link}
              {...(tab.counter == null ? {} : { "aria-label": nameOfTab(tab, tab.counter.name) })}
            />
          ),
        }))}
      />
    </div>
  );
}

type HomeTab = "projects" | "drafts" | "issues" | "activity" | "narration" | "people" | "runs" | "settings";

/** The number of the open items of a tab. With none, the tab has no number. */
const counterOf = (label: string, count: number): TabItem<HomeTab>["counter"] =>
  count === 0 ? null : { count, name: `${label}, ${String(count)} open` };

/** The tabs of the home pages: Projects, Drafts and Issues with the number of their open ones, Activity and Narration, then People
 * for an organization admin, Runs with code mode on, and Settings for a person who can change one. The tab of this page stays when a person turns
 * code mode off on it. */
function HomeTabs({
  capabilities,
  org,
  bar: { rights, orgSettings, codeMode },
  openItems,
  current,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly bar: TopBarData;
  readonly openItems: OpenItems;
  readonly current: HomeTab;
}) {
  const tabs: TabItem<HomeTab>[] = [
    { id: "projects", link: { to: "/{org}", params: { org } }, label: "Projects" },
    {
      id: "drafts",
      link: { to: "/{org}/drafts", params: { org } },
      label: "Drafts",
      counter: counterOf("Drafts", openItems.drafts),
    },
    {
      id: "issues",
      link: { to: "/{org}/issues", params: { org } },
      label: "Issues",
      counter: counterOf("Issues", openItems.issues),
    },
    { id: "activity", link: { to: "/{org}/activity", params: { org } }, label: "Activity" },
    { id: "narration", link: { to: "/{org}/narration", params: { org } }, label: "Narration" },
  ];
  if (rights.includes("changeRoles"))
    tabs.push({ id: "people", link: { to: "/{org}/people", params: { org } }, label: "People" });
  if (codeMode || current === "runs")
    tabs.push({ id: "runs", link: { to: "/{org}/runs", params: { org } }, label: "Runs" });
  if (orgSettings) tabs.push({ id: "settings", link: { to: "/{org}/settings", params: { org } }, label: "Settings" });
  return <PageTabs capabilities={capabilities} label="Home tabs" current={current} tabs={tabs} />;
}

type ProjectTab = "videos" | "code" | "branches" | "issues" | "history" | "downloads" | "runs" | "settings";

/** A page of the app: the top bar, then the page on its grey background. `isolate`: the menus and the dialogs are after the
 * app in the body, with no `z-index`. With no layer of its own, a sticky header of the page (`z-10`) shows above them. */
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
    <div className="isolate min-h-dvh bg-page-canvas">
      <DocumentHead head={head} />
      <TopBar
        capabilities={capabilities}
        data={bar}
        {...profileActions(capabilities, bar, url)}
        onCopy={(text) => capabilities.clipboard.writeText(text)}
      />
      <main className={`app-page ${PAGE} ${SHELL} ${FOCUS}`}>{children}</main>
    </div>
  );
}

/** The head of each page of an organization: its name, the title of the page, and the tabs. The tabs are at the same height
 * on each page. */
function HomeHead({
  orgName,
  title,
  tag,
  stacked,
  children,
  ...tabs
}: Parameters<typeof HomeTabs>[0] &
  Pick<Parameters<typeof PageHeader>[0], "title" | "tag" | "stacked" | "children"> & { readonly orgName: string }) {
  return (
    <>
      <PageHeader type={orgName} title={title} tag={tag} stacked={stacked}>
        {children}
      </PageHeader>
      <HomeTabs {...tabs} />
    </>
  );
}

/** A tab of a project: the name of the project with its counts, its tabs (Videos, Drafts, Issues, History, Downloads,
 * then Runs and Code with code mode on, then Settings), then the content of the tab. */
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
    { id: "runs", link: { to: "/{org}/projects/{address}/runs", params }, label: "Runs" },
    { id: "code", link: { to: "/{org}/projects/{address}/tree", params }, label: "Code" },
  ];
  // The tab of this page stays when a person turns code mode off on it.
  tabs.push(...codeTabs.filter(({ id }) => bar.codeMode || id === tab));
  if (!bar.archived && bar.rights.includes("renameProject"))
    tabs.push({ id: "settings", link: { to: "/{org}/projects/{address}/settings", params }, label: "Settings" });
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader
        type="Project"
        title={name}
        // Nobody watches an archived project with no sign-in, whatever its visibility was.
        tag={bar.archived ? <ArchivedBadge /> : <VisibilityBadge visibility={visibility} />}
        below={
          <ProjectCountsLine codeMode={bar.codeMode} org={org} address={address} counts={counts} archived={archived} />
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
  takes,
  onWrite,
  onNarrator,
  onView,
}: PlayerHeard & {
  capabilities: Capabilities<AppearanceCapability>;
  title: string;
  src: string;
  /** What a person can write: the player shows its write button. */
  takes?: VideoProps["takes"] | null | undefined;
}) {
  const { subscribe, mode } = capabilities.appearance;
  return (
    <iframe
      {...{ [PLAYER_FRAME]: "" }}
      ref={(frame) => (frame == null ? undefined : onPlayer(frame, { onWrite, onNarrator, onView }))}
      name={MODE_FRAME + useSyncExternalStore(subscribe, mode)}
      title={title}
      src={src}
      onLoad={({ currentTarget: frame }) => {
        sendMode(frame, mode());
        if (takes != null) sendTakes(frame, takes);
      }}
      allow="autoplay *; fullscreen *; screen-wake-lock *"
      className="block h-full w-full border-0"
    />
  );
}

/** The home page: its title with the buttons Connect your agent and New project, then the search and a
 * panel for each project. With no project, it says what a project is, with New project below that sentence, and then
 * shows the steps to connect. */
export function Videos({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  app,
  connector,
  agentSetups,
  projects,
}: VideosProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const [creating, setCreating] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const button = bar.rights.includes("makeProject") && (
    <Button variant="primary" size="lg" className="max-[359px]:px-3" onClick={() => setCreating(true)}>
      New project
    </Button>
  );
  const page = { org, orgName, openItems, bar, current: "projects", title: "Projects" } as const;
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      {projects.length === 0 ? (
        <>
          <HomeHead capabilities={capabilities} {...page} />
          {button !== false && <div>{button}</div>}
          <LayerCard className={STEPS}>
            <ConnectSteps capabilities={capabilities} connector={connector} agentSetups={agentSetups} />
          </LayerCard>
        </>
      ) : (
        <>
          <HomeHead capabilities={capabilities} {...page} stacked>
            {/* The narrowest phone has no place for the two buttons at their full width. */}
            <div className="flex items-center gap-2 max-[359px]:gap-1">
              <Button variant="secondary" size="lg" className="max-[359px]:px-3" onClick={() => setConnecting(true)}>
                Connect your agent
              </Button>
              {button}
            </div>
          </HomeHead>
          <ProjectSearch capabilities={capabilities} codeMode={bar.codeMode} rights={bar.rights} projects={projects} />
          <ConnectDialog
            capabilities={capabilities}
            connector={connector}
            agentSetups={agentSetups}
            open={connecting}
            onOpenChange={setConnecting}
          />
        </>
      )}
      <NewProjectDialog capabilities={capabilities} org={org} app={app} open={creating} onOpenChange={setCreating} />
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
  const { onCursor } = useServerList(capabilities, { name: "Projects", views: ONE_VIEW, only: ["projects"] });
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Projects" />
      <ul className="flex flex-col gap-6 upto640:gap-4">
        {projects.items.map((project) => (
          <li key={project.address} aria-label={`Project ${project.name}`}>
            <ProjectBox
              capabilities={capabilities}
              showAddress={false}
              project={project}
              more={project.playlists.length > FIRST_PLAYLISTS}
            >
              <ListedRows
                capabilities={capabilities}
                project={{ ...project, playlists: project.playlists.slice(0, FIRST_PLAYLISTS) }}
                headingLevel={3}
              />
            </ProjectBox>
          </li>
        ))}
      </ul>
      <PageControls page={projects} onCursor={onCursor} />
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
        <Empty title="No organization yet" />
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
        Narrated videos for your team.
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
  agentSetups,
  playlists,
}: ProjectProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { org, address, name } = project;
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="videos">
      {playlists.length === 0 && !bar.rights.includes("push") ? (
        <Empty title="No video" />
      ) : playlists.length === 0 ? (
        <LayerCard className={STEPS}>
          <FirstVideo capabilities={capabilities} name={name} connector={connector} agentSetups={agentSetups} />
        </LayerCard>
      ) : (
        <LayerCard>
          <PlaylistRows
            capabilities={capabilities}
            codeMode={bar.codeMode}
            org={org}
            address={address}
            name={name}
            playlists={playlists}
            rights={bar.rights}
            headingLevel={2}
          />
        </LayerCard>
      )}
    </ProjectShell>
  );
}

/** The states of a draft that a list shows one at a time, with their words. */
const DRAFTS = [
  { id: "open", word: "Open" },
  { id: "published", word: "Published" },
  { id: "closed", word: "Closed" },
] as const;

/** The drafts of a project, one state at a time, or the open ones of all the projects: then a row has the name of its project. A
 * row opens the page of the draft. Code mode adds the branch. */
function DraftsList({
  capabilities,
  bar,
  org,
  address,
  branches,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly bar: TopBarData;
  readonly org: string;
  /** The project of the list. Null: the list has the open drafts of all the projects. */
  readonly address: string | null | undefined;
  readonly branches: readonly BranchRow[];
}) {
  const all = address == null;
  const {
    search,
    value: view,
    onChange,
  } = usePageList<DraftState>(capabilities, {
    name: "Search drafts",
    views: all ? ["open"] : ["open", "published", "closed"],
  });
  const { words } = search;
  const found = branches.filter(({ name, author, branch, projectName }) =>
    matches(words, [name, author, bar.codeMode ? branch : "", all ? projectName : ""]),
  );
  const shown = found.filter(({ state }) => state === view);
  return (
    <>
      <ListHead
        search={search}
        choice={
          all
            ? null
            : {
                name: "Which drafts",
                value: view,
                options: DRAFTS.map(({ id, word }) => ({
                  id,
                  word,
                  count: found.filter(({ state }) => state === id).length,
                })),
                onChange,
              }
        }
      />
      {shown.length === 0 ? (
        <EmptyList search={search} what={`${view} draft`} title={`No ${view} draft`} />
      ) : (
        <LayerCard>
          {/* Fixed columns: they stay when a person chooses other drafts. */}
          <Table layout="fixed">
            <colgroup>
              <col />
              {all && <col className="w-[22%] upto640:hidden" />}
              {bar.codeMode && <col className="w-[26%] upto640:hidden" />}
              <col className="w-[22%] upto640:hidden" />
              <col className="w-[110px] upto640:w-[96px]" />
            </colgroup>
            <Table.Header>
              <Table.Row>
                <Table.Head>Draft</Table.Head>
                {all && <Table.Head className="upto640:hidden">Project</Table.Head>}
                {bar.codeMode && <Table.Head className="upto640:hidden">Branch</Table.Head>}
                <Table.Head className="upto640:hidden">Author</Table.Head>
                <Table.Head>Updated</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {shown.map((draft) => {
                const project = all && <Marked text={draft.projectName} words={words} />;
                return (
                  <LinkRow key={`${draft.address} ${draft.branch}`} as="tr">
                    <Table.Cell>
                      <span className="flex min-w-0 flex-col">
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <RowLink
                            capabilities={capabilities}
                            to="/{org}/projects/{address}/drafts/{...branch}"
                            params={{ org, address: draft.address, branch: draft.branch }}
                          >
                            <Marked text={draft.name} words={words} />
                          </RowLink>
                          {draft.state === "open" && (
                            <RevisionState
                              capabilities={capabilities}
                              codeMode={bar.codeMode}
                              org={org}
                              address={draft.address}
                              number={draft.revision}
                              newest={false}
                              check={draft.check}
                              ended={false}
                            />
                          )}
                        </span>
                        {all && <span className="hidden wrap-anywhere text-kumo-subtle upto640:block">{project}</span>}
                        <span className="hidden text-kumo-subtle upto640:flex upto640:w-0 upto640:min-w-full">
                          <Person email={draft.author} words={words} />
                        </span>
                        {bar.codeMode && (
                          <span className="mt-1 hidden upto640:flex upto640:w-0 upto640:min-w-full">
                            <BranchRef
                              capabilities={capabilities}
                              org={org}
                              address={draft.address}
                              branch={draft.branch}
                              words={words}
                              link={false}
                            />
                          </span>
                        )}
                      </span>
                    </Table.Cell>
                    {all && <Table.Cell className="wrap-anywhere upto640:hidden">{project}</Table.Cell>}
                    {bar.codeMode && (
                      <Table.Cell className="upto640:hidden">
                        <span className="flex">
                          <BranchRef
                            capabilities={capabilities}
                            org={org}
                            address={draft.address}
                            branch={draft.branch}
                            words={words}
                            link={false}
                          />
                        </span>
                      </Table.Cell>
                    )}
                    <Table.Cell className="upto640:hidden">
                      <span className="flex max-w-60">
                        <Person email={draft.author} words={words} />
                      </span>
                    </Table.Cell>
                    <Table.Cell>
                      <time className="whitespace-nowrap" dateTime={draft.time} title={shortTime(draft.time)}>
                        {draft.updated}
                      </time>
                    </Table.Cell>
                  </LinkRow>
                );
              })}
            </Table.Body>
          </Table>
        </LayerCard>
      )}
      {branches.some(({ state, check }) => isActive({ state: buildState(check, state !== "open") })) && (
        <ReloadPage every="building" />
      )}
    </>
  );
}

/** The Drafts tab: the open, the published or the closed drafts of the project, newest first, with the person of its newest
 * commit. */
export function Branches({
  capabilities,
  bar,
  head,
  project,
  branches,
}: BranchesProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="branches">
      <DraftsList
        capabilities={capabilities}
        bar={bar}
        org={project.org}
        address={project.address}
        branches={branches}
      />
    </ProjectShell>
  );
}

/** The tab Drafts of the home page: the open drafts of all the projects, the last updated first. */
export function OrgDrafts({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  branches,
}: OrgDraftsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <HomeHead
        capabilities={capabilities}
        org={org}
        orgName={orgName}
        openItems={openItems}
        bar={bar}
        current="drafts"
        title="Drafts"
      />
      <DraftsList capabilities={capabilities} bar={bar} org={org} address={null} branches={branches} />
    </Shell>
  );
}

/** The Issues tab: the issues of all the videos of the project, the open or the closed ones, the newest first. */
export function Issues({
  capabilities,
  bar,
  head,
  project,
  open,
  closed,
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
        rights={bar.rights}
        counts={{ open, closed }}
        {...list}
      />
    </ProjectShell>
  );
}

/** The tab Issues of the home page: the open issues of all the projects, the newest first. */
export function OrgIssues({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  issues,
}: OrgIssuesProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <HomeHead
        capabilities={capabilities}
        org={org}
        orgName={orgName}
        openItems={openItems}
        bar={bar}
        current="issues"
        title="Issues"
      />
      <ProjectIssues
        capabilities={capabilities}
        codeMode={bar.codeMode}
        org={org}
        address={null}
        archived={false}
        rights={bar.rights}
        issues={issues}
      />
    </Shell>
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

/** The banner of a draft or of a version whose videos are not ready: what the state is, and the one thing that a person
 * can do. It is the same with code mode on. */
function NotReadyBanner({
  capabilities,
  org,
  address,
  rights,
  of,
  state,
  retry,
  waits,
  ended,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly org: string;
  readonly address: string;
  readonly rights: readonly Right[];
  readonly of: Parameters<typeof notReadyPrompt>[1];
  readonly state: RunState | "none";
  readonly retry: BranchProps["retry"];
  readonly waits?: string | null | undefined;
  /** The draft is closed: a person can do nothing here. */
  readonly ended: boolean;
  readonly children?: ReactNode | null | undefined;
}) {
  const { url } = usePage();
  if (state === "passed") return null;
  const { tone, title, why } = NOT_READY[state];
  const more = waits ?? why;
  const params = { org, address };
  const action =
    ended || isActive({ state }) ? null : state === "failed" ? (
      rights.includes("push") && (
        <AskAgent capabilities={capabilities} prompt={notReadyPrompt(params, of)} place="state" />
      )
    ) : retry == null || !rights.includes("retryRun") ? null : (
      <RetryButton capabilities={capabilities} org={org} run={retry} back={url} />
    );
  return (
    <StateBanner tone={tone} building={isActive({ state })} action={action}>
      <span className={`font-medium ${TONE_COLOR[tone]}`}>
        {of.kind === "draft" ? "Revision" : "Version"} {of.number} {title}
      </span>
      .{!ended && more != null && ` ${more}`}
      {children}
    </StateBanner>
  );
}

/** What code mode adds to the head of a draft and of a version: the commit and the branch. */
const gitFacts = (
  capabilities: Capabilities<CloudInertiaCapability>,
  {
    org,
    address,
    commit,
    branch,
  }: {
    readonly org: string;
    readonly address: string;
    readonly commit: string;
    readonly branch: string;
  },
) => [
  { id: "commit", fact: <CommitRef capabilities={capabilities} org={org} address={address} commit={commit} /> },
  { id: "branch", fact: <BranchRef capabilities={capabilities} org={org} address={address} branch={branch} /> },
];

/** The column of a draft page and of a version page: 24 px between its parts. */
const REVIEW = "flex flex-col gap-6 upto640:gap-5";

/** The tab of a page with no `tab` in its query. */
const FIRST_TAB: PageTab = "changes";

/** The URL of a tab of the page `url`. It keeps the rest of the query. */
const tabHref = (url: string, tab: PageTab): string => withQuery(url, { tab: tab === FIRST_TAB ? null : tab });

/** The tabs of the draft page or of the version page `url`. The page has the data of all of them. Only a draft has
 * revisions, comments and issues. */
const viewTabs = (
  url: string,
  codeMode: boolean,
  commitCount: number,
  ofDraft: readonly Omit<TabItem<PageTab>, "link">[],
): readonly TabItem<PageTab>[] =>
  [
    { id: FIRST_TAB, label: "Changes" },
    { id: "videos" as const, label: "Videos" },
    ...ofDraft,
    ...(codeMode
      ? ([
          {
            id: "commits",
            label: "Commits",
            kind: "codeMode",
            counter: { count: commitCount, name: `Commits, ${String(commitCount)}` },
          },
          { id: "runs", label: "Runs", kind: "codeMode" },
        ] as const)
      : []),
  ].map((tab) => ({ ...tab, link: { href: tabHref(url, tab.id) } }));

/** The tab on the screen. The page of a URL with a tab of code mode shows the first tab when code mode is off. */
const shownTab = (url: string, tabs: readonly TabItem<PageTab>[]): PageTab =>
  tabs.find(({ id }) => id === inQuery(url, "tab"))?.id ?? FIRST_TAB;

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
        <Empty title="No new commit" />
      ) : (
        <CommitsTable capabilities={capabilities} label="Commits" org={org} address={address} commits={commits} />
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

/** The changes of the code of a draft or of a version, from the version before it. */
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
  readonly base: Extract<Base, { readonly kind: "version" }>;
  readonly changes: CodeChanges | null | undefined;
}) {
  return (
    <section aria-label="Code changes" className="flex flex-col gap-2">
      <Text variant="heading">
        Code changes from version {String(base.number)}{" "}
        <CommitRef capabilities={capabilities} org={org} address={address} commit={base.commit} />
      </Text>
      {changes != null && <CodeDiff changes={changes} />}
    </section>
  );
}

/** The tabs that a draft page and a version page both have: Videos, Commits, Runs and Changes. */
function GitView({
  capabilities,
  view,
  page: { bar, org, address, current, commits, runs, changes, base, codeChanges },
  branch,
  build,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly view: PageTab;
  readonly page: Pick<
    VersionProps,
    "bar" | "org" | "address" | "current" | "commits" | "runs" | "changes" | "base" | "codeChanges"
  >;
  /** The branch of the draft. */
  readonly branch: string;
  /** Whether the list of the videos names their build. */
  readonly build: boolean;
}) {
  if (view === "videos")
    return (
      <VideoList
        capabilities={capabilities}
        org={org}
        address={address}
        current={current}
        codeMode={bar.codeMode}
        build={build}
      />
    );
  if (view === "commits")
    return <CommitsView capabilities={capabilities} org={org} address={address} branch={branch} commits={commits} />;
  if (view === "runs") return <BranchRuns capabilities={capabilities} scope="branch" runs={runs} />;
  return (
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
        <ChangedCode capabilities={capabilities} org={org} address={address} base={base} changes={codeChanges} />
      )}
    </>
  );
}

/** The actions of a draft. **Publish** is the main one. The other ones are in a menu, with Info. When nobody
 * can publish the draft, **Publish** is disabled: the reason is below the title, or in the banner of the videos that are not
 * ready. */
function DraftActions({
  capabilities,
  draft: { bar, org, address, branch, commit, newest, name, state, notPublishable, info },
  openComments,
  commentsHref,
  onComments,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly draft: Pick<
    BranchProps,
    "bar" | "org" | "address" | "branch" | "commit" | "newest" | "name" | "state" | "notPublishable" | "info"
  >;
  /** The number of the open comments on the draft. */
  readonly openComments: number;
  /** The URL of the comments. */
  readonly commentsHref: string;
  /** Runs after a click that shows the comments. */
  readonly onComments: () => void;
}) {
  const { url } = usePage();
  const publish = useAction(capabilities, "/{org}/actions/draft/publish", { org });
  const close = useAction(capabilities, "/{org}/actions/draft/close", { org });
  const rename = useAction(capabilities, "/{org}/actions/draft/rename", { org });
  const [renaming, setRenaming] = useState(false);
  const rights = bar.rights;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {state !== "published" && openComments > 0 && (
        <PageButton
          capabilities={capabilities}
          onPush={onComments}
          variant="ghost"
          className="text-accent"
          href={commentsHref}
        >
          {plural(openComments, "open comment", "open comments")}
        </PageButton>
      )}
      {state !== "published" && rights.includes("publishDraft") && (
        <Button
          variant="primary"
          size="lg"
          disabled={notPublishable != null}
          loading={publish.pending}
          onClick={() => void publish.submit({ address, branch, commit, back: url }, { preserveScroll: true })}
        >
          Publish revision {newest.number}
        </Button>
      )}
      <InfoMenu name={name} info={info}>
        {rights.includes("renameDraft") && (
          <DropdownMenu.Item onClick={() => setRenaming(true)}>Rename</DropdownMenu.Item>
        )}
        {state === "open" && rights.includes("closeDraft") && (
          <DropdownMenu.Item
            variant="danger"
            disabled={close.pending}
            onClick={() => void close.submit({ address, branch, commit, back: url })}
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
        onRename={(next) => rename.submit({ address, branch, name: next, back: url }, { preserveScroll: true })}
      />
    </div>
  );
}

/** The page of a draft, in the order of a review: its name with its actions, why
 * an action was refused, its tabs (Changes from its base, the first one,
 * the Videos of its newest passed build, its Comments, and the Issues that it closes), and in code mode the commits that Publish squashes.
 * Code mode adds the ids, the commit hash and the code diff against its base. */
export function Branch({
  capabilities,
  bar,
  head,
  org,
  address,
  name,
  branch,
  commit,
  newest,
  older,
  shown,
  commentCommit,
  state,
  closed,
  version,
  retry,
  waits,
  buildErrors,
  runs,
  commits,
  commitCount,
  current,
  changes,
  base,
  codeChanges,
  notPublishable,
  refused,
  issues,
  comments,
  info,
}: BranchProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const { url } = usePage();
  const ended = state === "closed";
  const { author, time, check } = newest;
  const build = buildState(check, ended);
  const openComments = comments.filter((comment) => comment.open).length;
  const tabs = viewTabs(url, bar.codeMode, commitCount, [
    { id: "revisions", label: "Revisions" },
    {
      id: "comments",
      label: "Comments",
      counter: openComments === 0 ? null : { count: openComments, name: `Comments, ${String(openComments)} open` },
    },
    {
      id: "issues",
      label: "Issues",
      counter: issues.length === 0 ? null : { count: issues.length, name: `Issues, ${String(issues.length)}` },
    },
  ]);
  const view = shownTab(url, tabs);
  const views = useRef<HTMLDivElement>(null);
  const toViews = (): void => views.current?.focus();
  const when = (
    <time dateTime={time} title={shortTime(time)}>
      {dayTime(time)}
    </time>
  );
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
                {
                  id: "revision",
                  fact: (
                    <RevisionState
                      capabilities={capabilities}
                      codeMode={bar.codeMode}
                      org={org}
                      address={address}
                      number={newest.number}
                      newest
                      check={check}
                      ended={ended}
                    />
                  ),
                },
                ...(bar.codeMode ? gitFacts(capabilities, { org, address, commit, branch }) : []),
                { id: "author", fact: <Person email={author} /> },
                { id: "time", fact: when },
              ]}
            />
            {state !== "published" && (
              <>
                {notPublishable != null && (state === "closed" || check?.state === "passed") && (
                  <p className="m-0 text-[14px] text-kumo-subtle first-letter:uppercase">{notPublishable}</p>
                )}
                <DraftIssuesLine
                  capabilities={capabilities}
                  count={issues.length}
                  href={tabHref(url, "issues")}
                  onShow={toViews}
                />
              </>
            )}
          </>
        }
      >
        <DraftActions
          capabilities={capabilities}
          draft={{ bar, org, address, branch, commit, newest, name, state, notPublishable, info }}
          openComments={openComments}
          commentsHref={tabHref(url, "comments")}
          onComments={toViews}
        />
      </PageHeader>
      <div className={REVIEW}>
        {refused != null && <Banner variant="error" description={refused} />}
        {isActive({ state: build }) || runs.some(isActive) ? (
          <ReloadPage key="building" every="building" />
        ) : (
          state === "open" && <ReloadPage key="draft" every="draft" />
        )}
        <div ref={views} tabIndex={-1} className="flex flex-col gap-6 upto640:gap-4">
          <PageTabs capabilities={capabilities} label="Draft views" inPage current={view} tabs={tabs} />
          <NotReadyBanner
            capabilities={capabilities}
            org={org}
            address={address}
            of={{ kind: "draft", branch, number: newest.number }}
            state={build}
            rights={bar.rights}
            retry={retry}
            waits={waits}
            ended={ended}
          >
            {shown != null &&
              (view === "videos"
                ? ` You see revision ${String(shown)}.`
                : ` The tab Videos shows revision ${String(shown)}.`)}
          </NotReadyBanner>
          {/* The server gives the errors only in code mode. */}
          {check?.detail != null && buildErrors.length > 0 && (
            <DraftErrors
              capabilities={capabilities}
              run={{ ...check.detail, commit, org, address }}
              errors={buildErrors}
            />
          )}
          {view === "revisions" ? (
            <Revisions
              capabilities={capabilities}
              codeMode={bar.codeMode}
              draft={{ org, address, newest, older }}
              ended={ended}
            />
          ) : view === "comments" ? (
            <DraftComments
              capabilities={capabilities}
              rights={bar.rights}
              codeMode={bar.codeMode}
              draft={{ org, address, branch, commentCommit, state, comments, archived: bar.archived }}
            />
          ) : view === "issues" ? (
            <DraftIssues capabilities={capabilities} codeMode={bar.codeMode} draft={{ org, address, state, issues }} />
          ) : (
            <GitView
              capabilities={capabilities}
              view={view}
              page={{ bar, org, address, current, commits, runs, changes, base, codeChanges }}
              branch={branch}
              build={check?.state === "passed"}
            />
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
        <Empty title="Nothing is published yet" />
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

/** The commits of a draft, newest first, each with the person who pushed it, its time, its hash and the state of its build.
 * The person of a commit of main is who published it. A page of code mode: it is the same with code mode off. */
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
  const { onCursor } = useServerList(capabilities, { name: "Commits", views: ONE_VIEW, only: ["commits"] });
  const published = branch === "main";
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline gap-2.5 wrap-anywhere">
          <Text variant="heading" size="lg" as="h1">
            {published ? (
              `Published versions of ${projectName}`
            ) : (
              <>
                Commits of{" "}
                <DraftLink capabilities={capabilities} org={org} address={address} branch={branch} name={name} />
              </>
            )}
          </Text>
          <PageTag kind={PAGE_KIND["/{org}/projects/{address}/commits/{...branch}"]} place="title" />
        </div>
        {!published && (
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
        <Empty title={published ? "Nothing is published yet" : "No change yet"} />
      ) : (
        <CommitsTable
          capabilities={capabilities}
          label={published ? "Published versions" : "Commits"}
          org={org}
          address={address}
          commits={commits.items}
        />
      )}
      <PageControls page={commits} onCursor={onCursor} />
    </Shell>
  );
}

/** One commit: what it is in one head, with the state of its newest build, its parent, its branch and its files, then its
 * build, the changes of its videos, and the code diff against its parent. A page of code mode: it is the same with code mode
 * off. */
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
}: CommitProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  // The body of a commit of main is the trailers of its version. Its line `Aula:` is in Info.
  const body = branch !== "main" ? commit.body : commit.body.replace(/^Aula: .*\n?/m, "");
  const { hash, parent, build } = commit;
  const newestRun = build?.runs[0];
  const files = cloudApp.href(codeLink({ org, address }, { ref: hash }));
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <ItemHead
        title={commit.subject}
        kind={PAGE_KIND["/{org}/projects/{address}/commit/{commit}"]}
        actions={
          <>
            {commit.video != null && <OpenVideo capabilities={capabilities} href={commit.video} />}
            <PageButton
              capabilities={capabilities}
              variant="secondary"
              size="sm"
              icon={<FolderOpenIcon size={14} aria-hidden="true" />}
              href={files}
            >
              Browse files
            </PageButton>
            {info != null && <InfoMenu name={commit.subject} info={info} />}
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
              fact: <RunStateLabel capabilities={capabilities} org={org} address={address} run={newestRun} link />,
            },
            {
              id: "commit",
              fact: (
                <span className="whitespace-nowrap">
                  Commit{" "}
                  <CommitRef capabilities={capabilities} org={org} address={address} commit={hash} link={false} />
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
                        Parent <CommitRef capabilities={capabilities} org={org} address={address} commit={parent} />
                      </span>
                    ),
                  },
                ]),
            {
              id: "branch",
              fact: <BranchRef capabilities={capabilities} org={org} address={address} branch={branch} />,
            },
            ...(branch === "main"
              ? []
              : [
                  {
                    id: "draft",
                    fact: (
                      <DraftLink capabilities={capabilities} org={org} address={address} branch={branch} name={name} />
                    ),
                  },
                ]),
            { id: "author", fact: <Person email={commit.author} /> },
            { id: "time", fact: <LocalTime capabilities={capabilities} time={commit.time} /> },
          ]}
        />
      </ItemHead>
      {build?.runs.some(isActive) && <ReloadPage every="building" />}
      {newest != null && <NewerCommit capabilities={capabilities} org={org} address={address} newest={newest} />}
      {build != null && newestRun != null && (
        <section aria-label={`Build ${String(build.id)}`} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <Text variant="heading" as="h2">
              Build {build.id}
            </Text>
            {build.retryable && bar.rights.includes("retryRun") && (
              <RetryButton
                capabilities={capabilities}
                org={org}
                run={newestRun.run}
                name={`build ${String(build.id)}`}
                back={null}
              />
            )}
          </div>
          {build.newSpeech != null && (
            <FactsLine
              facts={[
                {
                  id: "speech",
                  fact: `${plural(build.newSpeech.sentences, "new sentence", "new sentences")}, ${build.newSpeech.cost}`,
                },
              ]}
            />
          )}
          <BranchRuns capabilities={capabilities} scope="build" runs={build.runs} />
        </section>
      )}
      <VideoChanges capabilities={capabilities} org={org} address={address} changes={changes} codeMode base={base} />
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
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly row: ActivityRow;
  readonly words: readonly string[];
  /** The time of the row in the zone of the person. */
  readonly local: string;
}) {
  const box = "block px-4 py-3 wrap-anywhere";
  const content = (
    <>
      <time className="mr-2 text-kumo-subtle tabular-nums" dateTime={row.time} title={shortTime(row.time)}>
        {hour(local)}
      </time>{" "}
      <strong className="font-semibold text-kumo-strong">
        <Marked text={actorOf(row)} words={words} />
      </strong>{" "}
      <Marked text={row.text} words={words} />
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

/** The actions of a page of the activity, newest first, with a list for each day. */
function ActivityDays({
  capabilities,
  rows,
  words,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly rows: readonly ActivityRow[];
  readonly words: readonly string[];
}) {
  const items = rows.map((row) => ({ row, local: capabilities.calendar.local(row.time) }));
  const dates = [...new Set(items.map(({ local }) => local.slice(0, 10)))];
  // Each new page of the list reads the day of now again.
  const lists = dates.map((date) => ({ date, name: dayName(date, capabilities.calendar.days()) }));
  return lists.map(({ date, name }) => (
    <section key={date} className="flex flex-col gap-2">
      <Text variant="heading" as="h2">
        {name}
      </Text>
      <LayerCard render={<ul aria-label={`Activity, ${name}`} />}>
        {items
          .filter(({ local }) => local.startsWith(date))
          .map(({ row, local }, at) => (
            <ActivityItem key={at} capabilities={capabilities} row={row} local={local} words={words} />
          ))}
      </LayerCard>
    </section>
  ));
}

/** The list with no action, for each choice. */
const NO_ACTIVITY: Readonly<Record<ActivityView, string>> = {
  mine: "You have no activity yet",
  all: "No activity yet",
};

/** The page of the activity: what the person and their agent did in the projects, or what each person or agent did, newest
 * first, with a list for each day. */
export function Activity({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  activity,
}: ActivityProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const {
    search,
    shown: view,
    onCursor,
    ...choice
  } = useServerList<ActivityView>(capabilities, {
    name: "Search activity",
    views: ["mine", "all"],
    only: ["activity"],
  });
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <HomeHead
        capabilities={capabilities}
        org={org}
        orgName={orgName}
        openItems={openItems}
        bar={bar}
        current="activity"
        title="Activity"
      />
      <ListHead
        search={search}
        choice={{
          ...choice,
          name: "Whose activity",
          options: [
            { id: "mine", word: "Mine" },
            { id: "all", word: "All" },
          ],
        }}
      />
      {activity.items.length === 0 ? (
        <EmptyList search={search} what="action" title={NO_ACTIVITY[view]} />
      ) : (
        <ActivityDays capabilities={capabilities} rows={activity.items} words={search.words} />
      )}
      <PageAfterControls page={activity} onCursor={onCursor} />
    </Shell>
  );
}

/** The choice of an organization admin that names no person. The id of a person is a UUID. */
const EVERYONE = "everyone";

/** The page Narration: what is left of the plan of the person, the cost of each day and of each voice, and the sentences. An organization admin
 * chooses whose use it shows, but the plan is always their own. */
export function Narration({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  plan,
  people,
  days,
  voices,
  calls,
}: NarrationProps & {
  readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability>;
}) {
  const others = people?.others ?? [];
  const {
    search,
    value: chosen,
    onChange: choose,
    onCursor,
  } = useServerList<string>(capabilities, {
    name: "Search sentences",
    views: people == null ? [EVERYONE] : [EVERYONE, people.me, ...others.map(({ id }) => id)],
    names: { view: "person" },
    only: ["days", "voices", "calls"],
  });
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <HomeHead
        capabilities={capabilities}
        org={org}
        orgName={orgName}
        openItems={openItems}
        bar={bar}
        current="narration"
        title="Narration"
      >
        {bar.rights.includes("useNarrationUrl") && <AskAboutSounds capabilities={capabilities} org={org} />}
      </HomeHead>
      <Plan capabilities={capabilities} plan={plan} />
      {people != null && others.length > 0 && (
        <ListHead
          choice={{
            name: "Whose use",
            long: true,
            value: chosen,
            options: [
              { id: EVERYONE, word: "Everyone" },
              { id: people.me, word: "Mine" },
              ...others.map(({ id, email }) => ({ id, word: email })),
            ],
            onChange: choose,
          }}
        />
      )}
      {voices.length > 0 && <CostOfDays capabilities={capabilities} days={days} voices={voices} />}
      <section aria-label="Sentences" className="flex flex-col gap-3">
        <ListHead heading="Sentences" search={search} />
        {calls.items.length === 0 ? (
          <EmptyList search={search} what="sentence" title="No sentence yet" />
        ) : (
          <CallsTable capabilities={capabilities} calls={calls.items} hasPerson={people != null} words={search.words} />
        )}
        <PageAfterControls page={calls} onCursor={onCursor} />
      </section>
    </Shell>
  );
}

/** The names of the roles that an organization admin gives, in the order of the select. */
const GIVEN = { reader: "Reader", writer: "Writer", admin: "Admin" } as const satisfies Partial<Record<Role, string>>;

/** A person of the list, with the select of their role. Only a transfer changes the role of the owner. */
function PersonItem({
  capabilities,
  org,
  person: { id, email, role, roleSet },
  search: { words, shown },
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly person: PersonRow;
  readonly search: ListSearch;
}) {
  return (
    <Table.Row>
      <Table.Cell className="wrap-anywhere">
        <Marked text={email} words={words} />
      </Table.Cell>
      <Table.Cell>
        {role === "owner" ? (
          <span className="font-medium">Owner</span>
        ) : (
          <Select
            aria-label={`Role of ${email}`}
            className="w-28"
            items={GIVEN}
            value={role}
            onValueChange={(next) => {
              if (next == null || next === role) return;
              void capabilities.inertia.post(
                "/{org}/actions/people/role",
                { org },
                { person: id, role: next, q: shown === "" ? null : shown },
                { preserveScroll: true, preserveState: true },
              );
            }}
          />
        )}
        {roleSet != null && (
          <div className="mt-1 max-w-80 text-kumo-subtle upto640:w-44">
            <DoneByLine what="Set" by={roleSet} />
          </div>
        )}
      </Table.Cell>
    </Table.Row>
  );
}

type PanelTab = "settings" | "orgs" | "people" | "activity";

/** A page of the Install Admin Panel, which is in no organization: the title of the panel and its tabs, as those of a project, then
 * the content of the tab. */
function PanelShell({
  capabilities,
  bar,
  head,
  tab,
  children,
}: {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly bar: TopBarData;
  readonly head: PageHead;
  readonly tab: PanelTab;
  readonly children: ReactNode;
}) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader title="Install Admin Panel" />
      <PageTabs<PanelTab>
        capabilities={capabilities}
        label="Install Admin Panel tabs"
        current={tab}
        tabs={[
          { id: "settings", link: { to: "/-/install-admin-panel" }, label: "Settings" },
          { id: "orgs", link: { to: "/-/install-admin-panel/organizations" }, label: "Organizations" },
          { id: "people", link: { to: "/-/install-admin-panel/people" }, label: "People" },
          { id: "activity", link: { to: "/-/install-admin-panel/activity" }, label: "Activity" },
        ]}
      />
      {children}
    </Shell>
  );
}

export function InstallSettings({
  capabilities,
  bar,
  head,
  settings,
}: InstallSettingsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <PanelShell capabilities={capabilities} bar={bar} head={head} tab="settings">
      <InstallSettingsForm capabilities={capabilities} settings={settings} />
    </PanelShell>
  );
}

/** Each organization, in the order of the names. */
export function InstallOrgs({
  capabilities,
  bar,
  head,
  orgs,
}: InstallOrgsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { search, onCursor } = useServerList(capabilities, {
    name: "Search organizations",
    views: ONE_VIEW,
    only: ["orgs"],
  });
  return (
    <PanelShell capabilities={capabilities} bar={bar} head={head} tab="orgs">
      <ListHead search={search} />
      {orgs.items.length === 0 ? (
        <EmptyList search={search} what="organization" title="No organization yet" />
      ) : (
        <OrgsTable capabilities={capabilities} orgs={orgs.items} words={search.words} />
      )}
      <PageControls page={orgs} onCursor={onCursor} />
    </PanelShell>
  );
}

/** Each person who signed in, in the order of their emails. */
export function InstallPeople({
  capabilities,
  bar,
  head,
  people,
}: InstallPeopleProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const { search, onCursor } = useServerList(capabilities, {
    name: "Search people",
    views: ONE_VIEW,
    only: ["people"],
  });
  return (
    <PanelShell capabilities={capabilities} bar={bar} head={head} tab="people">
      <ListHead search={search} />
      {people.items.length === 0 ? (
        <EmptyList search={search} what="person" title="No person yet" />
      ) : (
        <PeopleTable capabilities={capabilities} people={people.items} words={search.words} />
      )}
      <PageControls page={people} onCursor={onCursor} />
    </PanelShell>
  );
}

/** What the install admins did, newest first. */
export function InstallActivity({
  capabilities,
  bar,
  head,
  activity,
}: InstallActivityProps & {
  readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability>;
}) {
  const { search, onCursor } = useServerList(capabilities, {
    name: "Search activity",
    views: ONE_VIEW,
    only: ["activity"],
  });
  return (
    <PanelShell capabilities={capabilities} bar={bar} head={head} tab="activity">
      {activity.items.length === 0 ? (
        <EmptyList search={search} what="action" title="No activity yet" />
      ) : (
        <ActivityDays capabilities={capabilities} rows={activity.items} words={[]} />
      )}
      <PageAfterControls page={activity} onCursor={onCursor} />
    </PanelShell>
  );
}

/** The page of the people, only for an organization admin and the owner: each member, in the order of their emails. */
export function People({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  people,
}: PeopleProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { search, onCursor } = useServerList(capabilities, {
    name: "Search people",
    views: ONE_VIEW,
    only: ["people"],
  });
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <HomeHead
        capabilities={capabilities}
        org={org}
        orgName={orgName}
        openItems={openItems}
        bar={bar}
        current="people"
        title="People"
        tag={<PageTag kind={PAGE_KIND["/{org}/people"]} place="title" />}
      />
      <ListHead search={search} />
      {people.items.length === 0 ? (
        <EmptyList search={search} what="person" title="No person yet" />
      ) : (
        <LayerCard>
          {/* Fixed columns: they stay while a person types. */}
          <Table layout="fixed">
            <colgroup>
              <col />
              <col className="w-[336px] upto640:w-[200px]" />
            </colgroup>
            <Table.Header>
              <Table.Row>
                <Table.Head>Email</Table.Head>
                <Table.Head>Role</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {people.items.map((person) => (
                <PersonItem key={person.id} capabilities={capabilities} org={org} person={person} search={search} />
              ))}
            </Table.Body>
          </Table>
        </LayerCard>
      )}
      <PageControls page={people} onCursor={onCursor} />
    </Shell>
  );
}

/** The page Settings of an organization, only for a person who can change one of them. */
export function OrgSettings({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  ...settings
}: OrgSettingsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <HomeHead
        capabilities={capabilities}
        org={org}
        orgName={orgName}
        openItems={openItems}
        bar={bar}
        current="settings"
        title="Settings"
        tag={<PageTag kind={PAGE_KIND["/{org}/settings"]} place="title" />}
      />
      <OrgSettingsSections
        capabilities={capabilities}
        org={org}
        orgName={orgName}
        rename={bar.rights.includes("renameOrg")}
        {...settings}
      />
    </Shell>
  );
}

/** The page of the runs of all the projects: the queue, then those that ended, newest first. A page of code mode: it is the
 * same with code mode off. */
export function Runs({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  queue,
  runs,
}: RunsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const list = useServerList(capabilities, { name: "Search runs", views: ONE_VIEW, only: ["queue", "runs"] });
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <HomeHead
        capabilities={capabilities}
        org={org}
        orgName={orgName}
        openItems={openItems}
        bar={bar}
        current="runs"
        title="Runs"
        tag={<PageTag kind={PAGE_KIND["/{org}/runs"]} place="title" />}
      />
      <RunsList capabilities={capabilities} rights={bar.rights} address={null} list={list} queue={queue} runs={runs} />
    </Shell>
  );
}

/** The page of the runs of one project. */
export function ProjectRuns({
  capabilities,
  bar,
  head,
  project,
  queue,
  runs,
}: ProjectRunsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const { address } = project;
  const list = useServerList(capabilities, { name: "Search runs", views: ONE_VIEW, only: ["queue", "runs"] });
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="runs">
      <RunsList
        capabilities={capabilities}
        rights={bar.rights}
        address={address}
        list={list}
        queue={queue}
        runs={runs}
      />
    </ProjectShell>
  );
}

/** Why a run stopped: a person or the install is the cause, and not what the commit has. */
function NotTheCommit({ errors, stoppedBy }: Pick<RunProps["run"], "errors" | "stoppedBy">) {
  if (stoppedBy != null) {
    return (
      <StateBanner tone="alert">
        <span className={`font-medium wrap-anywhere ${TONE_COLOR.alert}`}>{stoppedBy} stopped this run</span>
      </StateBanner>
    );
  }
  return (
    <StateBanner tone="alert">
      <span className={`font-medium ${TONE_COLOR.alert}`}>The server stopped this run</span>
      <span className="block wrap-anywhere whitespace-pre-line first-letter:uppercase">
        {errors.map(({ message }) => message).join("\n")}
      </span>
      <span className="block">The videos are not the cause.</span>
    </StateBanner>
  );
}

/** The page of one run, the same for a build and for a download: its number, its build or its download, its state, its
 * errors, its warnings, and its steps with their log. It has Stop and Move to top while it is not ended, and then Retry
 * when its build or its download has no result. The page loads again until the run ends. */
export function Run({
  capabilities,
  bar,
  head,
  run,
  commit,
  warnings,
  retryable,
}: RunProps & { readonly capabilities: Capabilities<CloudShellCapability | HttpCapability | CalendarCapability> }) {
  const { url } = usePage();
  const { state, org, address } = run;
  const errors = state === "failed" ? run.errors : [];
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <ItemHead
        title={
          <span className="flex items-center gap-2.5">
            <RunStateLabel
              capabilities={capabilities}
              org={org}
              address={address}
              run={run}
              link={false}
              word="label"
              size={20}
            />
            Run {run.run}
          </span>
        }
        kind={PAGE_KIND["/{org}/projects/{address}/runs/{run}"]}
        actions={
          <>
            {bar.rights.includes("push") && state === "failed" && (
              <AskAgent capabilities={capabilities} prompt={runPrompt(run, errors)} place="page" />
            )}
            {bar.rights.includes("stopRun") && isActive(run) && (
              <RunButtons capabilities={capabilities} run={run} back={url} />
            )}
            {retryable && bar.rights.includes("retryRun") && (
              <RetryButton
                capabilities={capabilities}
                org={org}
                run={run.run}
                name={`${run.kind} ${String(run.id)}`}
                back={null}
              />
            )}
          </>
        }
      >
        <p className="m-0 wrap-anywhere">
          <RunTask capabilities={capabilities} run={run} />
        </p>
        <FactsLine
          facts={[
            {
              id: "state",
              fact: (
                <span role="status" className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-kumo-default">{stateText(state, run)}</span>
                  {run.warningCount > 0 && <WarningBadge count={run.warningCount} />}
                </span>
              ),
            },
            ...(run.place != null
              ? [
                  {
                    id: "queue",
                    fact: (
                      <Link
                        variant="plain"
                        render={<InertiaLink capabilities={capabilities} to="/{org}/runs" params={{ org }} />}
                      >
                        See the queue
                      </Link>
                    ),
                  },
                ]
              : []),
            { id: "person", fact: actorOf(run) },
            {
              id: "commit",
              fact: <CommitRef capabilities={capabilities} org={org} address={address} commit={commit} />,
            },
            {
              id: "branch",
              fact: <BranchRef capabilities={capabilities} org={org} address={address} branch={run.branch} />,
            },
            { id: "start", fact: <LocalTime capabilities={capabilities} time={run.createdAt} /> },
            ...(run.milliseconds != null ? [{ id: "duration", fact: <RunTime run={run} /> }] : []),
          ]}
        />
      </ItemHead>
      {state === "stopped" && <NotTheCommit errors={run.errors} stoppedBy={run.stoppedBy} />}
      <RunReport
        key={run.run}
        capabilities={capabilities}
        run={run}
        commit={commit}
        errors={errors}
        warnings={warnings}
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
  const { org, address, name, playlists } = project;
  const counts = {
    playlists: playlists.length,
    videos: playlists.flatMap((one) => one.videos).length,
  };
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader
        title={name}
        below={<ProjectCountsLine codeMode={false} org={org} address={address} counts={counts} />}
      />
      {playlists.length === 0 ? (
        <Empty title="No video yet" />
      ) : (
        <LayerCard>
          <ListedRows capabilities={capabilities} project={project} headingLevel={2} />
        </LayerCard>
      )}
    </Shell>
  );
}

/** The page of a player: the top bar and the frame, which fill the window less 4 rem, so the start of `below` is in view.
 * The Article and the Markdown are longer than the window. There, the frame goes to the end of the window and `below` does
 * not show, so only the text scrolls. */
function PlayerPage({
  capabilities,
  bar,
  frame,
  below,
  children,
}: {
  readonly capabilities: Capabilities<AppearanceCapability>;
  readonly bar: ReactNode;
  readonly frame: Omit<Parameters<typeof VideoFrame>[0], "capabilities" | "onView">;
  readonly below: ReactNode;
  /** The dialogs. */
  readonly children?: ReactNode | null | undefined;
}) {
  /** The view of the last message, and its video: the next video starts at its picture. */
  const [shown, setShown] = useState<{ src: string; view: ShownView }>({ src: frame.src, view: "video" });
  const reads = shown.src === frame.src && (shown.view === "article" || shown.view === "markdown");
  return (
    <div className={`min-h-dvh bg-page-canvas ${PAGE}`}>
      <div className={`flex flex-col ${reads ? "h-dvh" : "h-[calc(100dvh-4rem)]"}`}>
        {bar}
        <main className="grid min-h-0 flex-1">
          <VideoFrame
            key={frame.src}
            capabilities={capabilities}
            {...frame}
            onView={(view) => setShown({ src: frame.src, view })}
          />
        </main>
      </div>
      {/* It keeps what a person wrote in it. */}
      <div hidden={reads}>{below}</div>
      {children}
    </div>
  );
}

/** The line below the bar of a video of a draft: the revision that shows. On a phone, it starts with the name of the draft,
 * which has no space in the bar. */
function DraftLine({
  capabilities,
  bar: { up },
  draft,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly bar: TopBarData;
  readonly draft: TopBarDraft;
}) {
  return (
    <div
      className={`px-4 py-2 medium:px-aula-6 wide:px-aula-3 upto640:flex upto640:flex-wrap upto640:items-center upto640:gap-x-3 upto640:gap-y-1 ${FOCUS}`}
    >
      {up?.level != null && <DraftName capabilities={capabilities} level={up.level} />}
      <ShownRevisionLine capabilities={capabilities} revision={draft.revision} ended={draft.state !== "open"} />
    </div>
  );
}

/** The page of a video link: the app's top bar with the next video of the playlist, then the player of the one
 * video in a frame, then its issues or, on a draft, the comments on it and the issues that the draft closes. Each
 * video gets a new frame. The address bar keeps the app's URL. */
export function Video({
  capabilities,
  bar,
  head,
  frame,
  next,
  issues,
  draftIssues,
  closed,
  comments,
  otherOpenComments,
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
  /** The voice that the player has now. Null: the page does not know its times, or the player did not start. */
  const [narrator, setNarrator] = useState<string | null | undefined>(null);
  const above = { paragraphs, narrator, way };
  const project = quoted(bar.up?.project ?? address);
  // The link to share is that of the published video. A video of a draft or of a version is at a commit.
  const names = {
    project: bar.codeMode ? `${project} (address: ${org}/${address})` : project,
    it: `the video ${quoted(title)}${share == null ? ` at the commit ${video.commit}` : ""}`,
  };
  return (
    <PlayerPage
      capabilities={capabilities}
      bar={
        <>
          <DocumentHead head={head} />
          <TopBar
            capabilities={capabilities}
            full
            data={bar}
            next={next}
            {...profileActions(capabilities, bar, url)}
            onCopy={(text) => capabilities.clipboard.writeText(text)}
          >
            {bar.rights.includes("export") && <DownloadButton capabilities={capabilities} names={names} />}
            {share != null && (
              <>
                <span className="flex-none upto640:hidden">
                  <VisibilityBadge visibility={share.visibility} />
                </span>
                <ShareButton title={title} share={share} />
              </>
            )}
          </TopBar>
          {share != null && (
            // The top bar of a phone has no space for it.
            <div className="hidden px-4 py-2 upto640:block">
              <VisibilityBadge visibility={share.visibility} />
            </div>
          )}
          {bar.draft != null && <DraftLine capabilities={capabilities} bar={bar} draft={bar.draft} />}
        </>
      }
      frame={{
        title,
        src: frame,
        takes,

        onWrite: ({ chapterNumber, number }) => {
          if (takes == null) return;
          // The frame can send a false paragraph.
          const index = paragraphs.findIndex((one) => one.chapterNumber === chapterNumber && one.number === number);
          if (index < 0) return;
          setAt(index);
          setWriting(true);
          // The dialog can be open: the person then writes on the new paragraph.
          field.current?.focus();
        },
        onNarrator: setNarrator,
      }}
      below={
        <div className={`px-4 pt-3 pb-16 medium:px-aula-6 wide:px-aula-3 ${FOCUS}`}>
          {draft == null || bar.draft == null ? (
            <VideoIssues
              capabilities={capabilities}
              codeMode={bar.codeMode}
              org={org}
              address={address}
              archived={bar.archived}
              rights={bar.rights}
              issues={issues}
              closed={closed}
              video={{ ...above, row: "issue" }}
            />
          ) : (
            <div className="flex flex-col gap-8">
              <DraftComments
                capabilities={capabilities}
                rights={bar.rights}
                codeMode={bar.codeMode}
                draft={{
                  org,
                  address,
                  branch: draft,
                  commentCommit: video.commit,
                  state: bar.draft.state,
                  comments,
                  archived: bar.archived,
                }}
                below={{ video: { ...above, row: "comment" }, otherOpen: otherOpenComments }}
              />
              <DraftVideoIssues
                capabilities={capabilities}
                codeMode={bar.codeMode}
                org={org}
                address={address}
                issues={draftIssues}
                video={{ ...above, row: "issue" }}
              />
            </div>
          )}
        </div>
      }
    >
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
        // The URL has the revision: its commit is always the same.
        <NewCommentDialog
          capabilities={capabilities}
          draft={{ org, address, branch: draft, commit: video.commit }}
          on={{ video, narrator, at, onAt: setAt, field }}
          open={writing}
          onOpenChange={setWriting}
        />
      )}
    </PlayerPage>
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
  const { org, address } = project;
  const { search } = usePageList(capabilities, { name: "Search versions", views: ONE_VIEW });
  const { words } = search;
  const shown = versions.filter(({ number, publishedBy, draftName, summary }) =>
    matches(words, [`Version ${String(number)}`, publishedBy, draftName, summary]),
  );
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="history">
      <ListHead search={search} />
      {shown.length === 0 ? (
        <EmptyList
          search={search}
          what="version"
          title="No version yet"
          description="Publish a draft to make the first version."
        />
      ) : (
        <LayerCard render={<ol aria-label="Versions" />}>
          {shown.map((version) => (
            <LinkRow key={version.commit} as="li" className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                <RowLink
                  capabilities={capabilities}
                  to="/{org}/projects/{address}/history/{version}"
                  params={{ org, address, version: version.number }}
                >
                  <Marked text={`Version ${String(version.number)}`} words={words} />
                </RowLink>
                <span className="text-kumo-subtle">
                  <Marked text={version.publishedBy} words={words} /> published it ·{" "}
                  <time dateTime={version.date} title={shortTime(version.date)}>
                    {dayTime(version.date)}
                  </time>{" "}
                  · from the draft{" "}
                  <span className="text-kumo-default">
                    <Marked text={version.draftName} words={words} />
                  </span>
                </span>
                <span>
                  <Marked text={version.summary} words={words} />
                </span>
              </span>
              {bar.codeMode && (
                <RowPart>
                  <CommitRef capabilities={capabilities} org={org} address={address} commit={version.commit} />
                </RowPart>
              )}
            </LinkRow>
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
  downloads,
}: DownloadsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const { org, address } = project;
  const list = useServerList(capabilities, { name: "Search downloads", views: ONE_VIEW, only: ["downloads"] });
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="downloads">
      <ListHead search={list.search} />
      <DownloadsList
        capabilities={capabilities}
        org={org}
        address={address}
        list={list}
        rights={bar.rights}
        codeMode={bar.codeMode}
        downloads={downloads}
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
      <SettingsSections capabilities={capabilities} app={app} rights={bar.rights} project={project} />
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
  retry,
  commits,
  commitCount,
  runs,
  current,
  changes,
  base,
  codeChanges,
  info,
}: VersionProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const { url } = usePage();
  const tabs = viewTabs(url, bar.codeMode, commitCount, []);
  const view = shownTab(url, tabs);
  const build = buildState(check, false);
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      {(isActive({ state: build }) || runs.some(isActive)) && <ReloadPage every="building" />}
      <PageHeader
        title={`Version ${String(version.number)}`}
        below={
          <FactsLine
            facts={[
              ...(bar.codeMode
                ? [
                    {
                      id: "state",
                      fact: (
                        <RunStateLabel
                          capabilities={capabilities}
                          org={org}
                          address={address}
                          run={runOfCheck(check)}
                          link
                        />
                      ),
                    },
                    ...gitFacts(capabilities, { org, address, commit: version.commit, branch: "main" }),
                  ]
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
                    <DraftLink
                      capabilities={capabilities}
                      org={org}
                      address={address}
                      branch={version.draft}
                      name={draftName}
                    />
                  </>
                ),
              },
            ]}
          />
        }
      >
        {info != null && <InfoMenu name={`version ${String(version.number)}`} info={info} />}
      </PageHeader>
      <div className={REVIEW}>
        <div className="flex flex-col gap-4">
          <PageTabs capabilities={capabilities} label="Version views" inPage current={view} tabs={tabs} />
          <NotReadyBanner
            capabilities={capabilities}
            org={org}
            address={address}
            of={{ kind: "version", number: version.number }}
            state={build}
            rights={bar.rights}
            retry={retry}
            ended={false}
          />
          <GitView
            capabilities={capabilities}
            view={view}
            page={{ bar, org, address, current, commits, runs, changes, base, codeChanges }}
            branch={version.draft}
            build={false}
          />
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
          <PageButton capabilities={capabilities} variant="primary" href={back}>
            Go back
          </PageButton>
        )}
        <PageButton capabilities={capabilities} variant={back == null ? "primary" : "secondary"} href={bar.home}>
          Home
        </PageButton>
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
 * then the title and the description. Only for a listed project, the bar has the way up to the project and the next video. */
export function Watch({
  capabilities,
  bar,
  head,
  frame,
  next,
}: WatchProps & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability | AppearanceCapability>;
}) {
  const { title, description } = head;
  return (
    <PlayerPage
      capabilities={capabilities}
      bar={
        <>
          <DocumentHead head={head} />
          <TopBar
            capabilities={capabilities}
            full
            data={bar}
            next={next}
            onCopy={(text) => capabilities.clipboard.writeText(text)}
          />
        </>
      }
      frame={{ title, src: frame }}
      below={
        <div className="max-w-[960px] px-4 py-4 medium:px-aula-6 wide:px-aula-3">
          <PageHeader
            title={title}
            below={description != null && <p className="m-0 text-[17px] leading-6 wrap-anywhere">{description}</p>}
          />
        </div>
      }
    />
  );
}

/** The page of the changes of one video of a draft or of a version. */
export function VideoDiff({
  capabilities,
  bar,
  head,
  video,
  from,
  base,
}: VideoDiffProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const { link } = video;
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader
        type="Changes of a video"
        title={video.title}
        tag={<ChangeBadge state={video.state} />}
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
          <PageButton capabilities={capabilities} variant="secondary" size="lg" href={link}>
            Watch
          </PageButton>
        )}
      </PageHeader>
      <section aria-label="Changes" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Text variant="heading">{changesHeading(base)}</Text>
          <p>{videoRowLine(video)}</p>
        </div>
        <LayerCard className="p-4">
          <VideoBody capabilities={capabilities} video={video} codeMode={bar.codeMode} />
        </LayerCard>
      </section>
    </Shell>
  );
}

/** The component of each page, by the name that the server gives. */
export const pages = {
  Orgs,
  Authorize,
  Videos,
  Welcome,
  ListedHome,
  Project,
  Code,
  Branches,
  OrgDrafts,
  OrgIssues,
  Branch,
  Commits,
  Commit,
  Runs,
  ProjectRuns,
  Activity,
  Narration,
  InstallActivity,
  InstallOrgs,
  InstallPeople,
  InstallSettings,
  People,
  OrgSettings,
  Issues,
  Run,
  History,
  Downloads,
  ProjectSettings,
  Version,
  Video,
  Watch,
  ListedProject,
  VideoDiff,
  Error,
};
