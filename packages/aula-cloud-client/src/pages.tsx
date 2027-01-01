// The pages of the web app: each shows the props that its route of the server gives
// (src/web.ts). The page `/` is in orgs.tsx. The home page of an organization shows each project as one panel, with one row for each playlist, and
// its button New project opens the dialog that creates a project. The page of a project has tabs
// for its published videos, its drafts, its history (the versions of main), the MP4 files (Downloads) and its settings, and its
// code and builds with code mode on. A video opens at its published link, in the player of its aula version. code.tsx has the
// code browser and the changed files. The list of playlists is `Playlists` of aula-ui
// (#2155), at its small size. Each card shows the thumbnail that the build stored.
//
// Each move between pages of the app is an Inertia visit (#2246), through the `inertia` capability
// of the bag (capabilities.ts) that each page gets as its `capabilities` prop and passes down: a
// `InertiaLink` of aula-inertia/react, a button that is a link (page-button.tsx), a row that is a link (link-row.tsx), `navigate`
// (the `onPlay` of the playlist), and the actions of `cloudApp` (`useAction`, or `capabilities.inertia.post`). Only a move
// out of the app (sign in, sign out) loads a document.
import type { Capabilities } from "@beff/diy";
import { Banner, Button, DropdownMenu, Empty, LayerCard, Table, Text } from "@cloudflare/kumo";
import { MODE_FRAME, type ShownView } from "aula-contract";
import { usePage } from "@inertiajs/react";
import { FolderOpenIcon } from "@phosphor-icons/react";
import { useAction } from "aula-inertia/react";
import { fill, plural } from "aula-ui/ui-catalog";
import { Fragment, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { ActivityDays } from "./activity.tsx";
import { saidOf, saidOfAdmin } from "./activity-texts.ts";
import { cloudApp } from "./app.ts";
import { CodeBrowser, CodeDiff } from "./code.tsx";
import type {
  ActivityProps,
  ActivityView,
  BranchProps,
  BranchesProps,
  BranchRow,
  CodeChanges,
  CodeProps,
  CommitProps,
  CommitsProps,
  DownloadsProps,
  DraftState,
  HistoryProps,
  InstallActivityProps,
  InstallOrgsProps,
  InstallPeopleProps,
  InstallSettingsProps,
  IssuesProps,
  OrgDraftsProps,
  OrgIssuesProps,
  NarrationProps,
  PageTab,
  PeopleProps,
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
  PageHead,
  ListedProjectProps,
  OrgSettingsProps,
  Right,
  VersionRow,
} from "./generated/contract.ts";
import { actorOf, buildState, codeLink, isActive, levelName, versionLine, videoRowLine } from "./page-texts.ts";
import { DraftErrors } from "./annotations.tsx";
import { FailedCopies } from "./copies.tsx";
import { DoneByLine, Person } from "./done-by.tsx";
import { DownloadsList } from "./downloads-table.tsx";
import { DownloadButton } from "./download-button.tsx";
import { DraftBadge } from "./draft-badge.tsx";
import { DraftName, FOCUS, TopBar } from "./top-bar.tsx";
import type {
  AppearanceCapability,
  CalendarCapability,
  ClipboardCapability,
  CloudInertiaCapability,
  CloudShellCapability,
  TimerCapability,
  FetchCapability,
} from "./capabilities.ts";
import { ArchivedBadge } from "./archived-badge.tsx";
import { Authorize } from "./authorize.tsx";
import { FirstVideo, STEPS } from "./agent-steps.tsx";
import { ChangeBadge, changesHeading, VideoBody, VideoChanges } from "./changes.tsx";
import { DraftIssues, DraftIssuesLine, DraftVideoIssues, VideoIssues } from "./issues.tsx";
import { useWayBack } from "./way-back.tsx";
import { DraftComments } from "./draft-comments.tsx";
import { DraftLink } from "./draft-link.tsx";
import { InfoMenu } from "./info-menu.tsx";
import { PageTabs, type TabItem } from "./page-tabs.tsx";
import { PAGE, Shell, signOut } from "./shell.tsx";
import { Orgs } from "./orgs.tsx";
import { PageButton } from "./page-button.tsx";
import { AskAboutSounds } from "./prompt-menu.tsx";
import { PageHeader } from "aula-ui/page-header";
import { AddPerson, MembersTable } from "./people.tsx";
import { PAGE_KIND, PageTag } from "./page-tag.tsx";
import { EmptyList, ListHead } from "./list-head.tsx";
import { inQuery, ONE_VIEW, usePageList, useServerList, withQuery } from "./use-list-search.ts";
import { Marked } from "./marked.tsx";
import { PageAfterControls, PageControls } from "./page-controls.tsx";
import { FactsLine } from "./facts-line.tsx";
import { Filled } from "./filled.tsx";
import { BranchRef, CommitRef, runOfCheck, RunStateLabel, stateText, WarningBadge } from "./git-parts.tsx";
import { CommitsTable } from "./commits-table.tsx";
import { OrgsTable, PeopleTable } from "./install-lists.tsx";
import { InstallSettingsForm } from "./install-settings.tsx";
import { ErrorPage } from "./error-page.tsx";
import { HomeShell } from "./home-shell.tsx";
import { ListedHome, Videos, Welcome } from "./home.tsx";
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
import { notReadyPrompt, type NotReadyOf, promptProject, promptVideo, runPrompt } from "./prompts.ts";
import { textOfDraftRefusal } from "./refusals.ts";
import { NewIssueDialog } from "./new-issue-dialog.tsx";
import { NewCommentDialog } from "./new-comment-dialog.tsx";
import { useField } from "./reason-dialog.tsx";
import { NOT_STARTED, START_MS } from "./not-started.ts";
import { onPlayer, PLAYER_FRAME, type PlayerHeard, sendPlaylist, sendMode, sendTakes } from "./player-messages.ts";
import { OrgSettingsSections } from "./org-settings.tsx";
import { PersonSettings } from "./person-settings.tsx";
import { PlaylistRows, ProjectCountsLine } from "./project.tsx";
import { SettingsSections } from "./project-settings.tsx";
import { ReloadPage } from "./reload-page.tsx";
import { Revisions, RevisionState, ShownRevisionLine } from "./revisions.tsx";
import { NOT_READY_TONE, StateBanner, TONE_COLOR } from "./state-banner.tsx";
import { RenameDialog } from "./rename-dialog.tsx";
import { ListedRows } from "./listed.tsx";
import { DocumentHead } from "./document-head.tsx";
import { ShareButton } from "./share.tsx";
import { VisibilityBadge } from "./visibility.tsx";
import { matches } from "./search.ts";
import { PageLink } from "./page-link.tsx";
import { VideoList } from "./videos.tsx";
import { cloudStrings, type CloudStrings, counted } from "./ui-catalog/index.ts";

/** A list of names and values, with a long id that breaks at the edge of the screen. */
const FACTS = "grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5 wrap-anywhere";

/** The button that opens the first video of a commit. It is there when the build passed. */
function OpenVideo({
  capabilities,
  strings,
  href,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly href: string;
}) {
  return (
    <PageButton capabilities={capabilities} variant="primary" size="sm" href={href}>
      {strings.commits.openVideo}
    </PageButton>
  );
}

type ProjectTab = "videos" | "code" | "branches" | "issues" | "history" | "downloads" | "runs" | "settings";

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
  readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability>;
  readonly bar: TopBarData;
  readonly head: PageHead;
  readonly project: ProjectHead;
  readonly tab: ProjectTab;
  readonly children: ReactNode;
}) {
  const strings = cloudStrings(bar.language);
  const params = { org, address };
  const tabs: TabItem<ProjectTab>[] = [
    { id: "videos", link: { to: "/{org}/projects/{address}", params }, label: strings.projectTabs.videos },
    {
      id: "branches",
      link: { to: "/{org}/projects/{address}/drafts", params },
      label: strings.projectTabs.drafts,
      counter: {
        count: openDrafts,
        name: fill(strings.home.openOf, { tab: strings.projectTabs.drafts, count: openDrafts }),
      },
    },
    {
      id: "issues",
      link: { to: "/{org}/projects/{address}/issues", params },
      label: strings.projectTabs.issues,
      counter: {
        count: openIssues,
        name: fill(strings.home.openOf, { tab: strings.projectTabs.issues, count: openIssues }),
      },
    },
    { id: "history", link: { to: "/{org}/projects/{address}/history", params }, label: strings.projectTabs.history },
    {
      id: "downloads",
      link: { to: "/{org}/projects/{address}/downloads", params },
      label: strings.projectTabs.downloads,
    },
  ];
  const codeTabs: TabItem<ProjectTab>[] = [
    { id: "runs", link: { to: "/{org}/projects/{address}/runs", params }, label: strings.projectTabs.runs },
    { id: "code", link: { to: "/{org}/projects/{address}/tree", params }, label: strings.projectTabs.code },
  ];
  // The tab of this page stays when a person turns code mode off on it.
  tabs.push(...codeTabs.filter(({ id }) => bar.codeMode || id === tab));
  if (!bar.archived && bar.rights.includes("renameProject"))
    tabs.push({
      id: "settings",
      link: { to: "/{org}/projects/{address}/settings", params },
      label: strings.projectTabs.settings,
    });
  const title = tab === "videos" ? null : tabs.find(({ id }) => id === tab)?.label;
  return (
    <Shell capabilities={capabilities} bar={bar} head={head} title={title}>
      <PageHeader
        type={strings.projectTabs.project}
        title={name}
        // Nobody watches an archived project with no sign-in, whatever its visibility was.
        tag={
          bar.archived ? (
            <ArchivedBadge strings={strings} />
          ) : (
            <VisibilityBadge strings={strings} visibility={visibility} />
          )
        }
        below={
          <ProjectCountsLine
            capabilities={capabilities}
            strings={strings}
            codeMode={bar.codeMode}
            org={org}
            address={address}
            counts={counts}
            archived={archived}
          />
        }
      >
        {share == null ? null : <ShareButton strings={strings} title={name} share={share} large />}
      </PageHeader>
      <PageTabs
        capabilities={capabilities}
        strings={strings}
        label={strings.projectTabs.tabs}
        current={tab}
        tabs={tabs}
      />
      {children}
    </Shell>
  );
}

