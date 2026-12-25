// The parts of a project that its panel on the home page and its own page share: the ⋯ menu, the
// line with its counts, and its playlists (`Playlist` of aula-ui).
import type { Capabilities } from "@beff/diy";
import { DropdownMenu } from "@cloudflare/kumo";
import { Link } from "aula-inertia/react";
import { Playlist, type PlaylistStrings } from "aula-ui/playlist";
import { type ReactNode, useState } from "react";

import type { ProjectCounts as Counts, ProjectRow, TopBarData, Visibility } from "./generated/contract.ts";
import { ArchivedBadge } from "./archived-badge.tsx";
import { countLine, plural } from "./page-texts.ts";
import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { LostComments } from "./comments.tsx";
import { DeleteDialog } from "./kumo/artifacts/artifacts-actions.tsx";
import { visitHref } from "./links.ts";
import { MoreMenu } from "./more-menu.tsx";
import { PromptMenu } from "./prompt-menu.tsx";
import { PLAYLIST_PROMPTS, quoted, VIDEO_PROMPTS } from "./prompts.ts";
import { ProjectSettingsDialog } from "./project-settings-dialog.tsx";
import { RenameProjectDialog } from "./rename-project-dialog.tsx";
import { SURFACE } from "aula-ui/surface";
import { CodeId } from "./videos.tsx";

/** The strings of the lists of playlists and of the page of a playlist. */
export const PLAYLIST_STRINGS: PlaylistStrings = {
  previousVideos: (playlist) => `Previous videos of ${playlist}`,
  moreVideos: (playlist) => `Next videos of ${playlist}`,
  videosCount: (count) => plural(count, "video", "videos"),
  chaptersCount: (count) => plural(count, "chapter", "chapters"),
};

/** The menu of a project: Rename, Settings, then Archive, each with its dialog. Archive is only for an admin. */
export function ProjectMenu({
  capabilities,
  app,
  level,
  address,
  name,
  visibility,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  /** The origin of the app. */
  app: string;
  /** The level of the signed-in person. */
  level: TopBarData["level"];
  address: string;
  name: string;
  visibility: Visibility;
}) {
  const [dialog, setDialog] = useState<"rename" | "settings" | "archive" | null | undefined>(null);
  return (
    <>
      <MoreMenu name={name}>
        <DropdownMenu.Item onClick={() => setDialog("rename")}>Rename</DropdownMenu.Item>
        <DropdownMenu.Item onClick={() => setDialog("settings")}>Settings</DropdownMenu.Item>
        {level === "admin" ? (
          <DropdownMenu.Item variant="danger" onClick={() => setDialog("archive")}>
            Archive
          </DropdownMenu.Item>
        ) : (
          // The gray of the first line says that the item is disabled: the reason stays easy to read.
          <DropdownMenu.Item disabled className="data-disabled:opacity-100">
            <span className="flex flex-col">
              <span className="opacity-50">Archive</span>
              <span className="text-[12px] leading-4 text-kumo-subtle">Only an admin can archive a project.</span>
            </span>
          </DropdownMenu.Item>
        )}
      </MoreMenu>
      <RenameProjectDialog
        capabilities={capabilities}
        app={app}
        address={address}
        name={name}
        open={dialog === "rename"}
        onOpenChange={(open) => setDialog(open ? "rename" : null)}
      />
      <ProjectSettingsDialog
        capabilities={capabilities}
        level={level}
        address={address}
        name={name}
        visibility={visibility}
        open={dialog === "settings"}
        onOpenChange={(open) => setDialog(open ? "settings" : null)}
      />
      <DeleteDialog
        open={dialog === "archive"}
        onOpenChange={(open) => setDialog(open ? "archive" : null)}
        repo={name}
        onDelete={() => capabilities.inertia.post("/actions/project/archive", { address })}
      />
    </>
  );
}

/** What the page says under the name of a project: its counts, or that nothing is published. Code
 * mode adds the address. */
export function ProjectCounts({
  codeMode,
  address,
  counts,
}: {
  readonly codeMode: boolean;
  readonly address: string;
  readonly counts: Counts;
}) {
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-kumo-subtle">
      <span>{counts.videos === 0 ? "Nothing is published yet." : countLine(counts.playlists, counts.videos)}</span>
      {codeMode && <CodeId>{address}</CodeId>}
    </p>
  );
}

/** The link of the drafts of a project: how many are open. */
function DraftsLink({
  capabilities,
  address,
  openDrafts,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly address: string;
  readonly openDrafts: number;
}) {
  return (
    <Link
      capabilities={capabilities}
      to="/projects/{address}/drafts"
      params={{ address }}
      className="inline-flex h-9 flex-none items-center px-2 font-medium text-accent no-underline hover:underline"
    >
      {plural(openDrafts, "open draft", "open drafts")}
    </Link>
  );
}

