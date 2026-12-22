// The parts of a project that its panel on the home page and its own page share: the ⋯ menu, the
// line with its counts, and its playlists. A playlist is one row, with its name and its count of
// videos on the left and its videos on the right. On a narrow screen, the name is above the videos.
import type { Capabilities } from "@beff/diy";
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { usePage } from "@inertiajs/react";
import { countLine, plural, type RepositoryRow } from "aula-cloud-core";
import { Link, useAction } from "aula-inertia/react";
import { Icon } from "aula-ui/icon";
import { Playlist, type PlaylistStrings } from "aula-ui/playlist";
import { useState } from "react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { DeleteDialog } from "./kumo/artifacts/artifacts-actions.tsx";
import { visitHref } from "./links.ts";
import { RenameDialog } from "./rename-dialog.tsx";
import { SURFACE } from "./surface.ts";
import { CodeId } from "./videos.tsx";

const STRINGS: PlaylistStrings = {
  play: "Play",
  playFirst: "Play the first video",
  seeSeries: "See the playlist",
  nextSeries: "Next playlist",
  previousVideos: (playlist) => `Previous videos of ${playlist}`,
  moreVideos: (playlist) => `Next videos of ${playlist}`,
  seriesCount: (count) => plural(count, "playlist", "playlists"),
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
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button
              variant="ghost"
              shape="square"
              icon={<Icon name="dots" className="size-5" />}
              aria-label={`More about ${name}`}
            />
          }
        />
        <DropdownMenu.Content align="end" sideOffset={6}>
          <DropdownMenu.Item onClick={() => setDialog("rename")}>Rename</DropdownMenu.Item>
          <DropdownMenu.Item variant="danger" onClick={() => setDialog("archive")}>
            Archive
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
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
 * mode adds the id. */
export function ProjectCounts({
  codeMode,
  repository,
  kind,
  series,
}: Pick<RepositoryRow, "repository" | "kind" | "series"> & { readonly codeMode: boolean }) {
  const videos = series.flatMap((one) => one.videos).length;
  return (
    <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-kumo-subtle">
      <span>
        {videos === 0
          ? "Nothing is published yet. Publish a draft to show its videos here."
          : countLine(kind === "video" ? null : series.length, videos)}
      </span>
      {codeMode && <CodeId>{repository}</CodeId>}
    </p>
  );
}

/** The link of the drafts of a project. */
function DraftsLink({
  capabilities,
  repository,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly repository: string;
}) {
  return (
    <Link
      capabilities={capabilities}
      to="/projects/{repository}/drafts"
      params={{ repository }}
      className="inline-flex h-9 items-center px-2 font-medium text-accent no-underline hover:underline"
    >
      Drafts
    </Link>
  );
}

/** The playlists of a project, one row for each, with a line between two rows. A project of one
 * video has no playlist: its row has only the video. */
export function PlaylistRows({
  capabilities,
  repository,
  name,
  kind,
  series,
  headingLevel: Heading,
}: RepositoryRow & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  /** The heading of the name of a playlist: one level below the name of the project. */
  readonly headingLevel: "h2" | "h3";
}) {
  return series.map((one, at) => {
    const id = `${repository}-${String(at)}`;
    const title = kind === "video" ? name : one.title;
    return (
      <div
        key={id}
        className={`grid gap-x-8 border-t border-kumo-interact py-6 pl-6 first:border-t-0 upto900:grid-cols-1 upto900:gap-y-3 upto640:py-4 upto640:pl-4 ${
          kind === "video" ? "grid-cols-1" : "grid-cols-[208px_minmax(0,1fr)]"
        }`}
      >
        {kind !== "video" && (
          <div className="flex min-w-0 flex-col gap-1 upto900:flex-row upto900:flex-wrap upto900:items-baseline upto900:gap-x-3 upto900:pr-4">
            <Heading className="m-0 text-[17px] leading-6 font-semibold wrap-anywhere text-kumo-default">
              {title}
            </Heading>
            <p className="m-0 text-kumo-subtle">{plural(one.videos.length, "video", "videos")}</p>
          </div>
        )}
        <Playlist
          series={[
            {
              id,
              title,
              videos: one.videos.map((video) => ({
                id: video.video,
                title: video.title,
                chapters: video.chapters,
                href: video.link,
                still: video.still,
              })),
            },
          ]}
          strings={STRINGS}
          showSeriesTitles={false}
          size="small"
          onPlay={(video) => visitHref(capabilities, video.href)}
        />
      </div>
    );
  });
}

/** The panel of a project on the home page: a header with its name, its counts, the link of its
 * drafts and its menu, then its playlists. */
export function ProjectPanel({
  capabilities,
  codeMode,
  ...project
}: RepositoryRow & {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly codeMode: boolean;
}) {
  const { repository, name, series } = project;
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
          <ProjectCounts codeMode={codeMode} {...project} />
        </div>
        <DraftsLink capabilities={capabilities} repository={repository} />
        <ProjectMenu capabilities={capabilities} repository={repository} name={name} />
      </div>
      {isPublished(series) && (
        <div className="border-t border-kumo-interact">
          <PlaylistRows capabilities={capabilities} {...project} headingLevel="h3" />
        </div>
      )}
    </div>
  );
}
