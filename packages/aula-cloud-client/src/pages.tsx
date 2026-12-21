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
  Input,
  LayerCard,
  LayerDialog,
  LinkButton,
  Loader,
  Table,
  Tabs as KumoTabs,
  Text,
  Tooltip,
  TooltipProvider,
} from "@cloudflare/kumo";
import { ArtifactsProvider, useArtifactsLoaders, useCommitDiff, useCompareCommits } from "@cloudflare/artifacts/react";
import { usePage, usePoll } from "@inertiajs/react";
import {
  type AuthorizeProps,
  cloudApp,
  type CloudDecl,
  codeUrl,
  COMMITS_PER_PAGE,
  countLine,
  dayTime,
  plural,
  shortTime,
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
  type TabVideos,
  type PageView,
  type PipelineProps,
  type PipelineRow,
  type PipelineState,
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
import type { Link as LinkOf } from "aula-inertia";
import { Link, navigate, useAction } from "aula-inertia/react";
import { useId, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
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
import type { CloudInertiaCapability } from "./capabilities.ts";
import { VideoChapterChanges, VideoChanges, VideoDiffHead } from "./changes.tsx";
import { pageLink, visitHref } from "./links.ts";
import { Chevron, CodeId, VideoList } from "./videos.tsx";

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
function follow(
  capabilities: Capabilities<CloudInertiaCapability>,
  event: MouseEvent<HTMLAnchorElement>,
  href: string,
): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  visitHref(capabilities, href);
}

/** The state of the open button of a build: the build runs, it failed (with the link of the page
 * of its newest pipeline, when there is one), the commit has no build, or the build is ready. */
export type OpenVideoProps =
  | { readonly state: "loading" }
  | { readonly state: "error"; readonly href?: string | null | undefined }
  | { readonly state: "none" }
  | { readonly state: "ready"; readonly href: string };

/** The one open button of a build, with its label when the build passed: greyed Loading… while its
 * build runs, greyed Not built when the commit has no build, Error when the build failed or stopped
 * (a link to the page of the failed pipeline, when the caller gives one), and the label when it
 * passed. Nothing else. */
function OpenBuild(
  props: OpenVideoProps & { readonly capabilities: Capabilities<CloudInertiaCapability>; readonly label: string },
) {
  const { capabilities } = props;
  const href = props.state === "ready" || props.state === "error" ? props.href : null;
  if (href != null && href !== "") {
    return (
      <LinkButton
        variant={props.state === "ready" ? "primary" : "secondary"}
        size="sm"
        href={href}
        onClick={(event) => follow(capabilities, event, href)}
      >
        {props.state === "ready" ? props.label : "Error"}
      </LinkButton>
    );
  }
  return (
    <Button variant="secondary" size="sm" disabled>
      {props.state === "loading" ? "Loading…" : props.state === "none" ? "Not built" : "Error"}
    </Button>
  );
}

/** The one Open video button of a commit. */
export function OpenVideo(props: OpenVideoProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  return <OpenBuild {...props} label="Open video" />;
}

/** The Error state of an open button: a link to the page of the newest of the pipelines of the
 * commit, with its failed step and its errors. */
function errorOf(pipelines: readonly PipelineRow[]): OpenVideoProps {
  const newest = newestPipeline(pipelines);
  return {
    state: "error",
    href:
      newest == null
        ? null
        : cloudApp.href({
            to: "/repositories/{project}/pipelines/{commit}/{kind}/{n}",
            params: { project: newest.project, commit: newest.commit, kind: newest.kind, n: newest.n },
          }),
  };
}

/** The state of the Open video button of a commit, from its check, the link of its first video and
 * its pipelines. */
export function openVideoOf(
  check: Check,
  link: string | null | undefined,
  pipelines: readonly PipelineRow[],
): OpenVideoProps {
  if (check.state === "building") return { state: "loading" };
  if (check.state === "none") return { state: "none" };
  if (check.state === "passed" && link != null && link !== "") return { state: "ready", href: link };
  return errorOf(pipelines);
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
const signOut = (capabilities: Capabilities<CloudInertiaCapability>): void => {
  void capabilities.inertia.post("/actions/sign-out", {});
};

/** Turns code mode on or off for the signed-in person. The Worker saves it and sends the
 * browser back to the page `back` (303): Inertia loads its new props and keeps the open menu. */
const changeCodeMode = (capabilities: Capabilities<CloudInertiaCapability>, codeMode: boolean, back: string): void => {
  void capabilities.inertia.post(
    "/actions/code-mode",
    { codeMode, back },
    { preserveState: true, preserveScroll: true },
  );
};

/** The look of a tab of the page: the selected tab has the line of the accent. */
const TAB =
  "-mb-px inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 pt-2 pb-2.5 text-[14px] leading-5 font-medium";

/** One tab of a page: its id, its link, its name and its icon. A tab cannot leave out its icon. */
type TabItem = {
  readonly id: string;
  readonly link: LinkOf<CloudDecl>;
  readonly label: string;
  readonly icon: IconName;
};

/** The tabs of a page: each is a link of the app (Inertia), the current one marked. Each tab
 * draws its icon before its name. The icon of the selected tab has the colour of its name. */
function Tabs({
  capabilities,
  label,
  current,
  tabs,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  label: string;
  current: string;
  tabs: readonly TabItem[];
}) {
  return (
    <nav aria-label={label} className="-mx-3 flex items-center gap-1 overflow-x-auto">
      {tabs.map(({ id, link, label: text, icon }) => (
        <Link
          key={id}
          capabilities={capabilities}
          {...link}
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
function HomeTabs({
  capabilities,
  current,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  current: "repositories" | "builds" | "deployments";
}) {
  const { bar } = usePage<{ bar: TopBarData }>().props;
  const tabs: TabItem[] = [{ id: "repositories", link: { to: "/" }, label: "Projects", icon: "projects" }];
  if (bar.codeMode) {
    tabs.push(
      { id: "builds", link: { to: "/builds" }, label: "Builds", icon: "build" },
      { id: "deployments", link: { to: "/deployments" }, label: "Deployments", icon: "deploy" },
    );
  }
  return <Tabs capabilities={capabilities} label="Home tabs" current={current} tabs={tabs} />;
}

type RepositoryTab = "videos" | "code" | "branches" | "builds" | "deployments" | "history";

/** The tabs of a project: Videos, Drafts, Code, Builds and Deployments with code mode on, and
 * History (the versions of main). */
function RepositoryTabs({
  capabilities,
  repository,
  current,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  repository: string;
  current: RepositoryTab;
}) {
  const { bar } = usePage<{ bar: TopBarData }>().props;
  const params = { repository };
  const tabs: TabItem[] = [
    { id: "videos", link: { to: "/projects/{repository}", params }, label: "Videos", icon: "video" },
    { id: "branches", link: { to: "/projects/{repository}/drafts", params }, label: "Drafts", icon: "draft" },
  ];
  if (bar.codeMode) {
    tabs.push(
      { id: "code", link: { to: "/projects/{repository}/tree", params }, label: "Code", icon: "code" },
      { id: "builds", link: { to: "/projects/{repository}/builds", params }, label: "Builds", icon: "build" },
      {
        id: "deployments",
        link: { to: "/projects/{repository}/deployments", params },
        label: "Deployments",
        icon: "deploy",
      },
    );
  }
  tabs.push({
    id: "history",
    link: { to: "/projects/{repository}/history", params },
    label: "History",
    icon: "version",
  });
  return <Tabs capabilities={capabilities} label="Project tabs" current={current} tabs={tabs} />;
}

/** A page of the app: the top bar with the actions of the page, the row of tabs of a home or
 * project page under it, then the page. */
function Shell({
  capabilities,
  bar,
  actions,
  tabs,
  children,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  bar: TopBarData;
  actions?: readonly TopBarAction[] | null | undefined;
  tabs?: ReactNode | null | undefined;
  children: ReactNode;
}) {
  const { url } = usePage();
  return (
    <>
      <TopBar
        data={bar}
        actions={actions}
        onNavigate={(href) => visitHref(capabilities, href)}
        onSignOut={() => signOut(capabilities)}
        onCodeModeChange={(on) => changeCodeMode(capabilities, on, url)}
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
 * Rename project and Archive project in the menu of the top bar. */
function ProjectShell({
  capabilities,
  bar,
  repository,
  repositoryName,
  tab,
  children,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  bar: TopBarData;
  repository: string;
  repositoryName: string;
  tab: RepositoryTab;
  children: ReactNode;
}) {
  const [dialog, setDialog] = useState<ProjectDialog | null | undefined>(null);
  return (
    <Shell
      capabilities={capabilities}
      bar={bar}
      actions={[
        { label: "Rename project", onSelect: () => setDialog("rename") },
        { label: "Archive project", danger: true, onSelect: () => setDialog("archive") },
      ]}
      tabs={<RepositoryTabs capabilities={capabilities} repository={repository} current={tab} />}
    >
      {children}
      <ProjectDialogs
        capabilities={capabilities}
        repository={repository}
        name={repositoryName}
        dialog={dialog}
        onDialogChange={setDialog}
      />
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

/** The state of a pipeline as a badge: its own word, as the pipeline page and its list show it. */
function PipelineStateBadge({ state }: { state: PipelineState }) {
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

/** An open dialog of a project. */
type ProjectDialog = "rename" | "archive";

/** The dialogs of a project, for each menu that has Rename and Archive. */
function ProjectDialogs({
  capabilities,
  repository,
  name,
  dialog,
  onDialogChange,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  repository: string;
  name: string;
  dialog: ProjectDialog | null | undefined;
  onDialogChange: (dialog: ProjectDialog | null | undefined) => void;
}) {
  const { url } = usePage();
  const rename = useAction(capabilities, "/actions/project/rename");
  return (
    <>
      <RenameDialog
        name={name}
        pending={rename.pending}
        open={dialog === "rename"}
        onOpenChange={(open) => onDialogChange(open ? "rename" : null)}
        onRename={(next) => rename.submit({ repository, name: next, back: url }, { preserveScroll: true })}
      />
      <DeleteDialog
        open={dialog === "archive"}
        onOpenChange={(open) => onDialogChange(open ? "archive" : null)}
        repo={name}
        onDelete={() => capabilities.inertia.post("/actions/project/archive", { repository })}
      />
    </>
  );
}

/** The dialog that renames a project or a draft. Only the name changes: the id and the links stay. */
function RenameDialog({
  name,
  pending,
  open,
  onOpenChange,
  onRename,
}: {
  name: string;
  /** True while the rename runs. */
  pending: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: (name: string) => Promise<void>;
}) {
  const form = useId();
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    const next = nameOf(event);
    if (next !== "" && next !== name) await onRename(next);
    onOpenChange(false);
  };
  return (
    <LayerDialog open={open} onOpenChange={onOpenChange} dismissDisabled={pending}>
      <LayerDialog.Content size="sm">
        <LayerDialog.Title>Rename {name}</LayerDialog.Title>
        <LayerDialog.Description>The links do not change.</LayerDialog.Description>
        <LayerDialog.Body>
          <form id={form} onSubmit={(event) => void submit(event)}>
            <Input name="name" label="Name" defaultValue={name} required autoComplete="off" className="w-full" />
          </form>
        </LayerDialog.Body>
        <LayerDialog.Actions dismissLabel="Cancel">
          <LayerDialog.Action type="submit" form={form} variant="primary" loading={pending}>
            Rename
          </LayerDialog.Action>
        </LayerDialog.Actions>
      </LayerDialog.Content>
    </LayerDialog>
  );
}

/** The menu of a project: Rename, then Archive. */
function RepositoryMenu({
  capabilities,
  repository,
  name,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  repository: string;
  name: string;
}) {
  const [dialog, setDialog] = useState<ProjectDialog | null | undefined>(null);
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
              aria-label={`More about ${name}`}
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
          <DropdownMenu.Item className="min-h-0 leading-5" onClick={() => setDialog("rename")}>
            Rename
          </DropdownMenu.Item>
          <DropdownMenu.Item variant="danger" className="min-h-0 leading-5" onClick={() => setDialog("archive")}>
            Archive
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
      <ProjectDialogs
        capabilities={capabilities}
        repository={repository}
        name={name}
        dialog={dialog}
        onDialogChange={setDialog}
      />
    </div>
  );
}

/** The name in a form, with no space at its ends. */
function nameOf(event: FormEvent<HTMLFormElement>): string {
  event.preventDefault();
  const name = new FormData(event.currentTarget).get("name");
  return typeof name === "string" ? name.trim() : "";
}

/** The id that a name gives: lowercase letters and digits with no accent, joined by `-`, at most
 * 63 characters. */
const idOf = (name: string): string =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 63)
    .replace(/^-|-$/g, "");

/** The form that creates a project: its name, its id, Create project, and Cancel when the host
 * gives it. The id follows the name until the person edits it. */
function CreateProject({
  capabilities,
  errors,
  onCancel,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly errors: VideosProps["errors"];
  readonly onCancel?: (() => void) | null | undefined;
}) {
  const create = useAction(capabilities, "/actions/project/create");
  const [name, setName] = useState("");
  /** The id that the person typed, or null while it follows the name. */
  const [typedId, setTypedId] = useState<string | null | undefined>(null);
  const id = typedId ?? idOf(name);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void create.submit({ repository: id, name });
      }}
      className="flex flex-col gap-3"
    >
      <Input
        label="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoComplete="off"
        {...(errors.name == null ? {} : { error: errors.name })}
      />
      <Input
        label="ID"
        value={id}
        onChange={(event) => setTypedId(event.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        description="The links and the git URL have the ID. It never changes."
        {...(errors.id == null ? {} : { error: errors.id })}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" loading={create.pending}>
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
function projectPlaylist(
  capabilities: Capabilities<CloudInertiaCapability>,
  { repository, name, kind, series }: RepositoryRow,
) {
  return (
    <Playlist
      series={series.map((one, at): PlaylistSeries => ({
        id: `${repository}-${String(at)}`,
        title: kind === "video" ? name : one.title,
        videos: one.videos.map(playlistVideo),
      }))}
      strings={PLAYLIST_STRINGS}
      showSeriesTitles={kind === "library"}
      headingLevel={3}
      onPlay={(video) => visitHref(capabilities, video.href)}
    />
  );
}

export function Videos(props: VideosProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, repositories, errors } = props;
  const [creating, setCreating] = useState(errors.name != null || errors.id != null);
  return (
    <Shell capabilities={capabilities} bar={bar} tabs={<HomeTabs capabilities={capabilities} current="repositories" />}>
      {repositories.length === 0 ? (
        <Empty
          title="No project yet"
          description="An agent makes one with the MCP tool remote, or create one here."
          contents={<CreateProject capabilities={capabilities} errors={errors} />}
        />
      ) : (
        <ul className="flex flex-col gap-8 pb-12 upto640:gap-6">
          {repositories.map((row) => {
            const { repository, name, kind, series } = row;
            const videos = series.flatMap((one) => one.videos);
            return (
              <li key={repository} aria-label={`Project ${name}`}>
                <LayerCard>
                  <LayerCard.Secondary className="flex flex-wrap items-center gap-3">
                    <Icon name="project" className="size-5 text-kumo-default" />
                    <Text
                      variant="heading"
                      size="lg"
                      as="h2"
                      DANGEROUS_className="text-[18px] leading-6 font-semibold text-kumo-strong"
                    >
                      <Link
                        capabilities={capabilities}
                        to="/projects/{repository}"
                        params={{ repository }}
                        className="hover:underline"
                      >
                        {name}
                      </Link>
                    </Text>
                    {bar.codeMode && <CodeId>{repository}</CodeId>}
                    <span className={SMALL}>{countLine(kind === "library" ? series.length : null, videos.length)}</span>
                    <span className="ml-auto">
                      <RepositoryMenu capabilities={capabilities} repository={repository} name={name} />
                    </span>
                  </LayerCard.Secondary>
                  <LayerCard.Primary>
                    {videos.length === 0 ? (
                      <p className="text-lg leading-6 text-kumo-subtle">
                        Nothing is published yet. A draft becomes the published version when you publish it.{" "}
                        <Link
                          capabilities={capabilities}
                          to="/projects/{repository}/drafts"
                          params={{ repository }}
                          className="underline"
                        >
                          Drafts
                        </Link>
                      </p>
                    ) : (
                      projectPlaylist(capabilities, row)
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
                  <CreateProject capabilities={capabilities} errors={errors} onCancel={() => setCreating(false)} />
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
export function Repository(props: RepositoryProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, repository, repositoryName, kind, series } = props;
  const videos = series.flatMap((one) => one.videos);
  return (
    <ProjectShell
      capabilities={capabilities}
      bar={bar}
      repository={repository}
      repositoryName={repositoryName}
      tab="videos"
    >
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg" as="h1">
          {repositoryName}
        </Text>
        {bar.codeMode && <CodeId>{repository}</CodeId>}
        <span className={SMALL}>{countLine(kind === "library" ? series.length : null, videos.length)}</span>
        <div className="ml-auto flex items-center gap-2">
          <RepositoryMenu capabilities={capabilities} repository={repository} name={repositoryName} />
        </div>
      </div>
      {videos.length === 0 && (
        <p className="text-lg leading-6 text-kumo-subtle">
          Nothing is published yet. A draft becomes the published version when you publish it.{" "}
          <Link
            capabilities={capabilities}
            to="/projects/{repository}/drafts"
            params={{ repository }}
            className="underline"
          >
            Drafts
          </Link>
        </p>
      )}
      <Playlist
        series={series.map((one, at): PlaylistSeries => ({
          id: String(at),
          title: kind === "video" ? repositoryName : one.title,
          videos: one.videos.map(playlistVideo),
        }))}
        strings={PLAYLIST_STRINGS}
        showSeriesTitles={kind !== "video"}
        onPlay={(video) => visitHref(capabilities, video.href)}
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
const closeDraft = (
  capabilities: Capabilities<CloudInertiaCapability>,
  repository: string,
  branch: string,
  commit: string,
): void => {
  void capabilities.inertia.post("/actions/draft/close", { repository, branch, commit });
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
export function Branches(props: BranchesProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, repository, repositoryName, branches } = props;
  return (
    <ProjectShell
      capabilities={capabilities}
      bar={bar}
      repository={repository}
      repositoryName={repositoryName}
      tab="branches"
    >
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
                const link = {
                  to: "/projects/{repository}/drafts/{...branch}",
                  params: { repository, branch: draft.branch },
                } as const;
                return (
                  <Table.Row
                    key={draft.branch}
                    className="cursor-pointer hover:bg-kumo-tint"
                    onClick={() => navigate(capabilities, link)}
                  >
                    <Table.Cell>
                      <span className="flex min-w-0 items-center gap-2 upto640:items-start">
                        <StateDot state={draft.state} check={draft.check} />
                        <span className="flex min-w-0 flex-col">
                          <Link
                            capabilities={capabilities}
                            {...link}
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

/** Compare the exact trees of the reviewed pair. */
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

/** The actions of a draft in the menu of the top bar: Rename draft, Publish when it is not published,
 * and Close draft when it is open. The page keeps its own Publish button and its Close button. Publish gives
 * the new version of main the name of the draft as its title. */
function draftActions(
  capabilities: Capabilities<CloudInertiaCapability>,
  repository: string,
  branch: string,
  commit: string,
  state: DraftState,
  check: Check,
  changes: BranchProps["changes"],
  onRename: () => void,
): TopBarAction[] {
  const actions: TopBarAction[] = [{ label: "Rename draft", onSelect: onRename }];
  if (state !== "published") {
    actions.push({
      label: "Publish",
      disabled: check.state !== "passed" || changes == null,
      onSelect: () =>
        void capabilities.inertia.post("/actions/draft/publish", {
          repository,
          branch,
          commit,
          base: changes?.base ?? "none",
        }),
    });
  }
  if (state === "open") {
    actions.push({
      label: "Close draft",
      danger: true,
      onSelect: () => closeDraft(capabilities, repository, branch, commit),
    });
  }
  return actions;
}

/** The body of a Retry of a pipeline by hand: a new pipeline of the same kind and input, then the page of the
 * new pipeline or of the commit. */
const retryOf = (
  { project, commit, kind, n }: Pick<PipelineRow, "project" | "commit" | "kind" | "n">,
  redirect: "pipeline" | "commit",
) => ({ project, commit, kind, n, redirect });

/** The newest pipeline of a list: the one with the greatest number. */
const newestPipeline = (pipelines: readonly PipelineRow[]): PipelineRow | null | undefined =>
  pipelines.reduce<PipelineRow | null | undefined>(
    (newest, pipeline) => (newest == null || pipeline.n > newest.n ? pipeline : newest),
    null,
  );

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

/** The commits of a draft or of a version in code mode: one disclosure row with the number of
 * commits and All commits, and under it each commit hash and subject. A subject links to its commit
 * page. */
function CommitsRow({
  capabilities,
  repository,
  branch,
  title,
  commits,
  startOpen,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  repository: string;
  branch: string;
  title: string;
  commits: readonly Squashed[];
  startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <section aria-label="Commits" className="rounded-lg border border-kumo-hairline">
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        <div className="flex min-h-11 items-center gap-2 px-4">
          <Collapsible.Trigger className="-ml-1 inline-flex cursor-pointer items-center gap-1.5 p-1 font-medium text-kumo-strong">
            <Chevron open={open} />
            <span>{title}</span>
          </Collapsible.Trigger>
          <Link
            capabilities={capabilities}
            to="/projects/{repository}/commits/{...branch}"
            params={{ repository, branch }}
            className="ml-auto text-kumo-link hover:underline"
          >
            All commits
          </Link>
        </div>
        <Collapsible.Panel>
          {commits.length === 0 ? (
            <p className="border-t border-kumo-hairline py-3 pr-4 pl-[38px] text-kumo-subtle">
              Nothing new to publish.
            </p>
          ) : (
            <ul className="flex flex-col gap-1 border-t border-kumo-hairline pt-2 pr-4 pb-3 pl-[38px]">
              {commits.map((one) => (
                <li key={one.commit} className="flex min-w-0 gap-2">
                  <span className="font-mono text-[13px] text-kumo-subtle" title={one.commit}>
                    {one.commit.slice(0, 7)}
                  </span>
                  <Link
                    capabilities={capabilities}
                    to="/projects/{repository}/commit/{commit}"
                    params={{ repository, commit: one.commit }}
                    className="min-w-0 text-kumo-link hover:underline"
                  >
                    {one.subject || "(no message)"}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Collapsible.Panel>
      </Collapsible.Root>
    </section>
  );
}

/** The column of a draft page and of a version page: 24 px between its parts. */
const REVIEW = "flex flex-col gap-6 upto640:gap-5";

/** The look of a tab of a draft page and of a version page: 40 px high, the name in grey, and in
 * the strong colour when it is selected. */
const VIEW_TAB = "px-3 py-0 text-[14px] leading-5 font-medium text-kumo-subtle aria-selected:text-kumo-strong";

/** The tabs of a draft page and of a version page: Changes (the default), then Videos. Each tab has
 * its own URL (`?view=videos`): a click shows the tab at once and visits that URL. */
function ViewTabs({ label, view, onView }: { label: string; view: PageView; onView: (view: PageView) => void }) {
  return (
    <KumoTabs
      variant="underline"
      aria-label={label}
      value={view}
      onValueChange={(value) => onView(value === "videos" ? "videos" : "changes")}
      listClassName="h-10 gap-1 border-kumo-line pb-0"
      tabs={[
        { value: "changes", label: "Changes", className: VIEW_TAB },
        { value: "videos", label: "Videos", className: VIEW_TAB },
      ]}
    />
  );
}

/** The search of the URL of a tab: none for Changes, the default. */
const viewSearch = (view: PageView): { readonly view?: "videos" | null | undefined } =>
  view === "videos" ? { view } : {};

/** The banner of a draft whose head build did not pass: what the head build does, as a link to its
 * page, and, on the Videos tab, the build whose videos the list shows. */
function HeadBanner({
  capabilities,
  check,
  builds,
  current,
  videos,
  codeMode,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  check: Check;
  builds: readonly PipelineRow[];
  current: TabVideos | null | undefined;
  videos: boolean;
  codeMode: boolean;
}) {
  if (check.state === "passed") return null;
  const failed = check.state === "failed" || check.state === "refused" || check.state === "stopped";
  const title =
    check.state === "none"
      ? "The newest push has no build"
      : check.state === "building"
        ? "Building the newest push"
        : `The newest build ${check.state === "failed" ? "failed" : check.state === "refused" ? "was refused" : "stopped"}`;
  const newest = newestPipeline(builds);
  const color = failed ? "text-kumo-danger" : "text-kumo-info";
  const below =
    videos && current != null ? (
      <>
        {" Below: the videos of the build of "}
        {dayTime(current.time)}
        {codeMode && (
          <>
            {" ("}
            <CodeId>{current.commit.slice(0, 7)}</CodeId>)
          </>
        )}
        .
      </>
    ) : null;
  return (
    <Banner
      role="status"
      variant={failed ? "error" : "default"}
      className="text-[14px] leading-5 text-kumo-default"
      icon={
        <svg viewBox="0 0 16 16" aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${color}`}>
          {failed ? (
            <>
              <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M8 4.5v4M8 11v.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </>
          ) : (
            <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="30 12" />
          )}
        </svg>
      }
      description={
        <span>
          {newest == null ? (
            <span className={`font-medium ${color}`}>{title}</span>
          ) : (
            <Link
              capabilities={capabilities}
              to="/repositories/{project}/pipelines/{commit}/{kind}/{n}"
              params={{ project: newest.project, commit: newest.commit, kind: newest.kind, n: newest.n }}
              className={`font-medium underline underline-offset-2 ${color}`}
            >
              {title}
            </Link>
          )}
          .{failed && " Publish is possible when a build passes."}
          {below}
        </span>
      }
    />
  );
}

/** The page of a draft, in the order of a review: its name and branch with Close and Publish, why
 * Publish refused, its errors in code mode, its two tabs (Changes from its base, the default, and
 * the Videos of its newest passed build), and in code mode the commits that Publish squashes.
 * Rename draft is in the menu of the top bar. Code mode adds the ids, the commit hash and the code
 * diff against its reviewed base. */
export function Branch(
  props: BranchProps & StoryArtifacts & { readonly capabilities: Capabilities<CloudInertiaCapability> },
) {
  const {
    capabilities,
    bar,
    repository,
    name,
    branch,
    commit,
    author,
    time,
    state,
    version,
    check,
    builds,
    commits,
    current,
    changes,
    changesFrom,
    refused,
    behind,
    artifacts,
  } = props;
  const [view, setView] = useState(props.view);
  const publish = useAction(capabilities, "/actions/draft/publish");
  const close = useAction(capabilities, "/actions/draft/close");
  const rename = useAction(capabilities, "/actions/draft/rename");
  const [renaming, setRenaming] = useState(false);
  const showView = (next: PageView): void => {
    setView(next);
    navigate(
      capabilities,
      { to: "/projects/{repository}/drafts/{...branch}", params: { repository, branch }, search: viewSearch(next) },
      { preserveState: true, preserveScroll: true, replace: true },
    );
  };
  return (
    <Shell
      capabilities={capabilities}
      bar={bar}
      actions={draftActions(capabilities, repository, branch, commit, state, check, changes, () => setRenaming(true))}
    >
      <RenameDialog
        name={name}
        pending={rename.pending}
        open={renaming}
        onOpenChange={setRenaming}
        onRename={(next) => rename.submit({ repository, branch, name: next }, { preserveScroll: true })}
      />
      <div className={REVIEW}>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Text variant="heading" size="lg" as="h1">
              {name}
            </Text>
            <StateBadge state={state} />
            <span className="ml-auto flex items-center gap-2">
              {state === "open" && (
                <Button
                  variant="secondary"
                  loading={close.pending}
                  onClick={() => void close.submit({ repository, branch, commit })}
                >
                  Close
                </Button>
              )}
              {state !== "published" && (
                <Button
                  variant="primary"
                  disabled={check.state !== "passed" || changes == null}
                  loading={publish.pending}
                  onClick={() =>
                    void publish.submit(
                      { repository, branch, commit, base: changes?.base ?? "none" },
                      { preserveScroll: true },
                    )
                  }
                >
                  Publish
                </Button>
              )}
            </span>
          </div>
          <p className={`flex flex-wrap items-center gap-2 ${SMALL}`}>
            <span className="font-mono text-[13px]">{branch}</span>
            <span aria-hidden="true">·</span>
            <span>{author}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={time} title={shortTime(time)}>
              {dayTime(time)}
            </time>
            {bar.codeMode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[13px]" title={commit}>
                  {commit.slice(0, 7)}
                </span>
              </>
            )}
            {state === "published" && version != null && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  published as{" "}
                  <Link
                    capabilities={capabilities}
                    to="/projects/{repository}/history/{version}"
                    params={{ repository, version }}
                    className="text-kumo-link hover:underline"
                  >
                    version {String(version)}
                  </Link>
                </span>
              </>
            )}
          </p>
        </div>
        {refused != null && <Banner variant="error" title="Publish refused" description={refused} />}
        {behind != null && behind !== "" && <Banner variant="alert" title="Older aula" description={behind} />}
        {check.state === "building" && (
          <ReloadWhileBuilding only={["check", "videos", "builds", "retryable", "behind", "current", "changes"]} />
        )}
        {bar.codeMode && (check.state === "failed" || check.state === "refused" || check.state === "stopped") && (
          <Part label="Errors" title="Errors">
            <pre className="m-0 overflow-x-auto text-xs whitespace-pre-wrap">{check.errors}</pre>
          </Part>
        )}
        <div className="flex flex-col gap-4">
          <ViewTabs label="Draft views" view={view} onView={showView} />
          <HeadBanner
            capabilities={capabilities}
            check={check}
            builds={builds}
            current={current}
            videos={view === "videos"}
            codeMode={bar.codeMode}
          />
          {view === "videos" ? (
            <VideoList
              capabilities={capabilities}
              current={current}
              codeMode={bar.codeMode}
              build={check.state === "passed"}
            />
          ) : (
            <>
              <VideoChanges
                capabilities={capabilities}
                changes={changes}
                check={check}
                codeMode={bar.codeMode}
                base={changesFrom}
              />
              {bar.codeMode && (
                <section aria-label="Code diff" className="flex flex-col gap-2">
                  <Text variant="heading">Code diff against {changesFrom}</Text>
                  {changes?.base == null ? (
                    <Empty title="No base commit" description="The draft has no earlier version." />
                  ) : (
                    <ArtifactsScope artifacts={artifacts}>
                      <BranchDiff repository={repository} base={changes.base} head={commit} />
                    </ArtifactsScope>
                  )}
                </section>
              )}
            </>
          )}
        </div>
        {bar.codeMode && (
          <CommitsRow
            capabilities={capabilities}
            repository={repository}
            branch={branch}
            title={commits.length === 0 ? "Commits" : `${plural(commits.length, "commit", "commits")} to publish`}
            commits={commits}
            startOpen={check.state === "passed"}
          />
        )}
      </div>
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
  capabilities,
  repository,
  location,
  artifacts,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  repository: string;
  location: ArtifactsRepoLocation;
  artifacts?: StoryArtifacts["artifacts"] | null | undefined;
}) {
  return (
    <ArtifactsScope artifacts={artifacts}>
      <CodeBlock capabilities={capabilities} repository={repository} location={location} />
    </ArtifactsScope>
  );
}

function CodeBlock({
  capabilities,
  repository,
  location,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  repository: string;
  location: ArtifactsRepoLocation;
}) {
  const loaders = useArtifactsLoaders();
  // Compare stays out of this page: a branch page shows the diff of a branch against main. Without
  // the loader the block hides its Compare tab.
  const { compare: _compare, ...read } = loaders;
  const props: ArtifactsProps = {
    ...read,
    location,
    onLocationChange: (next, details) => {
      if (next == null || next.view === "create") return;
      navigate(capabilities, pageLink(codeUrl(repository, next)), { preserveState: true, replace: details.replace });
    },
    getHref: (next) =>
      next == null
        ? cloudApp.href({ to: "/projects/{repository}", params: { repository } })
        : codeUrl(repository, next),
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
export function Code(
  props: CodeProps & StoryArtifacts & { readonly capabilities: Capabilities<CloudInertiaCapability> },
) {
  const { capabilities, bar, repository, repositoryName, location, artifacts } = props;
  return (
    <ProjectShell
      capabilities={capabilities}
      bar={bar}
      repository={repository}
      repositoryName={repositoryName}
      tab="code"
    >
      <CodeBrowser
        capabilities={capabilities}
        repository={repository}
        location={artifactsLocation(location)}
        artifacts={artifacts}
      />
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
export function Commits(props: CommitsProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, repository, repositoryName, name, branch, commits, offset, hasMore } = props;
  const newer = offset > 0 ? Math.max(0, offset - COMMITS_PER_PAGE) : null;
  const older = hasMore ? offset + COMMITS_PER_PAGE : null;
  const published = branch === "main";
  const page = { to: "/projects/{repository}/commits/{...branch}", params: { repository, branch } } as const;
  return (
    <Shell capabilities={capabilities} bar={bar}>
      <div className="flex flex-col gap-1">
        <Text variant="heading" size="lg" as="h1">
          {published ? (
            `Published versions of ${repositoryName}`
          ) : (
            <>
              History of{" "}
              <Link
                capabilities={capabilities}
                to="/projects/{repository}/drafts/{...branch}"
                params={{ repository, branch }}
                className="text-kumo-link hover:underline"
              >
                {name}
              </Link>
            </>
          )}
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
                capabilities={capabilities}
                to="/projects/{repository}/commit/{commit}"
                params={{ repository, commit: commit.hash }}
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
              capabilities={capabilities}
              {...page}
              search={newer > 0 ? { offset: newer } : null}
              className="inline-flex min-h-8 items-center rounded-md border border-kumo-line px-3 text-sm font-medium text-kumo-strong hover:underline"
            >
              Newer
            </Link>
          )}
          {older != null && (
            <Link
              capabilities={capabilities}
              {...page}
              search={{ offset: older }}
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
export function Commit(
  props: CommitProps & StoryArtifacts & { readonly capabilities: Capabilities<CloudInertiaCapability> },
) {
  const { capabilities, bar, repository, name, branch, commit, changes, behind, retryable, artifacts } = props;
  const body = commitBody(commit.message);
  const latest = newestPipeline(commit.pipelines);
  const retry = useAction(capabilities, "/actions/pipeline/retry");
  return (
    <Shell capabilities={capabilities} bar={bar}>
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg" as="h1">
          {commitSubject(commit.message)}
        </Text>
        {bar.codeMode && <CheckBadge check={commit.check} />}
        <span className="ml-auto">
          <OpenVideo
            capabilities={capabilities}
            {...openVideoOf(commit.check, commit.videos[0]?.link, commit.pipelines)}
          />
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
            <Link
              capabilities={capabilities}
              to="/projects/{repository}/drafts/{...branch}"
              params={{ repository, branch }}
              className="text-kumo-link hover:underline"
            >
              {name ?? branch}
            </Link>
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
      <VideoChanges capabilities={capabilities} changes={changes} check={commit.check} codeMode={bar.codeMode} />
      {bar.codeMode && commit.pipelines.length > 0 && (
        <section aria-label="Pipelines" className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Text variant="heading">Pipelines</Text>
            {latest != null && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void retry.submit(retryOf(latest, "commit"))}
                loading={retry.pending}
                disabled={!retryable}
                title={retryable ? undefined : "A pipeline of this commit is not ended."}
              >
                Retry
              </Button>
            )}
          </div>
          <ul className="flex flex-col gap-1">
            {commit.pipelines.map((pipeline) => (
              <li key={pipeline.id} className="flex flex-wrap items-center gap-2">
                <Link
                  capabilities={capabilities}
                  to="/repositories/{project}/pipelines/{commit}/{kind}/{n}"
                  params={{ project: pipeline.project, commit: pipeline.commit, kind: pipeline.kind, n: pipeline.n }}
                  className="underline"
                >
                  {pipeline.kind} {String(pipeline.n)}
                </Link>
                <PipelineStateBadge state={pipeline.state} />
                <Text variant="mono-secondary">{pipeline.id}</Text>
                {pipeline.error != null && pipeline.error !== "" && (
                  <span className="text-kumo-subtle">{pipeline.error}</span>
                )}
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

/** A pipeline row of a plain list: a deployment row also names its draft from the version of main. */
type ListedPipeline = PipelineRow & { readonly draft?: string | null | undefined };

/** The plain table of pipelines, newest first: state, project, draft, commit and time. A row opens the
 * page of its pipeline. */
function PipelinesTable({
  capabilities,
  pipelines,
  empty,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly pipelines: readonly ListedPipeline[];
  readonly empty: { readonly title: string; readonly description: string };
}) {
  if (pipelines.length === 0) return <Empty title={empty.title} description={empty.description} />;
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
        {pipelines.map((pipeline) => {
          const link = {
            to: "/repositories/{project}/pipelines/{commit}/{kind}/{n}",
            params: { project: pipeline.project, commit: pipeline.commit, kind: pipeline.kind, n: pipeline.n },
          } as const;
          return (
            <Table.Row
              key={pipeline.id}
              className="cursor-pointer hover:bg-kumo-tint"
              onClick={() => navigate(capabilities, link)}
            >
              <Table.Cell>
                <PipelineStateBadge state={pipeline.state} />
              </Table.Cell>
              <Table.Cell>{pipeline.projectName}</Table.Cell>
              <Table.Cell>{pipeline.draft ?? pipeline.branch}</Table.Cell>
              <Table.Cell>
                <Link capabilities={capabilities} {...link} onClick={(event) => event.stopPropagation()}>
                  <Text variant="mono-secondary">{pipeline.commit.slice(0, 7)}</Text>
                </Link>
              </Table.Cell>
              <Table.Cell>{pipeline.time}</Table.Cell>
            </Table.Row>
          );
        })}
      </Table.Body>
    </Table>
  );
}

/** The global page of the builds: every build pipeline, newest first. */
export function Builds(props: BuildsProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, builds } = props;
  return (
    <Shell capabilities={capabilities} bar={bar} tabs={<HomeTabs capabilities={capabilities} current="builds" />}>
      <Text variant="heading" size="lg">
        Builds
      </Text>
      <PipelinesTable
        capabilities={capabilities}
        pipelines={builds}
        empty={{ title: "No build yet", description: "A push to a draft starts a build." }}
      />
    </Shell>
  );
}

/** The page of the builds of one repository. */
export function RepositoryBuilds(
  props: RepositoryBuildsProps & { readonly capabilities: Capabilities<CloudInertiaCapability> },
) {
  const { capabilities, bar, repository, repositoryName, builds } = props;
  return (
    <ProjectShell
      capabilities={capabilities}
      bar={bar}
      repository={repository}
      repositoryName={repositoryName}
      tab="builds"
    >
      <Text variant="heading" size="lg">
        Builds of {repositoryName}
      </Text>
      <PipelinesTable
        capabilities={capabilities}
        pipelines={builds}
        empty={{ title: "No build yet", description: "A push to a draft starts a build." }}
      />
    </ProjectShell>
  );
}

/** The global page of the deployments: the build pipelines of main (one for each publish), newest
 * first. */
export function Deployments(
  props: DeploymentsProps & { readonly capabilities: Capabilities<CloudInertiaCapability> },
): ReactNode {
  const { capabilities, bar, deployments } = props;
  return (
    <Shell capabilities={capabilities} bar={bar} tabs={<HomeTabs capabilities={capabilities} current="deployments" />}>
      <Text variant="heading" size="lg">
        Deployments
      </Text>
      <PipelinesTable
        capabilities={capabilities}
        pipelines={deployments}
        empty={{ title: "No deployment yet", description: "Publish a draft to make a deployment." }}
      />
    </Shell>
  );
}

/** The page of the deployments of one repository. */
export function RepositoryDeployments(
  props: RepositoryDeploymentsProps & { readonly capabilities: Capabilities<CloudInertiaCapability> },
) {
  const { capabilities, bar, repository, repositoryName, deployments } = props;
  return (
    <ProjectShell
      capabilities={capabilities}
      bar={bar}
      repository={repository}
      repositoryName={repositoryName}
      tab="deployments"
    >
      <Text variant="heading" size="lg">
        Deployments of {repositoryName}
      </Text>
      <PipelinesTable
        capabilities={capabilities}
        pipelines={deployments}
        empty={{ title: "No deployment yet", description: "Publish a draft to make a deployment." }}
      />
    </ProjectShell>
  );
}

/** The page of one pipeline. For the person, the build is one item: its state, its errors, its video
 * links and its version, and one Retry that runs again from the first step that did not pass. Code
 * mode also shows the steps: each with its state, its time and its error, and "Run from <step>". */
export function Pipeline(props: PipelineProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, pipeline, retryable } = props;
  const retry = useAction(capabilities, "/actions/pipeline/retry");
  return (
    <Shell
      capabilities={capabilities}
      bar={bar}
      actions={
        retryable ? [{ label: "Retry build", onSelect: () => void retry.submit(retryOf(pipeline, "pipeline")) }] : []
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <Text variant="heading" size="lg">
          {pipeline.kind} <span className="font-mono text-[16px]">{pipeline.commit.slice(0, 7)}</span>{" "}
          <span className="font-mono text-[16px]">#{String(pipeline.n)}</span>
        </Text>
        <PipelineStateBadge state={pipeline.state} />
        <Button
          variant="secondary"
          className="ml-auto"
          onClick={() => void retry.submit(retryOf(pipeline, "pipeline"))}
          loading={retry.pending}
          disabled={!retryable}
          title={retryable ? undefined : "A pipeline of this commit is not ended."}
        >
          Retry
        </Button>
      </div>
      <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5">
        <dt className="text-kumo-subtle">Project</dt>
        <dd>
          <Link capabilities={capabilities} to="/projects/{repository}" params={{ repository: pipeline.project }}>
            {pipeline.projectName}
          </Link>
        </dd>
        <dt className="text-kumo-subtle">Draft</dt>
        <dd>
          <Link
            capabilities={capabilities}
            to="/projects/{repository}/drafts/{...branch}"
            params={{ repository: pipeline.project, branch: pipeline.branch }}
          >
            {pipeline.branch}
          </Link>
        </dd>
        <dt className="text-kumo-subtle">Commit</dt>
        <dd>
          <Text variant="mono-secondary">{pipeline.commit}</Text>
        </dd>
        <dt className="text-kumo-subtle">Pipeline</dt>
        <dd>
          <Text variant="mono-secondary">{pipeline.id}</Text>
        </dd>
        <dt className="text-kumo-subtle">Started</dt>
        <dd>{pipeline.time}</dd>
        {pipeline.endedTime != null && (
          <>
            <dt className="text-kumo-subtle">Ended</dt>
            <dd>{pipeline.endedTime}</dd>
          </>
        )}
        {bar.codeMode && pipeline.step != null && (
          <>
            <dt className="text-kumo-subtle">
              {pipeline.state === "accepted" || pipeline.state === "queued" || pipeline.state === "running"
                ? "Step"
                : "Failed step"}
            </dt>
            <dd>{pipeline.step}</dd>
          </>
        )}
        {pipeline.version != null && (
          <>
            <dt className="text-kumo-subtle">Version</dt>
            <dd>
              <Link
                capabilities={capabilities}
                to="/projects/{repository}/history/{version}"
                params={{ repository: pipeline.project, version: pipeline.version }}
              >
                Version {String(pipeline.version)}
              </Link>
            </dd>
          </>
        )}
      </dl>
      {bar.codeMode && (
        <section aria-label="Pipeline steps" className="flex flex-col gap-2">
          <Text variant="heading">Pipeline steps</Text>
          {pipeline.stages.map((stage, index) => (
            <div key={stage.name} className="flex flex-wrap items-center gap-3">
              <strong>{stage.name}</strong>
              <span>{stage.state}</span>
              {stage.seconds != null && <span className="text-kumo-subtle">{String(stage.seconds)} s</span>}
              {stage.copied_from != null && <span>Copied from {stage.copied_from}</span>}
              {stage.error != null && <span>{stage.error}</span>}
              <Button
                variant="secondary"
                className="ml-auto"
                disabled={!retryable || pipeline.stages.slice(0, index).some((before) => before.state !== "passed")}
                onClick={() => void retry.submit({ ...retryOf(pipeline, "pipeline"), from: stage.name })}
              >
                Run from {stage.name}
              </Button>
            </div>
          ))}
        </section>
      )}
      {bar.codeMode && pipeline.steps != null && pipeline.steps.length > 0 && (
        <section aria-label="Steps" className="flex flex-col gap-2">
          <Text variant="heading">Steps</Text>
          <ul className="flex flex-col gap-1">
            {pipeline.steps.map((step, at) => (
              <li key={`${step.step}-${String(at)}`} className="flex gap-2">
                <span>{step.step}</span>
                <span className="text-kumo-subtle">{String(Math.round(step.ms / 1000))} s</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {pipeline.errors != null && (
        <pre className="overflow-x-auto rounded-lg border border-kumo-hairline p-4 text-xs">{pipeline.errors}</pre>
      )}
      {pipeline.videos.length > 0 && (
        <section aria-label="Videos" className="flex flex-col gap-2">
          <Text variant="heading">Videos</Text>
          <ul className="flex flex-col gap-1">
            {pipeline.videos.map((video) => (
              <li key={video.video}>
                <Link capabilities={capabilities} {...pageLink(video.link)} className="underline">
                  {video.title}
                </Link>
                {pipeline.picks?.[video.video] != null && (
                  <span className="ml-3 text-kumo-subtle">
                    Initial narrator {pipeline.picks[video.video]?.narrator} · Pre-narrators{" "}
                    {pipeline.picks[video.video]?.preNarrators.join(", ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {(pipeline.state === "accepted" || pipeline.state === "queued" || pipeline.state === "running") && (
        <p className="text-kumo-subtle">The pipeline is not ended.</p>
      )}
    </Shell>
  );
}

/** The page of a video link: the app's top bar, then the video in a frame of the media origin.
 * The address bar keeps the app's URL. */
export function Video(props: VideoProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, title, frame } = props;
  const { url } = usePage();
  return (
    <div className={`flex h-dvh flex-col ${PAGE}`}>
      <TopBar
        full
        data={bar}
        onNavigate={(href) => visitHref(capabilities, href)}
        onSignOut={() => signOut(capabilities)}
        onCodeModeChange={(on) => changeCodeMode(capabilities, on, url)}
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
export function History(props: HistoryProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, repository, repositoryName, versions } = props;
  return (
    <ProjectShell
      capabilities={capabilities}
      bar={bar}
      repository={repository}
      repositoryName={repositoryName}
      tab="history"
    >
      <Text variant="heading" size="lg" as="h1">
        History of {repositoryName}
      </Text>
      {versions.length === 0 ? (
        <Empty title="No version yet" description="Publish a draft to make the first version." />
      ) : (
        <ol aria-label="Versions" className="flex flex-col overflow-hidden rounded-lg border border-kumo-hairline">
          {versions.map((version) => (
            <li key={version.commit} className="border-b border-kumo-hairline last:border-b-0">
              <Link
                capabilities={capabilities}
                to="/projects/{repository}/history/{version}"
                params={{ repository, version: version.number }}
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

/** The page of one version: who published it, when, and from which draft, then the same tabs as
 * the page of a draft (Changes from the version before it, the default, and its Videos). A version
 * is read-only: it has no Publish and no Close. Code mode adds the ids, the commits that it
 * squashed, its aula, its commits, and the code diff against the version before it. */
export function Version(
  props: VersionProps & StoryArtifacts & { readonly capabilities: Capabilities<CloudInertiaCapability> },
) {
  const { capabilities, bar, repository, version, draftName, check, current, changes, artifacts } = props;
  const [view, setView] = useState(props.view);
  const showView = (next: PageView): void => {
    setView(next);
    navigate(
      capabilities,
      {
        to: "/projects/{repository}/history/{version}",
        params: { repository, version: version.number },
        search: viewSearch(next),
      },
      { preserveState: true, preserveScroll: true, replace: true },
    );
  };
  return (
    <Shell capabilities={capabilities} bar={bar}>
      <div className={REVIEW}>
        <div className="flex flex-col gap-2">
          <Text variant="heading" size="lg" as="h1">
            Version {String(version.number)} · {version.title}
          </Text>
          <p className={`flex flex-wrap items-center gap-2 ${SMALL}`}>
            <span>{version.publishedBy} published it</span>
            <span aria-hidden="true">·</span>
            <time dateTime={version.date}>{versionDate(version.date)}</time>
            <span aria-hidden="true">·</span>
            <span>
              from the draft{" "}
              <Link
                capabilities={capabilities}
                to="/projects/{repository}/drafts/{...branch}"
                params={{ repository, branch: version.draft }}
                className="text-kumo-link hover:underline"
              >
                {draftName}
              </Link>
            </span>
            {bar.codeMode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[13px]" title={version.commit}>
                  {version.commit.slice(0, 7)}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-col gap-4">
          <ViewTabs label="Version views" view={view} onView={showView} />
          {view === "videos" ? (
            <VideoList capabilities={capabilities} current={current} codeMode={bar.codeMode} build={false} />
          ) : (
            <>
              <VideoChanges
                capabilities={capabilities}
                changes={changes}
                check={check}
                codeMode={bar.codeMode}
                base={version.number === 1 ? "nothing" : `version ${String(version.number - 1)}`}
              />
              {bar.codeMode && version.base != null && (
                <section aria-label="Code diff" className="flex flex-col gap-2">
                  <Text variant="heading">Code diff against version {String(version.number - 1)}</Text>
                  <ArtifactsScope artifacts={artifacts}>
                    <BranchDiff repository={repository} base={version.base} head={version.source} />
                  </ArtifactsScope>
                </section>
              )}
            </>
          )}
        </div>
        {bar.codeMode && (
          <CommitsRow
            capabilities={capabilities}
            repository={repository}
            branch={version.draft}
            title={plural(version.squashed.length, "commit", "commits")}
            commits={version.squashed}
            startOpen={false}
          />
        )}
        {bar.codeMode && (
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-[14px] leading-5">
            <dt className="text-kumo-subtle">aula</dt>
            <dd>{version.aula}</dd>
            <dt className="text-kumo-subtle">Commit</dt>
            <dd className="font-mono">{version.commit}</dd>
            <dt className="text-kumo-subtle">Source</dt>
            <dd className="font-mono">
              <Link
                capabilities={capabilities}
                to="/projects/{repository}/commit/{commit}"
                params={{ repository, commit: version.source }}
              >
                {version.source}
              </Link>
            </dd>
          </dl>
        )}
      </div>
    </Shell>
  );
}

/** An error answer of the web app: the shell, the top bar, the HTTP status and the message. */
export function Error(props: ErrorProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, status, message } = props;
  return (
    <Shell capabilities={capabilities} bar={bar}>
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
export function VideoDiff(props: VideoDiffProps & { readonly capabilities: Capabilities<CloudInertiaCapability> }) {
  const { capabilities, bar, video, changes, check, from, base } = props;
  return (
    <Shell capabilities={capabilities} bar={bar}>
      <div className="flex flex-col gap-2">
        <VideoDiffHead video={video} />
        <p className={SMALL}>
          {from.label}{" "}
          <Link
            capabilities={capabilities}
            {...pageLink(from.href)}
            className="font-medium text-kumo-link hover:underline"
          >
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
          <VideoChapterChanges capabilities={capabilities} video={video} codeMode={bar.codeMode} many={changes.many} />
        </section>
      )}
    </Shell>
  );
}

/** The component of each page, by the name that the Worker gives. */
export const pages = {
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
  Pipeline,
  History,
  Version,
  Video,
  VideoDiff,
  Error,
};