/** The playlists of a project, one row for each, with a line between two rows. The title of a playlist is
 * the link of its page. Each playlist and each
 * video has the menu of its prompts: they ask an agent for work, so an archived project has none. A project of one video has no playlist: its row has only the
 * video. */
export function PlaylistRows({
  capabilities,
  codeMode,
  address,
  name,
  kind,
  series,
  archived,
  headingLevel,
}: Omit<ProjectRow, "openDrafts" | "visibility"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  /** The heading of the name of a playlist: one level below the name of the project. */
  readonly headingLevel: 2 | 3;
}) {
  const lost = new Map(series.flatMap((one) => one.videos).map((video) => [video.video, video.lostComments]));
  const project = codeMode ? `${quoted(name)} (address: ${address})` : quoted(name);
  return (
    <Playlist
      series={series.map((one, at) => ({
        id: `${address}-${String(at)}`,
        title: kind === "video" ? name : one.title,
        href: one.link,
        videos: one.videos.map((video) => ({
          id: video.video,
          title: video.title,
          chapters: video.chapters,
          href: video.link,
          still: video.still,
        })),
      }))}
      strings={PLAYLIST_STRINGS}
      showSeriesTitles={kind !== "video"}
      headingLevel={headingLevel}
      onPlay={(video) => visitHref(capabilities, video.href)}
      onSeries={({ href }) => {
        if (href != null) visitHref(capabilities, href);
      }}
      renderNote={(video) => <LostComments count={lost.get(video.id) ?? 0} />}
      renderMenu={(one, video) => {
        if (archived) return null;
        const playlist = `the playlist ${quoted(one.title)}`;
        const last = quoted(one.videos.at(-1)?.title ?? "");
        const ofPlaylist = kind === "video" ? "" : ` of ${playlist}`;
        return video == null ? (
          <PromptMenu
            capabilities={capabilities}
            name={`the playlist ${one.title}`}
            prompts={PLAYLIST_PROMPTS}
            names={{ project, it: playlist, last }}
          />
        ) : (
          <PromptMenu
            capabilities={capabilities}
            name={`the video ${video.title}`}
            prompts={VIDEO_PROMPTS}
            names={{ project, it: `the video ${quoted(video.title)}${ofPlaylist}`, last }}
          />
        );
      }}
    />
  );
}

/** A project on a home page: its name, which is the link of its page, and its counts. Then what a signed-in person has
 * at the right, and the playlists. */
export function ProjectBox({
  capabilities,
  codeMode,
  project: { address, name, kind, series, archived },
  actions,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly project: Pick<ProjectRow, "address" | "name" | "kind"> & {
    readonly archived?: boolean | null | undefined;
    readonly series: readonly { readonly videos: readonly unknown[] }[];
  };
  readonly actions?: ReactNode | null | undefined;
  /** The rows of the playlists. */
  readonly children: ReactNode;
}) {
  const counts = {
    playlists: kind === "video" ? null : series.length,
    videos: series.flatMap((one) => one.videos).length,
  };
  return (
    <div className={`overflow-hidden rounded-xl ${SURFACE}`}>
      <div className="flex items-start gap-2 p-6 pr-4 upto640:p-4 upto640:pr-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="m-0 text-[24px] leading-8 font-bold tracking-tight wrap-anywhere upto640:text-[22px]">
            <Link
              capabilities={capabilities}
              to="/projects/{address}"
              params={{ address }}
              className="text-kumo-default no-underline hover:underline"
            >
              {name}
            </Link>
            {archived === true && (
              <span className="ml-3 inline-flex align-middle tracking-normal">
                <ArchivedBadge />
              </span>
            )}
          </h2>
          <ProjectCounts codeMode={codeMode} address={address} counts={counts} />
        </div>
        {actions}
      </div>
      {series.length > 0 && <div className="border-t border-kumo-interact">{children}</div>}
    </div>
  );
}

/** The panel of a project on the home page of a signed-in person: the link of its drafts, its menu and its playlists.
 * An archived project has no menu. */
export function ProjectPanel({
  capabilities,
  app,
  level,
  codeMode,
  openDrafts,
  visibility,
  ...project
}: ProjectRow & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  /** The origin of the app. */
  readonly app: string;
  /** The level of the signed-in person. */
  readonly level: TopBarData["level"];
  readonly codeMode: boolean;
}) {
  const { address, name, archived } = project;
  return (
    <ProjectBox
      capabilities={capabilities}
      codeMode={codeMode}
      project={project}
      actions={
        <>
          <DraftsLink capabilities={capabilities} address={address} openDrafts={openDrafts} />
          {!archived && (
            <ProjectMenu
              capabilities={capabilities}
              app={app}
              level={level}
              address={address}
              name={name}
              visibility={visibility}
            />
          )}
        </>
      }
    >
      <PlaylistRows capabilities={capabilities} codeMode={codeMode} {...project} headingLevel={3} />
    </ProjectBox>
  );
}
