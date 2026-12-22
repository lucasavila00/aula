// The playlist of videos (#2155): one row for each series, with its title, its count of videos
// and "See the series", then the cards of its videos in one line that scrolls sideways when they
// do not fit. A card has a 16:9 thumbnail, the number of the video in its series, its title and
// its count of chapters. The component takes the data and the links as props: no host state and
// no router. A host gives a still URL for each video, or paints its own thumbnails through
// `renderThumbnail` (the player does: its build draws each thumbnail and the render task paints
// it). A plain click on a video or a series link calls the host's callback when it gives one; a
// click with a key or another button is the browser's.
//
// The component is from the landing page of the player (#1642): its look, its stills and its
// strings win. `aula-cloud-client` draws the home page and the project page with it too.

import { type MouseEvent, type ReactNode, type Ref, type RefCallback, type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { Icon } from "./icon.tsx";

/** One video of a playlist, with its link and its still. */
export interface PlaylistVideo {
  readonly id: string;
  readonly title: string;
  /** The number of chapters, without the title card: the card shows its count. */
  readonly chapters: number;
  /** Where the video opens. */
  readonly href: string;
  /** The URL of its still picture, when the host has one. */
  readonly still?: string | null | undefined;
}

/** One series of a playlist: its title, the link of its page when it has one, and its videos. */
export interface PlaylistSeries {
  readonly id: string;
  readonly title: string;
  /** The link of the page of the series, when the host has one. */
  readonly href?: string | null | undefined;
  readonly videos: readonly PlaylistVideo[];
}

/** The strings of a playlist, in the language of its host. */
export interface PlaylistStrings {
  readonly play: string;
  readonly playFirst: string;
  readonly seeSeries: string;
  readonly nextSeries: string;
  /** The names of the two arrows of a row. */
  readonly previousVideos: (series: string) => string;
  readonly moreVideos: (series: string) => string;
  readonly seriesCount: (count: number) => string;
  readonly videosCount: (count: number) => string;
  readonly chaptersCount: (count: number) => string;
}

/** What a playlist takes: its series, its strings, and the hooks of its host. */
export interface PlaylistProps {
  readonly series: readonly PlaylistSeries[];
  readonly strings: PlaylistStrings;
  /** Whether each series shows its heading, its count and "See the series" (default: true). */
  readonly showSeriesTitles?: boolean | null | undefined;
  /** The heading of each series title: 2 (default) or 3, when the row sits in a parent that has
   * a title. At 3 the title uses `text-row font-semibold`. */
  readonly headingLevel?: 2 | 3 | null | undefined;
  /** The size of the cards. Without it, a card is 240 px wide, and 288 px in the medium layout. At
   * "small" it is 240 px in each layout, and its title is smaller, in two lines at most. */
  readonly size?: "small" | null | undefined;
  /** Called on a plain click on a video card: the host plays the video (the browser's link
   * stays in the `href`). */
  readonly onPlay?: ((video: PlaylistVideo) => void) | null | undefined;
  /** Called on a plain click on a series title or "See the series". */
  readonly onSeries?: ((series: PlaylistSeries) => void) | null | undefined;
  /** Paints the thumbnail of `video` in the 16:9 box, with the extra classes `className`. Without
   * it, the box shows the image at `video.still`, when there is one. */
  readonly renderThumbnail?: ((video: PlaylistVideo, className: string) => ReactNode) | null | undefined;
  readonly className?: string | null | undefined;
}

/** The look of the round button of the list: "Play the first video" and "Play". */
export const PLAY_BUTTON =
  "play inline-flex h-11 items-center justify-center gap-aula-2 rounded-round bg-accent pr-[22px] pl-aula-4 text-row font-bold text-page-bg no-underline hover:opacity-90";

/** True for a plain click: the left button with no key held. */
function plainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** An anchor whose plain click the host may take: `onActivate` prevents the browser's move when
 * it is there, and a click with a key or another button is the browser's. */
function Anchor({
  href,
  className,
  onActivate,
  dataId,
  children,
}: {
  readonly href: string;
  readonly className?: string | null | undefined;
  readonly onActivate?: (() => void) | null | undefined;
  readonly dataId?: string | null | undefined;
  readonly children: ReactNode;
}) {
  const click = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (onActivate == null || !plainClick(event)) return;
    event.preventDefault();
    onActivate();
  };
  return (
    <a href={href} className={className ?? ""} onClick={click} {...(dataId == null ? {} : { "data-id": dataId })}>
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
  onActivate,
  children,
}: {
  readonly video: string;
  readonly href: string;
  readonly className?: string | null | undefined;
  readonly onActivate?: (() => void) | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Anchor href={href} className={className} onActivate={onActivate} dataId={video}>
      {children}
    </Anchor>
  );
}

