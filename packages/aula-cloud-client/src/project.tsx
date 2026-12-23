// The parts of a project that its panel on the home page and its own page share: the ⋯ menu, the
// line with its counts, and its playlists (`Playlist` of aula-ui).
import type { Capabilities } from "@beff/diy";
import { DropdownMenu } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { countLine, plural, type ProjectCounts as Counts, type RepositoryRow } from "aula-cloud-core";
import { Link, useAction } from "aula-inertia/react";
import { Playlist, type PlaylistStrings } from "aula-ui/playlist";
import { useState } from "react";

import type { CloudInertiaCapability, CloudShellCapability } from "./capabilities.ts";
import { DeleteDialog } from "./kumo/artifacts/artifacts-actions.tsx";
import { visitHref } from "./links.ts";
import { MoreMenu } from "./more-menu.tsx";
import { PromptMenu } from "./prompt-menu.tsx";
import { PLAYLIST_PROMPTS, quoted, VIDEO_PROMPTS } from "./prompts.ts";
import { RenameDialog } from "./rename-dialog.tsx";
import { SURFACE } from "aula-ui/surface";
import { CodeId } from "./videos.tsx";

const STRINGS: PlaylistStrings = {
  previousVideos: (playlist) => `Previous videos of ${playlist}`,
  moreVideos: (playlist) => `Next videos of ${playlist}`,
  videosCount: (count) => plural(count, "video", "videos"),
  chaptersCount: (count) => plural(count, "chapter", "chapters"),
};

/** Whether the project has a published video. */
export const isPublished = (series: RepositoryRow["series"]): boolean => series.some((one) => one.videos.length > 0);

/** The menu of a project: Rename, then Archive, each with its dialog. */
export function ProjectMenu({
  capabilities,
  repository,
  name,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  repository: string;
  name: string;
}) {
  const { url } = usePage();
  const rename = useAction(capabilities, "/actions/project/rename");
  const [dialog, setDialog] = useState<"rename" | "archive" | null | undefined>(null);
  return (
    <>
      <MoreMenu name={name}>
        <DropdownMenu.Item onClick={() => setDialog("rename")}>Rename</DropdownMenu.Item>
        <DropdownMenu.Item variant="danger" onClick={() => setDialog("archive")}>
          Archive
        </DropdownMenu.Item>
      </MoreMenu>
      <RenameDialog
        name={name}
        pending={rename.pending}
        open={dialog === "rename"}
        onOpenChange={(open) => setDialog(open ? "rename" : null)}
        onRename={(next) => rename.submit({ repository, name: next, back: url }, { preserveScroll: true })}
      />
      <DeleteDialog
        open={dialog === "archive"}
        onOpenChange={(open) => setDialog(open ? "archive" : null)}
        repo={name}
        onDelete={() => capabilities.inertia.post("/actions/project/archive", { repository })}
      />
    </>
  );
}

/** What the page says under the name of a project: its counts, or that nothing is published. Code
 * mode adds the id. A new project has no counts. */
export function ProjectCounts({
  codeMode,
  repository,
  counts,
}: {
  readonly codeMode: boolean;
  readonly repository: string;
  readonly counts: Counts | null | undefined;
}) {
  if (counts == null && !codeMode) return null;
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-kumo-subtle">
      {counts != null && (
        <span>
          {counts.videos === 0
            ? "Nothing is published yet. Publish a draft to show its videos here."
            : countLine(counts.playlists, counts.videos)}
        </span>
      )}
      {codeMode && <CodeId>{repository}</CodeId>}
    </p>
  );
}

/** The link of the drafts of a project: how many are open. */
function DraftsLink({
  capabilities,
  repository,
  openDrafts,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly repository: string;
  readonly openDrafts: number;
}) {
  return (
    <Link
      capabilities={capabilities}
      to="/projects/{repository}/drafts"
      params={{ repository }}
      className="inline-flex h-9 flex-none items-center px-2 font-medium text-accent no-underline hover:underline"
    >
      {plural(openDrafts, "open draft", "open drafts")}
    </Link>
  );
}

/** The playlists of a project, one row for each, with a line between two rows. Each playlist and each
 * video has the menu of its prompts. A project of one video has no playlist: its row has only the
 * video. */
export function PlaylistRows({
  capabilities,
  codeMode,
  repository,
  name,
  kind,
  series,
  headingLevel,
}: Omit<RepositoryRow, "openDrafts"> & {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly codeMode: boolean;
  /** The heading of the name of a playlist: one level below the name of the project. */
  readonly headingLevel: 2 | 3;
}) {
  const project = codeMode ? `${quoted(name)} (id: ${repository})` : quoted(name);
  return (
    <Playlist
      series={series.map((one, at) => ({
        id: `${repository}-${String(at)}`,
        title: kind === "video" ? name : one.title,
        videos: one.videos.map((video) => ({
          id: video.video,
          title: video.title,
          chapters: video.chapters,
          href: video.link,
          still: video.still,
        })),
      }))}
      strings={STRINGS}
      showSeriesTitles={kind !== "video"}
      headingLevel={headingLevel}
      onPlay={(video) => visitHref(capabilities, video.href)}
      renderMenu={(one, video) => {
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

/** The panel of a project on the home page: a header with its name, its counts, the link of its
 * drafts and its menu, then its playlists. */
export function ProjectPanel({
  capabilities,
  codeMode,
  openDrafts,
  ...project
}: RepositoryRow & {
  readonly capabilities: Capabilities<CloudShellCapability>;
  readonly codeMode: boolean;
}) {
  const { repository, name, kind, series } = project;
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
              to="/projects/{repository}"
              params={{ repository }}
              className="text-kumo-default no-underline hover:underline"
            >
              {name}
            </Link>
          </h2>
          <ProjectCounts codeMode={codeMode} repository={repository} counts={counts} />
        </div>
        <DraftsLink capabilities={capabilities} repository={repository} openDrafts={openDrafts} />
        <ProjectMenu capabilities={capabilities} repository={repository} name={name} />
      </div>
      {isPublished(series) && (
        <div className="border-t border-kumo-interact">
          <PlaylistRows capabilities={capabilities} codeMode={codeMode} {...project} headingLevel={3} />
        </div>
      )}
    </div>
  );
}