/** A video in the player of its aula version, in a frame. The name of the frame gives the
 * player the mode of the page before its first paint. The mode can change before the player listens, so a frame
 * that loaded gets it again. A frame that loaded also gets `takes` and `playlist`, and gets those of another `video` when the
 * page changes to it. When the player does not start, an error covers the frame until it does. */
function VideoFrame({
  capabilities,
  strings,
  title,
  src,
  video,
  takes,
  playlist,
  onWrite,
  onNarrator,
  onView,
  onVideo,
}: Omit<PlayerHeard, "onStarted"> & {
  readonly strings: CloudStrings;
  capabilities: Capabilities<AppearanceCapability | TimerCapability>;
  title: string;
  src: string;
  /** What names the video of `takes` and `playlist`. Null: the player shows another one. */
  video: string | null | undefined;
  /** What a person can write: the player shows its write button. */
  takes?: VideoProps["takes"] | null | undefined;
  /** The playlist of the video: the player shows it, and opens its videos. */
  playlist: VideoProps["playlist"];
}) {
  const { subscribe, mode } = capabilities.appearance;
  const [start, setStart] = useState<"waits" | "late" | "started">("waits");
  /** The last video that the player got `takes` and `playlist` of. Null: the frame did not load. */
  const told = useRef<string | null | undefined>(null);
  const tell = (frame: HTMLIFrameElement): void => {
    if (video == null) return;
    told.current = video;
    if (takes != null) sendTakes(frame, takes);
    if (playlist != null) sendPlaylist(frame, playlist);
  };
  return (
    <div
      className="relative h-full min-h-0"
      ref={() => (start === "waits" ? capabilities.timer(START_MS, () => setStart("late")) : undefined)}
    >
      <iframe
        {...{ [PLAYER_FRAME]: "" }}
        ref={(frame) => {
          if (frame == null) return undefined;
          if (told.current != null && told.current !== video) tell(frame);
          return onPlayer(frame, { onStarted: () => setStart("started"), onWrite, onNarrator, onView, onVideo });
        }}
        name={MODE_FRAME + useSyncExternalStore(subscribe, mode)}
        title={title}
        src={src}
        onLoad={({ currentTarget: frame }) => {
          sendMode(frame, mode());
          tell(frame);
        }}
        allow="autoplay *; fullscreen *; screen-wake-lock *"
        className="block h-full w-full border-0"
      />
      {start === "late" && (
        <p role="alert" className={`${NOT_STARTED} text-[16px] leading-6`}>
          {strings.video.notStarted}
        </p>
      )}
    </div>
  );
}