/** The thumbnail of the video: a 16:9 box of the colour of the player box. A host paints its
 * picture as the child (the player does: a canvas), or gives its still URL. A box with a still is
 * light, so a light still has no dark line at its round corners. An error shows its
 * text as the child. */
export function Thumbnail({
  video,
  className,
  still,
  boxRef,
  children,
}: {
  readonly video: string;
  readonly className?: string | null | undefined;
  readonly still?: string | null | undefined;
  readonly boxRef?: RefCallback<HTMLSpanElement> | null | undefined;
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <span
      ref={boxRef}
      className={`thumbnail block aspect-video overflow-hidden ${still == null || still === "" ? "bg-stage" : "bg-page-hover"} ${className ?? ""}`}
      data-video={video}
    >
      {children ??
        (still == null || still === "" ? null : <img src={still} alt="" className="block size-full object-cover" />)}
    </span>
  );
}

/** The card of a video in a row: its thumbnail, its number in its series (or `title`) and its
 * count of chapters. */
function Card({
  video,
  at,
  strings,
  small,
  renderThumbnail,
  onPlay,
}: {
  readonly video: PlaylistVideo;
  readonly at: number;
  readonly strings: PlaylistStrings;
  readonly small: boolean;
  readonly renderThumbnail?: PlaylistProps["renderThumbnail"] | null | undefined;
  readonly onPlay?: PlaylistProps["onPlay"] | null | undefined;
}) {
  const title = `${String(at + 1)}. ${video.title}`;
  const thumbnail =
    renderThumbnail == null ? (
      <Thumbnail video={video.id} still={video.still} className="rounded-lg" />
    ) : (
      renderThumbnail(video, "rounded-lg")
    );
  return (
    <li className={`flex w-60 flex-none snap-start ${small ? "" : "medium:w-72"}`}>
      <PlayLink
        video={video.id}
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
        {thumbnail}
        <span className="flex flex-col gap-aula-1">
          <span
            className={`title leading-title ${small ? "line-clamp-2 text-[14px] font-medium" : "text-row font-semibold"}`}
          >
            {title}
          </span>
          <span className="text-meta text-page-fg-2">{strings.chaptersCount(video.chapters)}</span>
        </span>
      </PlayLink>
    </li>
  );
}

/** An arrow of a row: it moves the cards by most of the width of the row. It shows only when there
 * are cards past its side. A phone has no arrows: the row moves with the finger. */
function Arrow({
  side,
  ref,
  small,
  label,
  shown,
  list,
}: {
  readonly side: "left" | "right";
  readonly ref: Ref<HTMLButtonElement>;
  readonly small: boolean;
  readonly label: string;
  readonly shown: boolean;
  readonly list: RefObject<HTMLOListElement | null | undefined>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      className={`${side === "left" ? "previous left-aula-2" : "more right-aula-2"} absolute ${small ? "top-[46px]" : "top-[59px]"} flex size-11 cursor-pointer items-center justify-center rounded-round border border-page-line bg-page-bg p-0 text-page-fg hover:bg-page-hover max-medium:hidden`}
      aria-label={label}
      hidden={!shown}
      onClick={() => {
        const row = list.current;
        const by = (row?.clientWidth ?? 0) * 0.8;
        row?.scrollBy({ left: side === "left" ? -by : by, behavior: "smooth" });
      }}
    >
      <Icon name={`caret-${side}`} className="size-5" />
    </button>
  );
}

