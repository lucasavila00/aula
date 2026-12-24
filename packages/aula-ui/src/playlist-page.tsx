// The page of a playlist: its title, its description, its counts and "Play", then the numbered list of
// its videos. The player and the web app of aula-cloud show it. It takes its data, its links and its
// texts as props, as `Playlist` does, and the host gives the column of the page. `ListHead` is the head
// alone, for the page of all videos of the player.

import { LinkButton } from "@cloudflare/kumo";
import type { ReactNode } from "react";

import { PageHeader } from "./page-header.tsx";
import {
  onPlainClick,
  PlayLink,
  type PlaylistProps,
  type PlaylistStrings,
  type PlaylistVideo,
  sizeOf,
  VideoThumbnail,
} from "./playlist.tsx";
import { SURFACE } from "./surface.ts";

/** One video of the page of a playlist. */
export interface PlaylistPageVideo extends PlaylistVideo {
  /** The text of its first paragraph. A phone does not show it. */
  readonly description?: string | null | undefined;
}

/** The strings of the page of a playlist, in the language of its host. */
export interface PlaylistPageStrings extends Pick<PlaylistStrings, "videosCount" | "chaptersCount"> {
  /** The button that plays the first video. */
  readonly play: string;
}

/** The head of a page with a list of videos: its title, its description, its counts, and the button
 * that plays `video` (none on a page with no video). */
export function ListHead<V extends PlaylistVideo>({
  title,
  description,
  counts,
  stacked,
  video,
  play,
  actions,
  onPlay,
}: {
  readonly title: string;
  readonly description?: string | null | undefined;
  readonly counts: readonly string[];
  /** On a phone, the button is below the title. */
  readonly stacked?: boolean | null | undefined;
  readonly video?: V | null | undefined;
  /** The text of the button. */
  readonly play: string;
  /** What is before the button. */
  readonly actions?: ReactNode | null | undefined;
  /** Called on a plain click on the button. */
  readonly onPlay: (video: V) => void;
}) {
  return (
    <PageHeader
      title={title}
      stacked={stacked}
      below={
        <>
          {description == null ? null : <p className="m-0 max-w-[66ch] text-pretty">{description}</p>}
          <p className="counts m-0 text-kumo-subtle">{counts.join(" · ")}</p>
        </>
      }
    >
      {video == null ? null : (
        <div className="flex items-center gap-2">
          {actions}
          <LinkButton
            variant="primary"
            size="lg"
            className="play-first"
            data-id={video.id}
            href={video.href}
            onClick={onPlainClick(() => {
              onPlay(video);
            })}
          >
            {play}
          </LinkButton>
        </div>
      )}
    </PageHeader>
  );
}

/** The row of a video: its thumbnail, its number and its title, the text of its first paragraph and its
 * count of chapters. */
function Item({
  video,
  at,
  strings,
  onPlay,
  renderThumbnail,
}: {
  readonly video: PlaylistPageVideo;
  readonly at: number;
  readonly strings: PlaylistPageStrings;
  readonly onPlay: (video: PlaylistVideo) => void;
  readonly renderThumbnail?: PlaylistProps["renderThumbnail"] | null | undefined;
}) {
  return (
    <li className="border-t border-kumo-interact first:border-t-0">
      <PlayLink
        video={video.id}
        href={video.href}
        onActivate={() => {
          onPlay(video);
        }}
        className="item flex w-full items-start gap-4 p-6 text-inherit no-underline hover:bg-kumo-tint focus-visible:-outline-offset-2 upto640:gap-3 upto640:p-4"
      >
        <VideoThumbnail
          video={video}
          className="w-[208px] flex-none rounded-lg upto640:w-[120px]"
          renderThumbnail={renderThumbnail}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="title text-[17px] leading-6 font-semibold wrap-anywhere upto640:text-[14px] upto640:leading-5">
            {`${String(at + 1)}. ${video.title}`}
          </span>
          {video.description == null ? null : (
            <span className="description line-clamp-3 max-w-[66ch] text-pretty text-kumo-subtle upto640:hidden">
              {video.description}
            </span>
          )}
          <span className="text-kumo-subtle">{sizeOf(video, strings)}</span>
        </span>
      </PlayLink>
    </li>
  );
}

/** The page of a playlist, in the column of the host. */
export function PlaylistPage({
  up,
  title,
  description,
  stacked,
  videos,
  strings,
  actions,
  onPlay,
  renderThumbnail,
}: {
  /** The link up from the page, when it has one. */
  readonly up?: ReactNode | null | undefined;
  readonly title: string;
  readonly description?: string | null | undefined;
  /** On a phone, the button is below the title. */
  readonly stacked?: boolean | null | undefined;
  readonly videos: readonly PlaylistPageVideo[];
  readonly strings: PlaylistPageStrings;
  /** What is before the button that plays the first video. */
  readonly actions?: ReactNode | null | undefined;
  /** Called on a plain click on a video and on the button. */
  readonly onPlay: (video: PlaylistVideo) => void;
  readonly renderThumbnail?: PlaylistProps["renderThumbnail"] | null | undefined;
}) {
  return (
    <>
      {up}
      <ListHead
        title={title}
        description={description}
        stacked={stacked}
        counts={[
          strings.videosCount(videos.length),
          strings.chaptersCount(videos.reduce((sum, video) => sum + video.chapters, 0)),
        ]}
        video={videos[0]}
        play={strings.play}
        actions={actions}
        onPlay={onPlay}
      />
      <ol className={`videos m-0 list-none overflow-hidden rounded-xl p-0 ${SURFACE}`}>
        {videos.map((video, at) => (
          <Item
            key={video.id}
            video={video}
            at={at}
            strings={strings}
            onPlay={onPlay}
            renderThumbnail={renderThumbnail}
          />
        ))}
      </ol>
    </>
  );
}
