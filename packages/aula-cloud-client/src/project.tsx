// The parts of a project that its panel on the home page and its own page share: the line with its
// counts, and its playlists (`Playlists` of aula-ui).
import type { Capabilities } from "@beff/diy";
import { LayerCard, Link } from "@cloudflare/kumo";
import { InertiaLink, navigate } from "aula-inertia/react";
import { Playlists, type PlaylistStrings } from "aula-ui/playlist";
import type { PlaylistPageVideo } from "aula-ui/playlist-page";
import type { ReactNode } from "react";

import type { ProjectCounts, ProjectRow, Video } from "./generated/contract.ts";
import { ArchivedBadge } from "./archived-badge.tsx";
import { clockOf } from "./clock.ts";
import { DoneByLine } from "./done-by.tsx";
import { countLine, plural } from "./page-texts.ts";
import type { ClipboardCapability, CloudInertiaCapability } from "./capabilities.ts";
import { LostIssues } from "./issues.tsx";
import { PromptMenu } from "./prompt-menu.tsx";
import { PLAYLIST_PROMPTS, quoted, VIDEO_PROMPTS } from "./prompts.ts";
import { CodeId } from "./videos.tsx";

/** The strings of the lists of playlists and of the page of a playlist. */
export const PLAYLIST_STRINGS: PlaylistStrings = {
  previousVideos: (playlist) => `Previous videos of ${playlist}`,
  moreVideos: (playlist) => `Next videos of ${playlist}`,
  videosCount: (count) => plural(count, "video", "videos"),
  chaptersCount: (count) => plural(count, "chapter", "chapters"),
};

/** A video, for the lists of aula-ui. Only a page for a person with no sign-in shows its length. */
export const videoOfList = (
  { video, title, description, chapters, seconds, link, still }: Video,
  showLength: boolean,
): PlaylistPageVideo => ({
  id: video,
  title,
  description,
  chapters,
  length: showLength ? clockOf(seconds) : null,
  href: link,
  still,
});

/** What the page says under the name of a project: its counts, or that nothing is published, and who
 * archived it. Code mode adds the address. */
export function ProjectCountsLine({
  codeMode,
  org,
  address,
  counts,
  archived,
}: {
  readonly codeMode: boolean;
  readonly org: string;
  readonly address: string;
  readonly counts: ProjectCounts;
  readonly archived?: ProjectRow["archived"] | null | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 text-kumo-subtle">
      <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span>{counts.videos === 0 ? "Nothing is published yet." : countLine(counts.playlists, counts.videos)}</span>
        {codeMode && <CodeId>{`${org}/${address}`}</CodeId>}
      </p>
      {archived != null && <DoneByLine what="Archived" by={archived} />}
    </div>
  );
}

/** The link of the drafts of a project: how many are open. */
function DraftsLink({
  capabilities,
  org,
  address,
  openDrafts,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly org: string;
  readonly address: string;
  readonly openDrafts: number;
}) {
  return (
    <Link
      variant="plain"
      className="h-9 flex-none items-center px-2"
      render={
        <InertiaLink capabilities={capabilities} to="/{org}/projects/{address}/drafts" params={{ org, address }} />
      }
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
  org,
  address,
  name,
  kind,
  playlists,
  archived,
  headingLevel,
}: Omit<ProjectRow, "openDrafts"> & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
  /** The heading of the name of a playlist: one level below the name of the project. */
  readonly headingLevel: 2 | 3;
}) {
  const lost = new Map(playlists.flatMap((one) => one.videos).map((video) => [video.video, video.lostIssues]));
  const project = codeMode ? `${quoted(name)} (address: ${org}/${address})` : quoted(name);
  return (
    <Playlists
      playlists={playlists.map((one, at) => ({
        id: `${address}-${String(at)}`,
        title: kind === "video" ? name : one.title,
        href: one.link,
        videos: one.videos.map((video) => videoOfList(video, false)),
      }))}
      strings={PLAYLIST_STRINGS}
      showPlaylistTitles={kind !== "video"}
      headingLevel={headingLevel}
      onPlay={(video) => navigate(capabilities, { href: video.href })}
      onPlaylist={({ href }) => {
        if (href != null) navigate(capabilities, { href });
      }}
      renderNote={(video) => <LostIssues count={lost.get(video.id) ?? 0} />}
      renderMenu={(one, video) => {
        if (archived != null) return null;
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
  project: { org, address, name, kind, playlists, archived },
  actions,
  children,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
  readonly project: Pick<ProjectRow, "org" | "address" | "name" | "kind"> & {
    readonly archived?: ProjectRow["archived"] | null | undefined;
    readonly playlists: readonly { readonly videos: readonly unknown[] }[];
  };
  readonly actions?: ReactNode | null | undefined;
  /** The rows of the playlists. */
  readonly children: ReactNode;
}) {
  const counts = {
    playlists: kind === "video" ? null : playlists.length,
    videos: playlists.flatMap((one) => one.videos).length,
  };
  return (
    <LayerCard>
      <div className="flex items-start gap-2 p-6 pr-4 upto640:p-4 upto640:pr-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="m-0 flex flex-wrap items-center gap-x-3 text-[24px] leading-8 font-bold tracking-tight wrap-anywhere upto640:text-[22px]">
            <InertiaLink
              capabilities={capabilities}
              to="/{org}/projects/{address}"
              params={{ org, address }}
              className="min-w-0 text-kumo-default no-underline hover:underline"
            >
              {name}
            </InertiaLink>
            {archived != null && (
              <span className="inline-flex tracking-normal">
                <ArchivedBadge />
              </span>
            )}
          </h2>
          <ProjectCountsLine codeMode={codeMode} org={org} address={address} counts={counts} archived={archived} />
        </div>
        {actions}
      </div>
      {playlists.length > 0 && <div className="border-t border-kumo-interact">{children}</div>}
    </LayerCard>
  );
}

/** The panel of a project on the home page of a signed-in person: the link of its drafts and its playlists. */
export function ProjectPanel({
  capabilities,
  codeMode,
  openDrafts,
  ...project
}: ProjectRow & {
  readonly capabilities: Capabilities<CloudInertiaCapability | ClipboardCapability>;
  readonly codeMode: boolean;
}) {
  return (
    <ProjectBox
      capabilities={capabilities}
      codeMode={codeMode}
      project={project}
      actions={
        <DraftsLink
          capabilities={capabilities}
          org={project.org}
          address={project.address}
          openDrafts={openDrafts}
        />
      }
    >
      <PlaylistRows capabilities={capabilities} codeMode={codeMode} {...project} headingLevel={3} />
    </ProjectBox>
  );
}