/** The Videos tab of a project: its playlists, or the steps to a first video. */
function Project({
  capabilities,
  bar,
  head,
  project,
  connector,
  agentSetups,
  playlists,
  failedCopies,
}: ProjectProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  const { org, address, name } = project;
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="videos">
      <FailedCopies
        capabilities={capabilities}
        strings={strings}
        project={project}
        hosts={failedCopies}
        canRepair={!bar.archived && bar.rights.includes("changeCopies")}
      />
      {playlists.length === 0 && !bar.rights.includes("push") ? (
        <Empty title={strings.projectTabs.noVideo} />
      ) : playlists.length === 0 ? (
        <LayerCard className={STEPS}>
          <FirstVideo
            capabilities={capabilities}
            strings={strings}
            name={name}
            connector={connector}
            agentSetups={agentSetups}
          />
        </LayerCard>
      ) : (
        <LayerCard>
          <PlaylistRows
            capabilities={capabilities}
            strings={strings}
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

/** The states of a draft that a list shows one at a time. */
const DRAFTS = ["open", "published", "closed"] as const satisfies readonly DraftState[];

/** The drafts of a project, one state at a time, or the open ones of all the projects: then a row has the name of its project. A
 * row opens the page of the draft. Code mode adds the branch. */
function DraftsList({
  capabilities,
  bar,
  org,
  address,
  branches,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly bar: TopBarData;
  readonly org: string;
  /** The project of the list. Null: the list has the open drafts of all the projects. */
  readonly address: string | null | undefined;
  readonly branches: readonly BranchRow[];
}) {
  const strings = cloudStrings(bar.language);
  const all = address == null;
  const {
    search,
    value: view,
    onChange,
  } = usePageList<DraftState>(capabilities, {
    name: strings.drafts.search,
    views: all ? ["open"] : DRAFTS,
  });
  const { words } = search;
  const found = branches.filter(({ name, author, branch, projectName }) =>
    matches(words, [name, author, bar.codeMode ? branch : "", all ? projectName : ""]),
  );
  const shown = found.filter(({ state }) => state === view);
  return (
    <>
      <ListHead
        strings={strings}
        search={search}
        choice={
          all
            ? null
            : {
                name: strings.drafts.which,
                value: view,
                options: DRAFTS.map((id) => ({
                  id,
                  word: strings.drafts.views[id],
                  count: found.filter(({ state }) => state === id).length,
                })),
                onChange,
              }
        }
      />
      {shown.length === 0 ? (
        <EmptyList strings={strings} search={search} title={strings.drafts.none[view]} />
      ) : (
        <LayerCard>
          {/* Fixed columns: they stay when a person chooses other drafts. */}
          <Table layout="fixed">
            <colgroup>
              <col />
              {all && <col className="w-[22%] upto640:hidden" />}
              {bar.codeMode && <col className="w-[26%] upto640:hidden" />}
              <col className="w-[22%] upto640:hidden" />
            </colgroup>
            <Table.Header>
              <Table.Row>
                <Table.Head>{strings.draft.draft}</Table.Head>
                {all && <Table.Head className="upto640:hidden">{strings.projectTabs.project}</Table.Head>}
                {bar.codeMode && <Table.Head className="upto640:hidden">{strings.drafts.branch}</Table.Head>}
                <Table.Head className="upto640:hidden">{strings.drafts.updatedBy}</Table.Head>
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
                              strings={strings}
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
                        <span className="hidden text-kumo-subtle upto640:block">
                          <LocalTime capabilities={capabilities} strings={strings} time={draft.time} />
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
                      <span className="text-kumo-subtle">
                        <LocalTime capabilities={capabilities} strings={strings} time={draft.time} />
                      </span>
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
function Branches({
  capabilities,
  bar,
  head,
  project,
  branches,
}: BranchesProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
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
function OrgDrafts({
  capabilities,
  branches,
  ...page
}: OrgDraftsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  return (
    <HomeShell capabilities={capabilities} page={page} tab="drafts" title={cloudStrings(page.bar.language).home.drafts}>
      <DraftsList capabilities={capabilities} bar={page.bar} org={page.org} address={null} branches={branches} />
    </HomeShell>
  );
}

/** The Issues tab: the issues of all the videos of the project, the open or the closed ones, the newest first. */
function Issues({
  capabilities,
  bar,
  head,
  project,
  open,
  closed,
  ...list
}: IssuesProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="issues">
      <ProjectIssues
        capabilities={capabilities}
        strings={strings}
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
function OrgIssues({
  capabilities,
  issues,
  ...page
}: OrgIssuesProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(page.bar.language);
  return (
    <HomeShell capabilities={capabilities} page={page} tab="issues" title={strings.home.issues}>
      <ProjectIssues
        capabilities={capabilities}
        strings={strings}
        codeMode={page.bar.codeMode}
        org={page.org}
        address={null}
        archived={false}
        rights={page.bar.rights}
        issues={issues}
      />
    </HomeShell>
  );
}

/** The banner of a commit, or of a build of a commit, that is not the newest one of its draft. */
function NewerCommit({
  capabilities,
  strings,
  org,
  address,
  branch,
  newest: { commit, subject },
  action,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly branch: string;
  readonly newest: Squashed;
  readonly action?: ReactNode | null | undefined;
}) {
  return (
    <StateBanner tone="default" action={action}>
      <Filled
        text={strings.commits.newer}
        parts={{
          commit: <CommitRef capabilities={capabilities} org={org} address={address} branch={branch} commit={commit} />,
          subject: (
            <PageLink
              capabilities={capabilities}
              to="/{org}/projects/{address}/commits/{...branch}/{commit}"
              params={{ org, address, branch, commit }}
            >
              {subject}
            </PageLink>
          ),
        }}
      />
    </StateBanner>
  );
}

/** The banner of a draft or of a version whose videos are not ready: what the state is, and the one thing that a person
 * can do. It is the same with code mode on. */
function NotReadyBanner({
  capabilities,
  strings,
  org,
  address,
  rights,
  of,
  state,
  retry,
  needsPerson,
  ended,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly strings: CloudStrings;
  readonly org: string;
  readonly address: string;
  readonly rights: readonly Right[];
  readonly of: NotReadyOf;
  readonly state: RunState | "none";
  readonly retry: BranchProps["retry"];
  /** The person who pushed it did not sign in, so the server starts no build. */
  readonly needsPerson: boolean;
  /** The draft is closed: a person can do nothing here. */
  readonly ended: boolean;
  readonly children?: ReactNode | null | undefined;
}) {
  const { url } = usePage();
  if (state === "passed") return null;
  const { notReady } = strings;
  const tone = NOT_READY_TONE[state];
  const more = needsPerson ? notReady.needsPerson : state === "stopped" ? notReady.whyStopped : null;
  const name = fill(of.kind === "draft" ? strings.draft.revision : strings.versions.version, { number: of.number });
  const action =
    ended || isActive({ state }) ? null : state === "failed" ? (
      rights.includes("push") && (
        <AskAgent
          capabilities={capabilities}
          strings={strings}
          prompt={notReadyPrompt(strings, { org, address }, of)}
          place="state"
        />
      )
    ) : retry == null || !rights.includes("retryRun") ? null : (
      <RetryButton capabilities={capabilities} strings={strings} org={org} run={retry} back={url} />
    );
  return (
    <StateBanner tone={tone} building={isActive({ state })} action={action}>
      <span className={`font-medium ${TONE_COLOR[tone]}`}>{fill(notReady[state], { of: name })}</span>.
      {!ended && more != null && ` ${more}`}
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
  {
    id: "commit",
    fact: <CommitRef capabilities={capabilities} org={org} address={address} branch={branch} commit={commit} />,
  },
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
  { draft }: CloudStrings,
  url: string,
  codeMode: boolean,
  commitCount: number,
  ofDraft: readonly Omit<TabItem<PageTab>, "link">[],
): readonly TabItem<PageTab>[] =>
  [
    { id: FIRST_TAB, label: draft.changes },
    { id: "videos" as const, label: draft.videos },
    ...ofDraft,
    ...(codeMode
      ? ([
          {
            id: "commits",
            label: draft.commits,
            kind: "codeMode",
            counter: { count: commitCount, name: fill(draft.countOf, { tab: draft.commits, count: commitCount }) },
          },
          { id: "runs", label: draft.runs, kind: "codeMode" },
        ] as const)
      : []),
  ].map((tab) => ({ ...tab, link: { href: tabHref(url, tab.id) } }));

/** The tab on the screen. The page of a URL with a tab of code mode shows the first tab when code mode is off. */
const shownTab = (url: string, tabs: readonly TabItem<PageTab>[]): PageTab =>
  tabs.find(({ id }) => id === inQuery(url, "tab"))?.id ?? FIRST_TAB;

/** The tab Commits of a draft and of a version. */
function CommitsView({
  capabilities,
  strings,
  org,
  address,
  branch,
  commits,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability | CalendarCapability>;
  readonly org: string;
  readonly address: string;
  /** The branch of the draft. */
  readonly branch: string;
  readonly commits: readonly CommitRow[];
}) {
  return (
    <section aria-label={strings.draft.commits} className="flex flex-col items-start gap-4 *:w-full">
      {commits.length === 0 ? (
        <Empty title={strings.draft.noNewCommit} />
      ) : (
        <CommitsTable
          capabilities={capabilities}
          strings={strings}
          label={strings.draft.commits}
          org={org}
          address={address}
          branch={branch}
          commits={commits}
        />
      )}
      <p className="m-0">
        <PageLink
          capabilities={capabilities}
          to="/{org}/projects/{address}/commits/{...branch}"
          params={{ org, address, branch }}
        >
          {strings.draft.allCommits}
        </PageLink>
      </p>
    </section>
  );
}

/** The changes of the code of a draft or of a version, from the version before it. */
function ChangedCode({
  capabilities,
  strings,
  org,
  address,
  base,
  changes,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly base: Extract<Base, { readonly kind: "version" }>;
  readonly changes: CodeChanges | null | undefined;
}) {
  return (
    <section aria-label={strings.changes.codeChanges} className="flex flex-col gap-2">
      <Text variant="heading" as="h2">
        {fill(strings.changes.codeChangesFrom, { number: base.number })}{" "}
        <CommitRef capabilities={capabilities} org={org} address={address} branch="main" commit={base.commit} />
      </Text>
      {changes != null && <CodeDiff strings={strings} changes={changes} />}
    </section>
  );
}

/** The tabs that a draft page and a version page both have: Videos, Commits, Runs and Changes. */
function GitView({
  capabilities,
  strings,
  view,
  page: { bar, org, address, current, commits, runs, changes, base, codeChanges },
  branch,
  build,
}: {
  readonly strings: CloudStrings;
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
        strings={strings}
        org={org}
        address={address}
        branch={branch}
        current={current}
        codeMode={bar.codeMode}
        build={build}
      />
    );
  if (view === "commits")
    return (
      <CommitsView
        capabilities={capabilities}
        strings={strings}
        org={org}
        address={address}
        branch={branch}
        commits={commits}
      />
    );
  if (view === "runs") return <BranchRuns capabilities={capabilities} strings={strings} scope="branch" runs={runs} />;
  return (
    <>
      <VideoChanges
        capabilities={capabilities}
        strings={strings}
        org={org}
        address={address}
        changes={changes}
        codeMode={bar.codeMode}
        base={base}
      />
      {bar.codeMode && base.kind === "version" && (
        <ChangedCode
          capabilities={capabilities}
          strings={strings}
          org={org}
          address={address}
          base={base}
          changes={codeChanges}
        />
      )}
    </>
  );
}

/** The actions of a draft. **Publish** is the main one. The other ones are in a menu, with Info. When nobody
 * can publish the draft, **Publish** is disabled: the reason is below the title, or in the banner of the videos that are not
 * ready. */
function DraftActions({
  capabilities,
  strings,
  draft: { bar, org, address, branch, commit, newest, name, state, notPublishable, info },
  openComments,
  commentsHref,
  onComments,
}: {
  readonly strings: CloudStrings;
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
          {counted(strings.draft.openComments, openComments, strings)}
        </PageButton>
      )}
      {/* One group: with no space for it, the two take the next line together. */}
      <div className="flex items-center gap-2">
        {state !== "published" && rights.includes("publishDraft") && (
          <Button
            variant="primary"
            size="lg"
            disabled={notPublishable != null}
            loading={publish.pending}
            onClick={() => void publish.submit({ address, branch, commit, back: url }, { preserveScroll: true })}
          >
            {fill(strings.draft.publish, { number: newest.number })}
          </Button>
        )}
        <InfoMenu strings={strings} name={name} info={info}>
          {rights.includes("renameDraft") && (
            <DropdownMenu.Item onClick={() => setRenaming(true)}>{strings.draft.rename}</DropdownMenu.Item>
          )}
          {state === "open" && rights.includes("closeDraft") && (
            <DropdownMenu.Item
              variant="danger"
              disabled={close.pending}
              onClick={() => void close.submit({ address, branch, commit, back: url })}
            >
              {strings.draft.close}
            </DropdownMenu.Item>
          )}
        </InfoMenu>
      </div>
      <RenameDialog
        capabilities={capabilities}
        strings={strings}
        draft={{ org, address, branch, name }}
        open={renaming}
        onOpenChange={setRenaming}
      />
    </div>
  );
}

/** The page of a draft, in the order of a review: its name with its actions, why
 * an action was refused, its tabs (Changes from its base, the first one,
 * the Videos of its newest passed build, its Comments, and the Issues that it closes), and in code mode the commits that Publish squashes.
 * Code mode adds the ids, the commit hash and the code diff against its base. */
function Branch({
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
  needsPerson,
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
  const strings = cloudStrings(bar.language);
  const { url } = usePage();
  const ended = state === "closed";
  const { author, time, check } = newest;
  const build = buildState(check, ended);
  const openComments = comments.filter((comment) => comment.open).length;
  const tabs = viewTabs(strings, url, bar.codeMode, commitCount, [
    { id: "revisions", label: strings.draft.revisions },
    {
      id: "comments",
      label: strings.draft.comments,
      counter:
        openComments === 0
          ? null
          : {
              count: openComments,
              name: fill(strings.home.openOf, { tab: strings.draft.comments, count: openComments }),
            },
    },
    {
      id: "issues",
      label: strings.draft.issues,
      counter:
        issues.length === 0
          ? null
          : {
              count: issues.length,
              name: fill(strings.draft.countOf, { tab: strings.draft.issues, count: issues.length }),
            },
    },
  ]);
  const view = shownTab(url, tabs);
  const views = useRef<HTMLDivElement>(null);
  const toViews = (): void => views.current?.focus();
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader
        type={
          <>
            {strings.draft.draft}{" "}
            <DraftBadge strings={strings} state={state}>
              {closed != null ? (
                <DoneByLine capabilities={capabilities} strings={strings} what="closed" by={closed} />
              ) : version == null ? null : (
                <Filled
                  text={strings.draft.publishedAs}
                  parts={{
                    version: (
                      <PageLink
                        capabilities={capabilities}
                        to="/{org}/projects/{address}/history/{version}"
                        params={{ org, address, version }}
                      >
                        {fill(strings.draft.version, { number: version })}
                      </PageLink>
                    ),
                  }}
                />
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
                      strings={strings}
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
                { id: "time", fact: <LocalTime capabilities={capabilities} strings={strings} time={time} /> },
              ]}
            />
            {state !== "published" && (
              <>
                {notPublishable != null && (state === "closed" || check?.state === "passed") && (
                  <p className="m-0 text-[14px] text-kumo-subtle">{textOfDraftRefusal(strings, notPublishable)}</p>
                )}
                <DraftIssuesLine
                  capabilities={capabilities}
                  strings={strings}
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
          strings={strings}
          draft={{ bar, org, address, branch, commit, newest, name, state, notPublishable, info }}
          openComments={openComments}
          commentsHref={tabHref(url, "comments")}
          onComments={toViews}
        />
      </PageHeader>
      <div className={REVIEW}>
        {refused != null && (
          <Banner
            variant="error"
            title={strings.draftRefused.actions[refused.action]}
            description={textOfDraftRefusal(strings, refused.why)}
          />
        )}
        {isActive({ state: build }) || runs.some(isActive) ? (
          <ReloadPage key="building" every="building" />
        ) : (
          state === "open" && <ReloadPage key="draft" every="draft" />
        )}
        <div ref={views} tabIndex={-1} className="flex flex-col gap-6 upto640:gap-4">
          <PageTabs
            capabilities={capabilities}
            strings={strings}
            label={strings.draft.views}
            inPage
            current={view}
            tabs={tabs}
          />
          <NotReadyBanner
            capabilities={capabilities}
            strings={strings}
            org={org}
            address={address}
            of={{ kind: "draft", branch, number: newest.number }}
            state={build}
            rights={bar.rights}
            retry={retry}
            needsPerson={needsPerson}
            ended={ended}
          >
            {shown != null &&
              ` ${fill(view === "videos" ? strings.notReady.youSee : strings.notReady.videosShow, { number: shown })}`}
          </NotReadyBanner>
          {/* The server gives the errors only in code mode. */}
          {check?.detail != null && buildErrors.length > 0 && (
            <DraftErrors
              capabilities={capabilities}
              strings={strings}
              run={{ ...check.detail, commit, org, address }}
              errors={buildErrors}
            />
          )}
          {view === "revisions" ? (
            <Revisions
              capabilities={capabilities}
              strings={strings}
              codeMode={bar.codeMode}
              draft={{ org, address, branch, newest, older }}
              ended={ended}
            />
          ) : view === "comments" ? (
            <DraftComments
              capabilities={capabilities}
              strings={strings}
              rights={bar.rights}
              codeMode={bar.codeMode}
              draft={{ org, address, branch, commentCommit, state, comments, archived: bar.archived }}
            />
          ) : view === "issues" ? (
            <DraftIssues
              capabilities={capabilities}
              strings={strings}
              codeMode={bar.codeMode}
              draft={{ org, address, state, issues }}
            />
          ) : (
            <GitView
              capabilities={capabilities}
              strings={strings}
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
function Code({
  capabilities,
  bar,
  head,
  project,
  location,
  branches,
  tree,
  file,
}: CodeProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="code">
      {location == null ? (
        <Empty title={strings.project.nothingPublished} />
      ) : (
        <CodeBrowser
          capabilities={capabilities}
          strings={strings}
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
function Commits({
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
  const strings = cloudStrings(bar.language);
  const { onCursor } = useServerList(capabilities, {
    name: strings.commits.commits,
    views: ONE_VIEW,
    only: ["commits"],
  });
  const published = branch === "main";
  return (
    <Shell
      capabilities={capabilities}
      bar={bar}
      head={head}
      title={published ? strings.commits.published : fill(strings.commits.of, { draft: name })}
    >
      <ItemHead
        strings={strings}
        title={
          published ? (
            fill(strings.commits.publishedOf, { project: projectName })
          ) : (
            <Filled
              text={strings.commits.of}
              parts={{
                draft: (
                  <DraftLink capabilities={capabilities} org={org} address={address} branch={branch} name={name} />
                ),
              }}
            />
          )
        }
        kind={PAGE_KIND["/{org}/projects/{address}/commits/{...branch}"]}
      >
        {!published && (
          <FactsLine
            facts={[
              {
                id: "branch",
                fact: <BranchRef capabilities={capabilities} org={org} address={address} branch={branch} />,
              },
              { id: "total", fact: counted(strings.commits.count, commits.total, strings) },
            ]}
          />
        )}
      </ItemHead>
      {commits.items.length === 0 ? (
        <Empty title={published ? strings.project.nothingPublished : strings.commits.noneYet} />
      ) : (
        <CommitsTable
          capabilities={capabilities}
          strings={strings}
          label={published ? strings.commits.published : strings.commits.commits}
          org={org}
          address={address}
          branch={branch}
          commits={commits.items}
        />
      )}
      <PageControls strings={strings} page={commits} onCursor={onCursor} />
    </Shell>
  );
}

/** One commit: what it is in one head, with the state of its newest build, its parent, its branch and its files, then its
 * build, the changes of its videos, and the code diff against its parent. A page of code mode: it is the same with code mode
 * off. */
function Commit({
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
  const strings = cloudStrings(bar.language);
  // The body of a commit of main is the trailers of its version. Its line `Aula:` is in Info.
  const body = branch !== "main" ? commit.body : commit.body.replace(/^Aula: .*\n?/m, "");
  const { hash, parent, build } = commit;
  const newestRun = build?.runs[0];
  const files = cloudApp.href(codeLink({ org, address }, { ref: hash }));
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <ItemHead
        strings={strings}
        title={commit.subject}
        kind={PAGE_KIND["/{org}/projects/{address}/commits/{...branch}/{commit}"]}
        actions={
          <>
            {commit.video != null && <OpenVideo strings={strings} capabilities={capabilities} href={commit.video} />}
            <PageButton
              capabilities={capabilities}
              variant="secondary"
              size="sm"
              icon={<FolderOpenIcon size={14} aria-hidden="true" />}
              href={files}
            >
              {strings.commits.browse}
            </PageButton>
            {info != null && <InfoMenu strings={strings} name={commit.subject} info={info} />}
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
                <RunStateLabel
                  capabilities={capabilities}
                  strings={strings}
                  org={org}
                  address={address}
                  run={newestRun}
                  link
                />
              ),
            },
            {
              id: "commit",
              fact: (
                <span className="whitespace-nowrap">
                  <Filled
                    text={strings.commits.commit}
                    parts={{
                      commit: (
                        <CommitRef
                          capabilities={capabilities}
                          org={org}
                          address={address}
                          branch={branch}
                          commit={hash}
                          link={false}
                        />
                      ),
                    }}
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
                        <Filled
                          text={strings.commits.parent}
                          parts={{
                            commit: (
                              <CommitRef
                                capabilities={capabilities}
                                org={org}
                                address={address}
                                branch={branch}
                                commit={parent}
                              />
                            ),
                          }}
                        />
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
            { id: "time", fact: <LocalTime capabilities={capabilities} strings={strings} time={commit.time} /> },
          ]}
        />
      </ItemHead>
      {build?.runs.some(isActive) && <ReloadPage every="building" />}
      {newest != null && (
        <NewerCommit
          capabilities={capabilities}
          strings={strings}
          org={org}
          address={address}
          branch={branch}
          newest={newest}
        />
      )}
      {build != null && newestRun != null && (
        <section aria-label={fill(strings.commits.build, { id: build.id })} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <Text variant="heading" as="h2">
              {fill(strings.commits.build, { id: build.id })}
            </Text>
            {build.retryable && bar.rights.includes("retryRun") && (
              <RetryButton
                capabilities={capabilities}
                strings={strings}
                org={org}
                run={newestRun.run}
                name={fill(strings.runs.names.build, { id: build.id })}
                back={null}
              />
            )}
          </div>
          {build.newSpeech != null && (
            <FactsLine
              facts={[
                {
                  id: "speech",
                  fact: fill(plural(strings.commits.newSentences, build.newSpeech.sentences, strings.language), {
                    count: build.newSpeech.sentences.toLocaleString(strings.language),
                    cost: build.newSpeech.cost,
                  }),
                },
              ]}
            />
          )}
          <BranchRuns capabilities={capabilities} strings={strings} scope="build" runs={build.runs} />
        </section>
      )}
      <VideoChanges
        capabilities={capabilities}
        strings={strings}
        org={org}
        address={address}
        changes={changes}
        codeMode
        base={base}
      />
      {codeChanges != null && (
        <section aria-label={strings.commits.changesOfCode} className="flex flex-col gap-2">
          <Text variant="heading" as="h2">
            {strings.commits.changesOfCode}
          </Text>
          {codeChanges.files.length === 0 ? (
            <p className="m-0 text-kumo-subtle">{strings.commits.noFile}</p>
          ) : (
            <CodeDiff strings={strings} changes={codeChanges} />
          )}
        </section>
      )}
    </Shell>
  );
}

/** The page of the activity: what the person and their agent did in the projects, or what each person or agent did, newest
 * first, with a list for each day. */
function Activity({
  capabilities,
  activity,
  ...page
}: ActivityProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(page.bar.language);
  const {
    search,
    shown: view,
    onCursor,
    ...choice
  } = useServerList<ActivityView>(capabilities, {
    name: strings.activity.search,
    views: ["mine", "all"],
    only: ["activity"],
  });
  return (
    <HomeShell capabilities={capabilities} page={page} tab="activity" title={strings.home.activity}>
      <ListHead
        strings={strings}
        search={search}
        choice={{
          ...choice,
          name: strings.activity.whose,
          options: [
            { id: "mine", word: strings.activity.views.mine },
            { id: "all", word: strings.activity.views.all },
          ],
        }}
      />
      {activity.items.length === 0 ? (
        <EmptyList strings={strings} search={search} title={strings.activity.none[view]} />
      ) : (
        <ActivityDays
          capabilities={capabilities}
          strings={strings}
          rows={activity.items.map((row) => ({
            actor: actorOf(strings, row),
            said: saidOf(strings, row, page.bar.codeMode),
            href: row.href,
            times: row.times,
            time: row.time,
          }))}
          words={search.words}
        />
      )}
      <PageAfterControls strings={strings} page={activity} onCursor={onCursor} />
    </HomeShell>
  );
}

/** The choice of an organization admin that names no person. The id of a person is a UUID. */
const EVERYONE = "everyone";

/** The page Narration: what is left of the plan of the person, the cost of each day and of each voice, and the sentences. An organization admin
 * chooses whose use it shows, but the plan is always their own. */
function Narration({
  capabilities,
  plan,
  people,
  days,
  voices,
  calls,
  ...page
}: NarrationProps & {
  readonly capabilities: Capabilities<CloudShellCapability | AppearanceCapability | CalendarCapability>;
}) {
  const strings = cloudStrings(page.bar.language);
  const others = people?.others ?? [];
  const {
    search,
    value: chosen,
    onChange: choose,
    onCursor,
  } = useServerList<string>(capabilities, {
    name: strings.narrationUse.search,
    views: people == null ? [EVERYONE] : [EVERYONE, people.me, ...others.map(({ id }) => id)],
    names: { view: "person" },
    only: ["days", "voices", "calls"],
  });
  return (
    <HomeShell
      capabilities={capabilities}
      page={page}
      tab="narration"
      title={strings.home.narration}
      actions={
        page.bar.rights.includes("useNarrationUrl") && (
          <AskAboutSounds capabilities={capabilities} strings={strings} org={page.org} />
        )
      }
    >
      <Plan capabilities={capabilities} strings={strings} plan={plan} />
      {people != null && others.length > 0 && (
        <ListHead
          strings={strings}
          choice={{
            name: strings.narrationUse.whose,
            long: true,
            value: chosen,
            options: [
              { id: EVERYONE, word: strings.narrationUse.everyone },
              { id: people.me, word: strings.narrationUse.mine },
              ...others.map(({ id, email }) => ({ id, word: email })),
            ],
            onChange: choose,
          }}
        />
      )}
      {voices.length > 0 && <CostOfDays capabilities={capabilities} strings={strings} days={days} voices={voices} />}
      <section aria-label={strings.narrationUse.sentences} className="flex flex-col gap-3">
        <ListHead strings={strings} heading={strings.narrationUse.sentences} search={search} />
        {calls.items.length === 0 ? (
          <EmptyList strings={strings} search={search} title={strings.narrationUse.none} />
        ) : (
          <CallsTable
            capabilities={capabilities}
            strings={strings}
            calls={calls.items}
            hasPerson={people != null}
            words={search.words}
          />
        )}
        <PageAfterControls strings={strings} page={calls} onCursor={onCursor} />
      </section>
    </HomeShell>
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
  const strings = cloudStrings(bar.language);
  const tabs: TabItem<PanelTab>[] = [
    { id: "settings", link: { to: "/-/install-admin-panel" }, label: strings.home.settings },
    { id: "orgs", link: { to: "/-/install-admin-panel/organizations" }, label: strings.panel.orgs },
    { id: "people", link: { to: "/-/install-admin-panel/people" }, label: strings.home.people },
    { id: "activity", link: { to: "/-/install-admin-panel/activity" }, label: strings.home.activity },
  ];
  const shown = tabs.find(({ id }) => id === tab);
  return (
    <Shell
      capabilities={capabilities}
      bar={bar}
      head={head}
      title={`${shown?.label ?? ""} · ${strings.profile.installAdminPanel}`}
    >
      <PageHeader title={strings.profile.installAdminPanel} />
      <PageTabs<PanelTab>
        capabilities={capabilities}
        strings={strings}
        label={strings.panel.tabs}
        current={tab}
        tabs={tabs}
      />
      {children}
    </Shell>
  );
}

function InstallSettings({
  capabilities,
  bar,
  head,
  settings,
}: InstallSettingsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  return (
    <PanelShell capabilities={capabilities} bar={bar} head={head} tab="settings">
      <InstallSettingsForm capabilities={capabilities} strings={cloudStrings(bar.language)} settings={settings} />
    </PanelShell>
  );
}

/** Each organization, in the order of the names. */
function InstallOrgs({
  capabilities,
  bar,
  head,
  orgs,
  people,
}: InstallOrgsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const strings = cloudStrings(bar.language);
  const { search, onCursor } = useServerList(capabilities, {
    name: strings.panel.searchOrgs,
    views: ONE_VIEW,
    only: ["orgs"],
  });
  return (
    <PanelShell capabilities={capabilities} bar={bar} head={head} tab="orgs">
      <ListHead strings={strings} search={search} />
      {orgs.items.length === 0 ? (
        <EmptyList strings={strings} search={search} title={strings.panel.noOrg} />
      ) : (
        <OrgsTable
          capabilities={capabilities}
          strings={strings}
          orgs={orgs.items}
          people={people}
          words={search.words}
        />
      )}
      <PageControls strings={strings} page={orgs} onCursor={onCursor} />
    </PanelShell>
  );
}

/** Each person who signed in, in the order of their emails. */
function InstallPeople({
  capabilities,
  bar,
  head,
  people,
}: InstallPeopleProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  const { search, onCursor } = useServerList(capabilities, {
    name: strings.people.search,
    views: ONE_VIEW,
    only: ["people"],
  });
  return (
    <PanelShell capabilities={capabilities} bar={bar} head={head} tab="people">
      <ListHead strings={strings} search={search} />
      {people.items.length === 0 ? (
        <EmptyList strings={strings} search={search} title={strings.people.none} />
      ) : (
        <PeopleTable capabilities={capabilities} strings={strings} people={people.items} words={search.words} />
      )}
      <PageControls strings={strings} page={people} onCursor={onCursor} />
    </PanelShell>
  );
}

/** What the install admins did, newest first. */
function InstallActivity({
  capabilities,
  bar,
  head,
  activity,
}: InstallActivityProps & {
  readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability>;
}) {
  const strings = cloudStrings(bar.language);
  const { search, onCursor } = useServerList(capabilities, {
    name: strings.activity.search,
    views: ONE_VIEW,
    only: ["activity"],
  });
  return (
    <PanelShell capabilities={capabilities} bar={bar} head={head} tab="activity">
      {activity.items.length === 0 ? (
        <EmptyList strings={strings} search={search} title={strings.activity.none.all} />
      ) : (
        <ActivityDays
          capabilities={capabilities}
          strings={strings}
          rows={activity.items.map(({ person, action, time }) => ({
            actor: person,
            said: saidOfAdmin(strings, action),
            href: null,
            times: 1,
            time,
          }))}
          words={[]}
        />
      )}
      <PageAfterControls strings={strings} page={activity} onCursor={onCursor} />
    </PanelShell>
  );
}

/** The page of the people, only for an organization admin and the owner: each member, in the order of
 * their emails. */
function People({
  capabilities,
  people,
  knownEmails,
  ...page
}: PeopleProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability | FetchCapability> }) {
  const strings = cloudStrings(page.bar.language);
  const { search, onCursor } = useServerList(capabilities, {
    name: strings.people.search,
    views: ONE_VIEW,
    only: ["people"],
  });
  return (
    <HomeShell
      capabilities={capabilities}
      page={page}
      tab="people"
      title={strings.home.people}
      tag={<PageTag strings={strings} kind={PAGE_KIND["/{org}/people"]} place="title" />}
      actions={<AddPerson capabilities={capabilities} strings={strings} org={page.org} knownEmails={knownEmails} />}
    >
      <ListHead strings={strings} search={search} />
      {people.items.length === 0 ? (
        <EmptyList strings={strings} search={search} title={strings.people.none} />
      ) : (
        <MembersTable
          capabilities={capabilities}
          strings={strings}
          org={page.org}
          orgName={page.orgName}
          people={people.items}
          search={search}
        />
      )}
      <PageControls strings={strings} page={people} onCursor={onCursor} />
    </HomeShell>
  );
}

/** The page Settings of an organization. Each member has it: each one but the owner can leave there. */
function OrgSettings({
  capabilities,
  bar,
  head,
  org,
  orgName,
  openItems,
  ...settings
}: OrgSettingsProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const strings = cloudStrings(bar.language);
  return (
    <HomeShell
      capabilities={capabilities}
      page={{ bar, head, org, orgName, openItems }}
      tab="settings"
      title={strings.home.settings}
    >
      <OrgSettingsSections
        capabilities={capabilities}
        strings={strings}
        org={org}
        orgName={orgName}
        rights={bar.rights}
        {...settings}
      />
    </HomeShell>
  );
}

/** The page of the runs of all the projects: the queue, then those that ended, newest first. A page of code mode: it is the
 * same with code mode off. */
function Runs({
  capabilities,
  queue,
  runs,
  ...page
}: RunsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(page.bar.language);
  const list = useServerList(capabilities, { name: strings.runs.search, views: ONE_VIEW, only: ["queue", "runs"] });
  return (
    <HomeShell
      capabilities={capabilities}
      page={page}
      tab="runs"
      title={strings.home.runs}
      tag={<PageTag strings={strings} kind={PAGE_KIND["/{org}/runs"]} place="title" />}
    >
      <RunsList
        capabilities={capabilities}
        strings={strings}
        rights={page.bar.rights}
        address={null}
        list={list}
        queue={queue}
        runs={runs}
      />
    </HomeShell>
  );
}

/** The page of the runs of one project. */
function ProjectRuns({
  capabilities,
  bar,
  head,
  project,
  queue,
  runs,
}: ProjectRunsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  const { address } = project;
  const list = useServerList(capabilities, { name: strings.runs.search, views: ONE_VIEW, only: ["queue", "runs"] });
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="runs">
      <RunsList
        capabilities={capabilities}
        strings={strings}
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
function NotTheCommit({
  strings,
  errors,
  stoppedBy,
}: Pick<RunProps["run"], "errors" | "stoppedBy"> & { readonly strings: CloudStrings }) {
  if (stoppedBy != null) {
    return (
      <StateBanner tone="alert">
        <span className={`font-medium wrap-anywhere ${TONE_COLOR.alert}`}>
          {fill(strings.runs.stoppedBy, { person: stoppedBy })}
        </span>
      </StateBanner>
    );
  }
  return (
    <StateBanner tone="alert">
      <span className={`font-medium ${TONE_COLOR.alert}`}>{strings.runs.serverStopped}</span>
      <span className="block wrap-anywhere whitespace-pre-line first-letter:uppercase">
        {errors.map(({ message }) => message).join("\n")}
      </span>
      <span className="block">{strings.runs.notTheVideos}</span>
    </StateBanner>
  );
}

/** The page of one run, the same for a build and for a download: its number, its build or its download, its state, its
 * errors, its warnings, and its steps with their log. It has Stop and Move to top while it is not ended, and then Retry
 * when its build or its download has no result. The page loads again until the run ends. */
function Run({
  capabilities,
  bar,
  head,
  run,
  commit,
  warnings,
  retryable,
}: RunProps & { readonly capabilities: Capabilities<CloudShellCapability | FetchCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  const { url } = usePage();
  const { state, org, address } = run;
  const errors = state === "failed" ? run.errors : [];
  return (
    <Shell capabilities={capabilities} bar={bar} head={head} title={fill(strings.states.run, { run: run.run })}>
      <ItemHead
        strings={strings}
        title={
          <span className="flex items-center gap-2.5">
            <RunStateLabel
              capabilities={capabilities}
              strings={strings}
              org={org}
              address={address}
              run={run}
              link={false}
              word="label"
              size={20}
            />
            {fill(strings.states.run, { run: run.run })}
          </span>
        }
        kind={PAGE_KIND["/{org}/projects/{address}/runs/{run}"]}
        actions={
          <>
            {bar.rights.includes("push") && state === "failed" && (
              <AskAgent
                capabilities={capabilities}
                strings={strings}
                prompt={runPrompt(strings, run, errors)}
                place="page"
              />
            )}
            {bar.rights.includes("stopRun") && isActive(run) && (
              <RunButtons capabilities={capabilities} strings={strings} run={run} back={url} />
            )}
            {retryable && bar.rights.includes("retryRun") && (
              <RetryButton
                capabilities={capabilities}
                strings={strings}
                org={org}
                run={run.run}
                name={fill(strings.runs.names[run.makes.kind], { id: run.id })}
                back={null}
              />
            )}
          </>
        }
      >
        <p className="m-0 wrap-anywhere">
          <RunTask capabilities={capabilities} strings={strings} run={run} />
        </p>
        <FactsLine
          facts={[
            {
              id: "state",
              fact: (
                <span role="status" className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-kumo-default">{stateText(strings, state, run)}</span>
                  {run.warningCount > 0 && <WarningBadge strings={strings} count={run.warningCount} />}
                </span>
              ),
            },
            ...(run.place != null
              ? [
                  {
                    id: "queue",
                    fact: (
                      <PageLink capabilities={capabilities} to="/{org}/runs" params={{ org }}>
                        {strings.runs.seeQueue}
                      </PageLink>
                    ),
                  },
                ]
              : []),
            { id: "person", fact: actorOf(strings, run) },
            {
              id: "commit",
              fact: (
                <CommitRef
                  capabilities={capabilities}
                  org={org}
                  address={address}
                  branch={run.branch}
                  commit={commit}
                />
              ),
            },
            {
              id: "branch",
              fact: <BranchRef capabilities={capabilities} org={org} address={address} branch={run.branch} />,
            },
            { id: "start", fact: <LocalTime capabilities={capabilities} strings={strings} time={run.createdAt} /> },
            ...(run.milliseconds != null ? [{ id: "duration", fact: <RunTime strings={strings} run={run} /> }] : []),
          ]}
        />
      </ItemHead>
      {state === "stopped" && <NotTheCommit strings={strings} errors={run.errors} stoppedBy={run.stoppedBy} />}
      <RunReport
        key={run.run}
        capabilities={capabilities}
        strings={strings}
        run={run}
        commit={commit}
        errors={errors}
        warnings={warnings}
      />
    </Shell>
  );
}

/** The page of a listed project for a person with no sign-in: its name, its counts, and its playlists. */
function ListedProject({
  capabilities,
  bar,
  head,
  project,
}: ListedProjectProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  const { org, address, name, playlists } = project;
  const counts = {
    playlists: playlists.length,
    videos: playlists.flatMap((one) => one.videos).length,
  };
  return (
    <Shell capabilities={capabilities} bar={bar} head={head}>
      <PageHeader
        title={name}
        below={
          <ProjectCountsLine
            capabilities={capabilities}
            strings={strings}
            codeMode={false}
            org={org}
            address={address}
            counts={counts}
          />
        }
      />
      {playlists.length === 0 ? (
        <Empty title={strings.projectTabs.noVideo} />
      ) : (
        <LayerCard>
          <ListedRows capabilities={capabilities} strings={strings} project={project} headingLevel={2} />
        </LayerCard>
      )}
    </Shell>
  );
}

/** The next video of the playlist, for the top bar. */
const nextOf = (playlist: VideoProps["playlist"]) => (playlist?.after.type === "video" ? playlist.after.next : null);

/** The page of a player: the top bar and the frame, which fill the window less 4 rem, so the start of `below` is in view.
 * The Article and the Markdown are longer than the window. There, the frame goes to the end of the window and `below` does
 * not show, so only the text scrolls.
 *
 * After a click on another video in the player, the player shows that video in the same document, so its sound can play. The
 * page then visits that video and keeps its frame. Each other visit gives a new frame, paused. */
function PlayerPage({
  capabilities,
  strings,
  video,
  bar,
  frame,
  onVideo,
  below,
  children,
}: {
  readonly strings: CloudStrings;
  readonly capabilities: Capabilities<AppearanceCapability | CloudInertiaCapability | TimerCapability>;
  /** What names the video: all around the frame starts again for another one. */
  readonly video: string;
  readonly bar: ReactNode;
  readonly frame: Omit<Parameters<typeof VideoFrame>[0], "capabilities" | "strings" | "video" | "onView" | "onVideo">;
  /** A person opened another video in the player. */
  readonly onVideo?: (() => void) | null | undefined;
  readonly below: ReactNode;
  /** The dialogs. */
  readonly children?: ReactNode | null | undefined;
}) {
  /** The URL that the frame loaded, and the videos that its player showed since then, the one of now last: each by the URL of
   * its own frame. */
  const [loaded, setLoaded] = useState({ src: frame.src, videos: [frame.src] });
  // A URL that is not of these videos is a new load: for example, that of a new version of the video.
  const { src, videos } = loaded.videos.includes(frame.src) ? loaded : { src: frame.src, videos: [frame.src] };
  /** The player shows the video of this page. After a click on another video, it does not until the page of that one comes. */
  const same = videos.at(-1) === frame.src;
  /** The view of the last message, and the frame that sent it: a new frame starts at the picture. */
  const [shown, setShown] = useState<{ src: string; view: ShownView }>({ src, view: "video" });
  const reads = shown.src === src && (shown.view === "article" || shown.view === "markdown");
  const { playlist } = frame;
  const open = (localId: string): void => {
    const after = playlist?.after;
    const next = after == null || after.type === "end" ? [] : [after.next];
    // The message can be false: only a video that the server gave opens.
    const opened = [...(playlist?.videos ?? []), ...next].find((one) => one.localId === localId);
    if (opened == null) return;
    setLoaded({ src, videos: [...videos, opened.frame] });
    onVideo?.();
    // The link that the person clicked is in the player.
    capabilities.inertia.visit(opened.link, { preserveState: true });
  };
  return (
    <div className={`min-h-dvh bg-page-canvas ${PAGE}`}>
      <div className={`flex flex-col ${reads ? "h-dvh" : "h-[calc(100dvh-4rem)]"}`}>
        <Fragment key={video}>{bar}</Fragment>
        <main className="grid min-h-0 flex-1">
          <VideoFrame
            key={src}
            capabilities={capabilities}
            strings={strings}
            {...frame}
            src={src}
            video={same ? frame.src : null}
            onView={(view) => setShown({ src, view })}
            onVideo={open}
          />
        </main>
      </div>
      {/* It keeps what a person wrote in it. */}
      <div key={video} hidden={reads}>
        {below}
      </div>
      <Fragment key={`dialogs/${video}`}>{children}</Fragment>
    </div>
  );
}

/** The line below the bar of a video of a draft: the revision that shows. On a phone, it starts with the name of the draft,
 * which has no space in the bar. */
function DraftLine({
  capabilities,
  strings,
  bar: { up },
  draft,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly strings: CloudStrings;
  readonly bar: TopBarData;
  readonly draft: TopBarDraft;
}) {
  return (
    <div
      className={`px-4 py-2 medium:px-aula-6 wide:px-aula-3 upto640:flex upto640:flex-wrap upto640:items-center upto640:gap-x-3 upto640:gap-y-1 ${FOCUS}`}
    >
      {up?.level != null && <DraftName capabilities={capabilities} strings={strings} level={up.level} />}
      <ShownRevisionLine
        capabilities={capabilities}
        strings={strings}
        revision={draft.revision}
        ended={draft.state !== "open"}
      />
    </div>
  );
}

/** The page of a video link: the app's top bar with the next video of the playlist, then the player of the one
 * video in a frame, then its issues or, on a draft, the comments on it and the issues that the draft closes. The address bar
 * keeps the app's URL. */
function Video({
  capabilities,
  bar,
  head,
  frame,
  playlist,
  issues,
  draftIssues,
  closed,
  comments,
  otherOpenComments,
  takes,
  share,
  ...video
}: VideoProps & {
  readonly capabilities: Capabilities<
    CloudShellCapability | AppearanceCapability | CalendarCapability | TimerCapability
  >;
}) {
  const strings = cloudStrings(bar.language);
  const { org, address, draft, title, paragraphs } = video;
  const [writing, setWriting] = useState(false);
  /** The index of the paragraph of the last press, or the one that the person selected in the dialog. */
  const [at, setAt] = useState(0);
  /** The text box of a new issue or of a new comment. */
  const field = useField();
  const way = useWayBack(strings);
  /** The voice that the player has now. Null: the page does not know its times, or the player did not start. */
  const [narrator, setNarrator] = useState<string | null | undefined>(null);
  const above = { paragraphs, narrator, way };
  // The link to share is that of the published video. A video of a draft or of a version is at a commit.
  const names = {
    project: promptProject(strings, bar.up?.project ?? address, bar.codeMode ? `${org}/${address}` : null),
    it: promptVideo(strings, title, share == null ? { commit: video.commit } : null),
  };
  return (
    <PlayerPage
      capabilities={capabilities}
      strings={strings}
      video={video.linkId}
      onVideo={() => {
        setAt(0);
        setWriting(false);
        way.forget();
      }}
      bar={
        <>
          <DocumentHead head={head} />
          <TopBar
            capabilities={capabilities}
            full
            data={bar}
            next={nextOf(playlist)}
            onSignOut={signOut(capabilities, bar)}
            onCopy={(text) => capabilities.clipboard.writeText(text)}
          >
            {bar.rights.includes("export") && (
              <DownloadButton capabilities={capabilities} strings={strings} names={names} />
            )}
            {share != null && (
              <>
                <span className="flex-none upto640:hidden">
                  <VisibilityBadge strings={strings} visibility={share.visibility} />
                </span>
                <ShareButton strings={strings} title={title} share={share} />
              </>
            )}
          </TopBar>
          {share != null && (
            // The top bar of a phone has no space for it.
            <div className="hidden px-4 py-2 upto640:block">
              <VisibilityBadge strings={strings} visibility={share.visibility} />
            </div>
          )}
          {bar.draft != null && <DraftLine capabilities={capabilities} strings={strings} bar={bar} draft={bar.draft} />}
        </>
      }
      frame={{
        title,
        src: frame,
        takes,
        playlist,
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
              strings={strings}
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
                strings={strings}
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
                strings={strings}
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
          strings={strings}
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
          strings={strings}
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
function History({
  capabilities,
  bar,
  head,
  project,
  versions,
}: HistoryProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  const { org, address } = project;
  const { search } = usePageList(capabilities, { name: strings.versions.search, views: ONE_VIEW });
  const { words } = search;
  const nameOf = ({ number }: VersionRow) => fill(strings.versions.version, { number });
  const changesOf = ({ changes }: VersionRow) =>
    changes == null ? strings.versions.first : versionLine(strings, changes);
  const shown = versions.filter((version) =>
    matches(words, [nameOf(version), version.publishedBy, version.draftName, changesOf(version)]),
  );
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="history">
      <ListHead strings={strings} search={search} />
      {shown.length === 0 ? (
        <EmptyList
          strings={strings}
          search={search}
          title={strings.versions.none}
          description={strings.versions.publishFirst}
        />
      ) : (
        <LayerCard render={<ol aria-label={strings.versions.versions} />}>
          {shown.map((version) => (
            <LinkRow key={version.commit} as="li" className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                <RowLink
                  capabilities={capabilities}
                  to="/{org}/projects/{address}/history/{version}"
                  params={{ org, address, version: version.number }}
                >
                  <Marked text={nameOf(version)} words={words} />
                </RowLink>
                <span className="text-kumo-subtle">
                  <Filled
                    text={strings.versions.row}
                    parts={{
                      person: <Marked text={version.publishedBy} words={words} />,
                      time: <LocalTime capabilities={capabilities} strings={strings} time={version.date} />,
                      draft: (
                        <span className="text-kumo-default">
                          <Marked text={version.draftName} words={words} />
                        </span>
                      ),
                    }}
                  />
                </span>
                <span>
                  <Marked text={changesOf(version)} words={words} />
                </span>
              </span>
              {bar.codeMode && (
                <RowPart>
                  <CommitRef
                    capabilities={capabilities}
                    org={org}
                    address={address}
                    branch="main"
                    commit={version.commit}
                  />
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
function Downloads({
  capabilities,
  bar,
  head,
  project,
  downloads,
}: DownloadsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  const { org, address } = project;
  const list = useServerList(capabilities, { name: strings.downloads.search, views: ONE_VIEW, only: ["downloads"] });
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="downloads">
      <ListHead strings={strings} search={list.search} />
      <DownloadsList
        capabilities={capabilities}
        strings={strings}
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
function ProjectSettings({
  capabilities,
  bar,
  head,
  project,
  app,
  copies,
}: ProjectSettingsProps & { readonly capabilities: Capabilities<CloudShellCapability | CalendarCapability> }) {
  const strings = cloudStrings(bar.language);
  return (
    <ProjectShell capabilities={capabilities} bar={bar} head={head} project={project} tab="settings">
      <SettingsSections
        capabilities={capabilities}
        strings={strings}
        app={app}
        rights={bar.rights}
        project={project}
        copies={copies}
      />
    </ProjectShell>
  );
}

/** The page of one version: who published it, when, and from which draft, then the same tabs as
 * the page of a draft (Changes from the version before it, the default, and its Videos). A version
 * is read-only: it has no Publish and no Close. Code mode adds the ids, the commits that it
 * squashed, and the code diff against the version before it. */
function Version({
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
  const strings = cloudStrings(bar.language);
  const { url } = usePage();
  const tabs = viewTabs(strings, url, bar.codeMode, commitCount, []);
  const view = shownTab(url, tabs);
  const build = buildState(check, false);
  return (
    <Shell
      capabilities={capabilities}
      bar={bar}
      head={head}
      title={fill(strings.versions.version, { number: version.number })}
    >
      {(isActive({ state: build }) || runs.some(isActive)) && <ReloadPage every="building" />}
      <PageHeader
        title={fill(strings.versions.version, { number: version.number })}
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
                          strings={strings}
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
              { id: "author", fact: fill(strings.versions.publishedBy, { person: version.publishedBy }) },
              {
                id: "time",
                fact: <LocalTime capabilities={capabilities} strings={strings} time={version.date} />,
              },
              {
                id: "draft",
                fact: (
                  <Filled
                    text={strings.versions.fromDraft}
                    parts={{
                      draft: (
                        <DraftLink
                          capabilities={capabilities}
                          org={org}
                          address={address}
                          branch={version.draft}
                          name={draftName}
                        />
                      ),
                    }}
                  />
                ),
              },
            ]}
          />
        }
      >
        {info != null && (
          <InfoMenu strings={strings} name={fill(strings.draft.version, { number: version.number })} info={info} />
        )}
      </PageHeader>
      <div className={REVIEW}>
        <div className="flex flex-col gap-4">
          <PageTabs
            capabilities={capabilities}
            strings={strings}
            label={strings.versions.views}
            inPage
            current={view}
            tabs={tabs}
          />
          <NotReadyBanner
            capabilities={capabilities}
            strings={strings}
            org={org}
            address={address}
            of={{ kind: "version", number: version.number }}
            needsPerson={false}
            state={build}
            rights={bar.rights}
            retry={retry}
            ended={false}
          />
          <GitView
            capabilities={capabilities}
            strings={strings}
            view={view}
            page={{ bar, org, address, current, commits, runs, changes, base, codeChanges }}
            branch={version.draft}
            build={false}
          />
        </div>
        {bar.codeMode && (
          <dl className={FACTS}>
            <dt className="text-kumo-subtle">{strings.versions.reviewedCommit}</dt>
            <dd>
              <CommitRef
                capabilities={capabilities}
                org={org}
                address={address}
                branch={version.draft}
                commit={version.source}
              />
            </dd>
          </dl>
        )}
      </div>
    </Shell>
  );
}

/** The page of a published video of a public project, for anyone with its link: the top bar with Sign in, the player,
 * then the title and the description. Only for a listed project, the bar has the way up to the project and the next video. */
function Watch({
  capabilities,
  bar,
  head,
  frame,
  playlist,
}: WatchProps & {
  readonly capabilities: Capabilities<
    CloudInertiaCapability | ClipboardCapability | AppearanceCapability | TimerCapability
  >;
}) {
  const strings = cloudStrings(bar.language);
  const { title, description } = head;
  const { url } = usePage();
  return (
    <PlayerPage
      capabilities={capabilities}
      strings={strings}
      video={url}
      bar={
        <>
          <DocumentHead head={head} />
          <TopBar
            capabilities={capabilities}
            full
            data={bar}
            next={nextOf(playlist)}
            onCopy={(text) => capabilities.clipboard.writeText(text)}
          />
        </>
      }
      frame={{ title, src: frame, playlist }}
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
function VideoDiff({
  capabilities,
  bar,
  head,
  video,
  from,
  base,
}: VideoDiffProps & { readonly capabilities: Capabilities<CloudShellCapability> }) {
  const strings = cloudStrings(bar.language);
  const { link } = video;
  const linkTo = (name: string) => (
    <PageLink capabilities={capabilities} href={from.href}>
      {name}
    </PageLink>
  );
  return (
    <Shell
      capabilities={capabilities}
      bar={bar}
      head={head}
      title={fill(strings.titles.changesOf, { video: video.title })}
    >
      <PageHeader
        type={strings.versions.changesOfVideo}
        title={video.title}
        tag={<ChangeBadge strings={strings} state={video.state} />}
        stacked
        below={
          <p className="m-0 text-kumo-subtle">
            {from.of.kind === "version" ? (
              <Filled
                text={strings.versions.inVersion}
                parts={{ version: linkTo(fill(strings.draft.version, { number: from.of.number })) }}
              />
            ) : (
              <Filled text={strings.versions.fromDraft} parts={{ draft: linkTo(levelName(strings, from)) }} />
            )}
          </p>
        }
      >
        {link != null && (
          <PageButton capabilities={capabilities} variant="secondary" size="lg" href={link}>
            {strings.changes.watch}
          </PageButton>
        )}
      </PageHeader>
      <section aria-label={strings.changes.changes} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Text variant="heading" as="h2">
            {changesHeading(strings, base)}
          </Text>
          <p>{videoRowLine(strings, video)}</p>
        </div>
        <LayerCard className="p-4">
          <VideoBody capabilities={capabilities} strings={strings} video={video} codeMode={bar.codeMode} />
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
  PersonSettings,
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
  Error: ErrorPage,
};