/** The row of a series: its title (a link to its page), its count of videos and "See the series",
 * then its cards in one line that scrolls sideways when they do not fit. */
function Row({
  series,
  strings,
  showTitle,
  headingLevel,
  small,
  renderThumbnail,
  onPlay,
  onSeries,
}: {
  readonly series: PlaylistSeries;
  readonly strings: PlaylistStrings;
  readonly showTitle: boolean;
  readonly headingLevel: 2 | 3;
  readonly small: boolean;
  readonly renderThumbnail?: PlaylistProps["renderThumbnail"] | null | undefined;
  readonly onPlay?: PlaylistProps["onPlay"] | null | undefined;
  readonly onSeries?: PlaylistProps["onSeries"] | null | undefined;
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
  const heading = `series-${series.id}`;
  const href = series.href;
  const activateSeries =
    onSeries == null
      ? null
      : () => {
          onSeries(series);
        };
  const title =
    href == null || href === "" ? (
      series.title
    ) : (
      <Anchor href={href} className="text-page-fg no-underline hover:underline" onActivate={activateSeries}>
        {series.title}
      </Anchor>
    );
  return (
    <section
      className="series-row flex min-w-0 flex-col gap-aula-3"
      {...(showTitle ? { "aria-labelledby": heading } : { "aria-label": series.title })}
    >
      {showTitle ? (
        <div className="flex flex-wrap items-baseline gap-aula-3">
          {headingLevel === 3 ? (
            <h3 id={heading} className="m-0 text-row font-semibold">
              {title}
            </h3>
          ) : (
            <h2 id={heading} className="m-0 text-title leading-title font-bold">
              {title}
            </h2>
          )}
          <span className="text-meta text-page-fg-2">{strings.videosCount(series.videos.length)}</span>
          {href == null || href === "" ? null : (
            <Anchor
              href={href}
              className="see-series ml-auto text-switch font-semibold text-accent no-underline hover:underline"
              onActivate={activateSeries}
            >
              {strings.seeSeries}
            </Anchor>
          )}
        </div>
      ) : null}
      <div className="relative">
        <ol
          ref={track}
          className="cards -m-[5px] flex snap-x snap-proximity scroll-pl-[5px] gap-aula-4 overflow-x-auto p-[5px] [scrollbar-width:none]"
        >
          {series.videos.map((video, at) => (
            <Card
              key={video.id}
              video={video}
              at={at}
              strings={strings}
              small={small}
              renderThumbnail={renderThumbnail}
              onPlay={onPlay}
            />
          ))}
        </ol>
        <Arrow
          side="left"
          ref={left}
          small={small}
          label={strings.previousVideos(series.title)}
          shown={pastLeft}
          list={list}
        />
        <Arrow
          side="right"
          ref={right}
          small={small}
          label={strings.moreVideos(series.title)}
          shown={pastRight}
          list={list}
        />
      </div>
    </section>
  );
}

/** The playlist: one row for each series. */
export function Playlist({
  series,
  strings,
  showSeriesTitles,
  headingLevel,
  size,
  onPlay,
  onSeries,
  renderThumbnail,
  className,
}: PlaylistProps) {
  const showTitle = showSeriesTitles !== false;
  const level = headingLevel === 3 ? 3 : 2;
  return (
    <div className={`flex flex-col gap-9 medium:gap-10 ${className ?? ""}`}>
      {series.map((one) => (
        <Row
          key={one.id}
          series={one}
          strings={strings}
          showTitle={showTitle}
          headingLevel={level}
          small={size === "small"}
          renderThumbnail={renderThumbnail}
          onPlay={onPlay}
          onSeries={onSeries}
        />
      ))}
    </div>
  );
}
