// The playlists of a site or of a project (#2155): one row for each, with its title and its count of
// videos on the left, and the cards of its videos on the right, in one line that scrolls sideways
// when they do not fit. On a narrow screen the title is above the cards. A card has a 16:9 thumbnail,
// the number of the video in its playlist, its title and its count of chapters. The component takes
// the data and the links as props: no host state and no router. A host gives a still URL for each
// video. A playlist with a link has it on its title. A plain click on a video or on that link
// calls the host's callback when it gives one; a click with a key or another button is the
// browser's.

import { Button } from "@cloudflare/kumo";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { type ReactNode, type Ref, type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { plainClick } from "./plain-click.ts";

/** One video of a playlist, with its link and its still. */
export interface PlaylistVideo {
  readonly localId: string;
  readonly title: string;
  /** The number of chapters, without the title card: the card shows its count. */
  readonly chapters: number;
  /** Its length, such as `3:20`, when the host shows it. */
  readonly length?: string | null | undefined;
  /** Where the video opens. */
  readonly href: string;
  /** The URL of its still picture, when the host has one. */
  readonly still?: string | null | undefined;
  /** Its number in its playlist, when the list has only some of its videos. */
  readonly number?: number | null | undefined;
}

/** One playlist: its title, the link of its page when it has one, and its videos. */
export interface PlaylistRow {
  readonly id: string;
  readonly title: string;
  /** The link of the page of the playlist. With none, the title is only a heading. */
  readonly href?: string | null | undefined;
  readonly videos: readonly PlaylistVideo[];
  /** The number of its videos, when `videos` has only some of them. */
  readonly total?: number | null | undefined;
}

/** The strings of the playlists, in the language of its host. */
export interface PlaylistStrings {
  /** The names of the two arrows of a row. */
  readonly previousVideos: (playlist: string) => string;
  readonly moreVideos: (playlist: string) => string;
  readonly videosCount: (count: number) => string;
  /** The same for a list with only some of the videos. */
  readonly someVideosCount?: ((count: number, total: number) => string) | null | undefined;
  readonly chaptersCount: (count: number) => string;
}

/** What the list of playlists takes: the playlists, the strings, and the hooks of its host. */
export interface PlaylistsProps {
  readonly playlists: readonly PlaylistRow[];
  readonly strings: PlaylistStrings;
  /** The heading of each playlist title: 2 (default) or 3, when the rows sit in a parent that has a
   * title. */
  readonly headingLevel?: 2 | 3 | null | undefined;
  /** False: a card has no number. The videos of a row are then not of one playlist. */
  readonly numbered?: boolean | null | undefined;
  /** Called on a plain click on a video card: the host plays the video (the browser's link
   * stays in the `href`). */
  readonly onPlay?: ((video: PlaylistVideo) => void) | null | undefined;
  /** Called on a plain click on a playlist title. */
  readonly onPlaylist?: ((playlist: PlaylistRow) => void) | null | undefined;
  /** Draws the title of a playlist or of a video, for example with a highlight. */
  readonly renderTitle?: ((title: string) => ReactNode) | null | undefined;
  /** What a card says under its count of chapters, for example a warning. */
  readonly renderNote?: ((video: PlaylistVideo) => ReactNode) | null | undefined;
  /** The menu of a playlist, or of its video `video`: a square button of 36 px. It is beside the title,
   * not in the link. */
  readonly renderMenu?:
    | ((playlist: PlaylistRow, video: PlaylistVideo | null | undefined) => ReactNode)
    | null
    | undefined;
}

/** What a list says of the size of a video: its count of chapters, and its length when the host gives it. */
export const sizeOf = ({ chapters, length }: PlaylistVideo, strings: Pick<PlaylistStrings, "chaptersCount">): string =>
  [strings.chaptersCount(chapters), ...(length == null ? [] : [length])].join(" · ");

/** An anchor that gives its plain click to `onActivate`, when the host gives it. */
function Anchor({
  href,
  className,
  onActivate,
  dataId,
  current,
  children,
}: {
  readonly href: string;
  readonly className?: string | null | undefined;
  readonly onActivate?: (() => void) | null | undefined;
  readonly dataId?: string | null | undefined;
  readonly current?: boolean | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <a
      href={href}
      {...(current === true ? { "aria-current": true } : {})}
      className={className ?? ""}
      {...(onActivate == null ? {} : { onClick: plainClick(onActivate) })}
      {...(dataId == null ? {} : { "data-id": dataId })}
    >
      {children}
    </a>
  );
}

/** A link to the player of the video `video`. A plain click calls `onActivate` when the host
 * gives it; a click with a key or another button is the browser's. */
export function PlayLink({
  video,
  href,
  className,
  current,
  onActivate,
  children,
}: {
  readonly video: string;
  readonly href: string;
  readonly className?: string | null | undefined;
  /** The link is of the video of the page. */
  readonly current?: boolean | null | undefined;
  readonly onActivate?: (() => void) | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Anchor href={href} className={className} current={current} onActivate={onActivate} dataId={video}>
      {children}
    </Anchor>
  );
}

/** The size of the picture of a thumbnail, in pixels: `aula build` draws it. */
const [WIDTH, HEIGHT] = [960, 540];

/** The thumbnail of a video of a list: a 16:9 box with its picture, which the browser loads when the box comes near the
 * view. A box with a picture is light, so a light picture has no dark line at its round corners. The box is
 * `contain-strict`: a picture that comes does not lay out the row again. In Firefox, that layout snaps the row back to
 * its last card and stops the scroll of an arrow. */
export function Thumbnail({
  video: { localId, still },
  className,
}: {
  readonly video: Pick<PlaylistVideo, "localId" | "still">;
  readonly className: string;
}) {
  const none = still == null || still === "";
  return (
    <span
      className={`thumbnail block aspect-video overflow-hidden contain-strict ${none ? "bg-stage" : "bg-page-hover"} ${className}`}
      data-video={localId}
    >
      {none ? null : (
        // React sets `loading` before `src`: with the other order, a browser starts the load at once.
        <img loading="lazy" src={still} alt="" width={WIDTH} height={HEIGHT} className="block size-full object-cover" />
      )}
    </span>
  );
}

/** The card of a video in a row: its thumbnail, its number in its playlist (or `title`) and its
 * count of chapters. */
function Card({
  video,
  at,
  strings,
  numbered,
  renderTitle,
  note,
  menu,
  onPlay,
}: {
  readonly video: PlaylistVideo;
  readonly at: number;
  readonly strings: PlaylistStrings;
  readonly numbered: boolean;
  readonly renderTitle?: PlaylistsProps["renderTitle"] | null | undefined;
  readonly note?: ReactNode | null | undefined;
  readonly menu?: ReactNode | null | undefined;
  readonly onPlay?: PlaylistsProps["onPlay"] | null | undefined;
}) {
  return (
    <li className="relative flex w-60 flex-none snap-start">
      <PlayLink
        video={video.localId}
        href={video.href}
        className="card flex w-full flex-col gap-aula-2 text-page-fg no-underline"
        onActivate={
          onPlay == null
            ? null
            : () => {
                onPlay(video);
              }
        }
      >
        <Thumbnail video={video} className="rounded-lg" />
        <span className={`flex flex-col gap-aula-1 ${menu == null ? "" : "pr-10"}`}>
          <span className="title line-clamp-2 text-[14px] leading-title font-medium">
            {numbered && `${String(video.number ?? at + 1)}. `}
            {renderTitle == null ? video.title : renderTitle(video.title)}
          </span>
          <span className="text-meta text-page-fg-2">{sizeOf(video, strings)}</span>
          {note}
        </span>
      </PlayLink>
      {/* Its top is below the thumbnail: 240 px wide at 16:9. */}
      {menu != null && <div className="absolute top-[134px] right-0">{menu}</div>}
    </li>
  );
}

/** An arrow of a row: it moves the cards by most of the width of the row. It shows only when there
 * are cards past its side. A phone has no arrows: the row moves with the finger. */
function Arrow({
  side,
  ref,
  label,
  shown,
  list,
}: {
  readonly side: "left" | "right";
  readonly ref: Ref<HTMLButtonElement>;
  readonly label: string;
  readonly shown: boolean;
  readonly list: RefObject<HTMLOListElement | null | undefined>;
}) {
  const Caret = side === "left" ? CaretLeftIcon : CaretRightIcon;
  return (
    <Button
      ref={ref}
      shape="circle"
      size="lg"
      icon={<Caret aria-hidden="true" className="size-5" />}
      // The middle of the arrow is on the middle of the thumbnails.
      className={`${side === "left" ? "previous left-aula-2" : "more right-aula-2"} absolute top-[48px] max-medium:hidden`}
      aria-label={label}
      hidden={!shown}
      onClick={() => {
        const row = list.current;
        const by = (row?.clientWidth ?? 0) * 0.8;
        row?.scrollBy({ left: side === "left" ? -by : by, behavior: "smooth" });
      }}
    />
  );
}

/** The row of a playlist: its title (a link to its page, when it has one) and its count of videos, then its cards in one
 * line that scrolls sideways when they do not fit. */
function Row({
  playlist,
  strings,
  headingLevel,
  numbered,
  renderTitle,
  renderNote,
  renderMenu,
  onPlay,
  onPlaylist,
}: {
  readonly playlist: PlaylistRow;
  readonly strings: PlaylistStrings;
  readonly headingLevel: 2 | 3;
  readonly numbered: boolean;
  readonly renderTitle?: PlaylistsProps["renderTitle"] | null | undefined;
  readonly renderNote?: PlaylistsProps["renderNote"] | null | undefined;
  readonly renderMenu?: PlaylistsProps["renderMenu"] | null | undefined;
  readonly onPlay?: PlaylistsProps["onPlay"] | null | undefined;
  readonly onPlaylist?: PlaylistsProps["onPlaylist"] | null | undefined;
}) {
  const list = useRef<HTMLOListElement | null | undefined>(null);
  const left = useRef<HTMLButtonElement>(null);
  const right = useRef<HTMLButtonElement>(null);
  /** True when the row has cards past that edge: the arrow of that side shows. */
  const [pastLeft, setPastLeft] = useState(false);
  const [pastRight, setPastRight] = useState(false);
  // A plain ref callback (#1554): it follows the size and the scroll of the row while it is on
  // the page, and stops when React takes the row away.
  const track = (row: HTMLOListElement | null | undefined): (() => void) => {
    list.current = row;
    const view = row?.ownerDocument.defaultView;
    if (row == null || view == null) return () => undefined;
    const edges = () => ({
      left: row.scrollLeft > 1,
      right: row.scrollLeft + row.clientWidth < row.scrollWidth - 1,
    });
    const show = (past: ReturnType<typeof edges>): void => {
      setPastLeft(past.left);
      setPastRight(past.right);
    };
    let last = edges();
    const update = (): void => {
      const next = edges();
      if (next.left === last.left && next.right === last.right) return;
      last = next;
      // An arrow with the focus that goes away gives the focus to the other arrow.
      const focused = row.ownerDocument.activeElement;
      const other =
        !next.right && focused != null && focused === right.current
          ? left
          : !next.left && focused != null && focused === left.current
            ? right
            : null;
      flushSync(() => {
        show(next);
      });
      other?.current?.focus();
    };
    const observer = new view.ResizeObserver(update);
    observer.observe(row);
    row.addEventListener("scroll", update, { passive: true });
    show(last);
    return () => {
      observer.disconnect();
      row.removeEventListener("scroll", update);
    };
  };
  const menu = renderMenu?.(playlist, null);
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const heading = `playlist-${playlist.id}`;
  const title = renderTitle == null ? playlist.title : renderTitle(playlist.title);
  const [count, total] = [playlist.videos.length, playlist.total ?? playlist.videos.length];
  const activatePlaylist =
    onPlaylist == null
      ? null
      : () => {
          onPlaylist(playlist);
        };
  return (
    <section
      className="playlist-row grid grid-cols-[208px_minmax(0,1fr)] gap-x-8 border-t border-kumo-interact py-6 pl-6 first:border-t-0 upto900:grid-cols-1 upto900:gap-y-3 upto640:py-4 upto640:pl-4"
      aria-labelledby={heading}
    >
      <div
        className={`flex min-w-0 items-start justify-between gap-2 upto900:pr-4 ${menu == null ? "" : "upto640:pr-2"}`}
      >
        <div className="flex min-w-0 flex-col gap-1 upto900:flex-row upto900:flex-wrap upto900:items-baseline upto900:gap-x-3">
          <Heading id={heading} className="m-0 text-[17px] leading-6 font-semibold wrap-anywhere text-kumo-default">
            {playlist.href == null ? (
              title
            ) : (
              <Anchor
                href={playlist.href}
                className="playlist-link text-inherit no-underline hover:underline"
                onActivate={activatePlaylist}
              >
                {title}
              </Anchor>
            )}
          </Heading>
          <p className="m-0 text-kumo-subtle">
            {(count < total ? strings.someVideosCount?.(count, total) : null) ?? strings.videosCount(count)}
          </p>
        </div>
        {/* The middle of the button is on the first line of the title. */}
        {menu != null && <div className="-my-1.5 flex-none">{menu}</div>}
      </div>
      <div className="relative min-w-0">
        <ol
          ref={track}
          className="cards -m-[5px] flex snap-x snap-proximity scroll-pl-[5px] gap-aula-4 overflow-x-auto p-[5px] [scrollbar-width:none]"
        >
          {playlist.videos.map((video, at) => (
            <Card
              key={video.localId}
              video={video}
              at={at}
              strings={strings}
              numbered={numbered}
              renderTitle={renderTitle}
              note={renderNote?.(video)}
              menu={renderMenu?.(playlist, video)}
              onPlay={onPlay}
            />
          ))}
        </ol>
        <Arrow side="left" ref={left} label={strings.previousVideos(playlist.title)} shown={pastLeft} list={list} />
        <Arrow side="right" ref={right} label={strings.moreVideos(playlist.title)} shown={pastRight} list={list} />
      </div>
    </section>
  );
}

/** The playlists: one row for each playlist, with a line between two rows. The host gives the box. */
export function Playlists({
  playlists,
  strings,
  headingLevel,
  numbered,
  onPlay,
  onPlaylist,
  renderTitle,
  renderNote,
  renderMenu,
}: PlaylistsProps) {
  return playlists.map((one) => (
    <Row
      key={one.id}
      playlist={one}
      strings={strings}
      headingLevel={headingLevel === 3 ? 3 : 2}
      numbered={numbered !== false}
      renderTitle={renderTitle}
      renderNote={renderNote}
      renderMenu={renderMenu}
      onPlay={onPlay}
      onPlaylist={onPlaylist}
    />
  ));
}
