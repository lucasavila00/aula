// The pages of the list: the landing page of a library (its title, its description, a
// "Play the first video" button, and one row for each series) and the page of a series (the
// thumbnails of its first four videos, its title, its counts, its description, "Play", then the
// numbered list of its videos and a link to the next series). They are routes of the app, as the
// article is: the player is hidden there (`main` has `data-view="list"`), and no video builds
// until the viewer picks one. What a path shows comes from the list of the site (`shownAt` of
// aula-site), because a series and a video share the one namespace of `<site>/<id>/`.
//
// A card of a row and a row of the list of a series are links to the player of their video, and a
// plain click plays it there. The thumbnail of a video is drawn in the page when its box comes
// near the view (stills.ts). A row scrolls sideways only when its series
// has more videos than fit: then a round arrow on its edge moves it. A phone has no arrow: the
// row moves with the finger.

import { Link, useMatches, useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { type MouseEvent, type ReactNode, useCallback, useRef, useState } from "react";

import {
  chapterCount,
  fill,
  type Listing,
  listedVideos,
  nextSeries,
  plural,
  type Series,
  type Shown,
  shownAt,
  type UiStrings,
  type Video,
} from "aula-site";

import type { ThumbnailAsk, ThumbnailImage } from "../stills.ts";
import { useShell } from "./context.ts";
import type { ViewData } from "./router.ts";

/** A plural string of the list with its count: "3 videos". */
function counted(strings: UiStrings, forms: UiStrings["library"]["videosCount"], count: number): string {
  return fill(plural(forms, count, strings.language), { count });
}

/** The site root as the router has it (its base path, with a `/` at the end): a URL of a file of
 * the site from it resolves from every route, under every base path. */
export function useSiteRoot(): string {
  const basepath = useRouter().basepath;
  return basepath.endsWith("/") ? basepath : `${basepath}/`;
}

/** The page of the list at the URL (the landing page or the page of a series) with the list of
 * the site, or null: the URL shows a video, or the list is not there yet. */
export function useListPage(): { listing: Listing; shown: Exclude<Shown, { kind: "video" }> } | null | undefined {
  const shell = useShell();
  const listing = useSelector(shell.side, (side) => side.listing);
  const leaf = useMatches({ select: (matches) => matches.at(-1) });
  if (listing == null || leaf == null) return null;
  const data: ViewData | null | undefined = leaf.loaderData;
  if (data?.view !== "video") return null;
  const params: Partial<Record<string, string>> = leaf.params;
  const shown = shownAt(listing, params["video"]);
  return shown == null || shown.kind === "video" ? null : { listing, shown };
}

/** A link to the player of the video `video`: a plain click plays it there (`Shell.choose`); a
 * click with a key or another button is the browser's. */
function PlayLink(props: { video: string; className: string; children: ReactNode }) {
  const shell = useShell();
  const play = (event: MouseEvent): void => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    shell.choose(props.video);
  };
  return (
    <Link
      to="/$video/"
      params={{ video: props.video }}
      className={props.className}
      data-id={props.video}
      onClick={play}
    >
      {props.children}
    </Link>
  );
}

/** The thumbnail of the video `video`: a 16:9 box of the colour of the player box. It
 * asks for its picture when it comes less than one screen from the view, and when it goes away it
 * leaves the queue, or drops its picture (stills.ts closes the bitmap); it asks again when it comes
 * back. An error shows its text. */
function Thumbnail({ video, className }: { video: string; className: string }) {
  const { stills } = useShell();
  const revision = useSelector(stills.revision, (now) => now);
  const [shown, setShown] = useState<{ key: string; image: ThumbnailImage } | null | undefined>(null);
  const key = JSON.stringify([revision, video]);
  const image = shown?.key === key ? shown.image : undefined;
  // The same callback while the video and the files stay: a picture that shows does not start
  // the observer again.
  const watched = useCallback(
    (box: HTMLElement | null | undefined): (() => void) => {
      const view = box?.ownerDocument.defaultView;
      if (box == null || view == null) return () => undefined;
      let ask: ThumbnailAsk | null | undefined = null;
      const near = new view.IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting === true && ask == null) {
            const asked = stills.thumbnail(video, revision);
            ask = asked;
            void asked.image.then((painted) => {
              if (ask === asked) setShown({ key, image: painted });
            });
          } else if (entry?.isIntersecting === false && ask != null) {
            ask.leave();
            ask = null;
            setShown(null);
          }
        },
        { rootMargin: "100%" },
      );
      near.observe(box);
      return () => {
        near.disconnect();
        ask?.leave();
        ask = null;
      };
    },
    [stills, video, revision, key],
  );
  return (
    <span
      ref={watched}
      className={`thumbnail block aspect-video overflow-hidden bg-stage ${className}`}
      data-video={video}
    >
      {image?.picture != null ? (
        <canvas
          ref={drawn(image.picture)}
          width={image.picture.width}
          height={image.picture.height}
          className="block size-full"
        />
      ) : image?.problem != null ? (
        <span className="block p-aula-2 text-sm text-error">{image.problem}</span>
      ) : null}
    </span>
  );
}

/** Draws the bitmap `picture` of a thumbnail on its canvas: the bitmap stays, for the next box. */
const drawn =
  (picture: ImageBitmap) =>
  (canvas: HTMLCanvasElement | null | undefined): void => {
    canvas?.getContext("2d")?.drawImage(picture, 0, 0);
  };

/** The look of the round button of the list: "Play the first video" and "Play". */
const BUTTON =
  "play inline-flex h-11 items-center justify-center gap-aula-2 rounded-round bg-accent pr-[22px] pl-aula-4 text-row font-bold text-page-bg no-underline hover:opacity-90";

/** The play icon of a button. */
function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 flex-none fill-current">
      <path d="M7 4.5v15l12-7.5z" />
    </svg>
  );
}

/** A chevron that points to the right (`right`) or to the left. */
function Chevron({ right, className }: { right: boolean; className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`flex-none fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round] ${className}`}
    >
      <path d={right ? "M9 5l7 7-7 7" : "M15 5l-7 7 7 7"} />
    </svg>
  );
}

/** The card of a video in a row: its thumbnail, its number in its series and its title, and its count
 * of chapters. */
function Card({ video, at }: { video: Video; at: number }) {
  const { strings } = useShell();
  const title = `${String(at + 1)}. ${video.title}`;
  return (
    <li className="flex w-60 flex-none snap-start medium:w-72">
      <PlayLink video={video.id} className="card flex w-full flex-col gap-aula-2 text-page-fg no-underline">
        <Thumbnail video={video.id} className="rounded-lg" />
        <span className="flex flex-col gap-aula-1">
          <span className="title text-row leading-title font-semibold">{title}</span>
          <span className="text-meta text-page-fg-2">
            {counted(strings, strings.library.chaptersCount, video.chapters)}
          </span>
        </span>
      </PlayLink>
    </li>
  );
}

/** The row of a series on the landing page: its title (a link to its page), its count of videos
 * and "See the series", then its cards in one line that scrolls sideways when they do not fit. */
function Row({ series }: { series: Series }) {
  const { strings } = useShell();
  const list = useRef<HTMLOListElement | null | undefined>(null);
  /** True when the row has cards past its right edge: the arrow shows. */
  const [more, setMore] = useState(false);
  // A plain ref callback (#1554): it follows the size and the scroll of the row while it is on
  // the page, and stops when React takes the row away.
  const track = (row: HTMLOListElement | null | undefined): (() => void) => {
    list.current = row;
    const view = row?.ownerDocument.defaultView;
    if (row == null || view == null) return () => undefined;
    const update = (): void => {
      setMore(row.scrollLeft + row.clientWidth < row.scrollWidth - 1);
    };
    const observer = new view.ResizeObserver(update);
    observer.observe(row);
    row.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      row.removeEventListener("scroll", update);
    };
  };
  const heading = `series-${series.id}`;
  return (
    <section className="series-row flex min-w-0 flex-col gap-aula-3" aria-labelledby={heading}>
      <div className="flex flex-wrap items-baseline gap-aula-3">
        <h2 id={heading} className="m-0 text-title leading-title font-bold">
          <Link to="/$video/" params={{ video: series.id }} className="text-page-fg no-underline hover:underline">
            {series.title}
          </Link>
        </h2>
        <span className="text-meta text-page-fg-2">
          {counted(strings, strings.library.videosCount, series.videos.length)}
        </span>
        <Link
          to="/$video/"
          params={{ video: series.id }}
          className="see-series ml-auto text-switch font-semibold text-accent no-underline hover:underline"
        >
          {strings.library.seeSeries}
        </Link>
      </div>
      <div className="relative">
        <ol
          ref={track}
          className="cards -m-[5px] flex snap-x snap-proximity scroll-pl-[5px] gap-aula-4 overflow-x-auto p-[5px] [scrollbar-width:none]"
        >
          {series.videos.map((video, at) => (
            <Card key={video.id} video={video} at={at} />
          ))}
        </ol>
        <button
          type="button"
          className="more absolute top-[59px] right-aula-2 flex size-11 cursor-pointer items-center justify-center rounded-round border border-page-line bg-page-bg p-0 text-page-fg hover:bg-page-hover max-medium:hidden"
          aria-label={fill(strings.library.moreVideos, { series: series.title })}
          hidden={!more}
          onClick={() => {
            const row = list.current;
            row?.scrollBy({ left: row.clientWidth * 0.8, behavior: "smooth" });
          }}
        >
          <Chevron right className="size-5" />
        </button>
      </div>
    </section>
  );
}

/** A plain ref callback (#1554) that ends the loading splash when the page of the list shows. */
function useSettles(): (element: HTMLElement | null | undefined) => void {
  const shell = useShell();
  const attached = useRef<HTMLElement>(null);
  return (element) => {
    if (element == null || attached.current === element) return;
    attached.current = element;
    shell.settled();
  };
}

/** The landing page of a library: its title, its description, "Play the first video" with the
 * counts, then a row for each series. */
function Landing({ listing }: { listing: Listing }) {
  const { strings } = useShell();
  const settles = useSettles();
  const videos = listedVideos(listing);
  const first = videos[0];
  const counts = [
    counted(strings, strings.library.seriesCount, listing.series.length),
    counted(strings, strings.library.videosCount, videos.length),
  ].join(" · ");
  return (
    <div
      ref={settles}
      className="landing mx-auto box-border flex leading-[normal] w-full max-w-[1360px] flex-col gap-9 pt-aula-6 pr-gutter-right pb-10 pl-gutter-left medium:gap-11 medium:px-10 medium:pt-12 medium:pb-16 wide:col-span-2"
    >
      <header className="flex flex-col gap-aula-2">
        <h1 className="m-0 text-display leading-tight font-bold">{listing.title}</h1>
        {listing.description == null ? null : (
          <p className="m-0 max-w-[62ch] text-body leading-normal text-page-fg-2 medium:text-reading">
            {listing.description}
          </p>
        )}
        <div className="mt-aula-3 flex flex-wrap items-center gap-aula-4">
          {first == null ? null : (
            <PlayLink video={first.id} className={BUTTON}>
              <PlayIcon />
              {strings.library.playFirst}
            </PlayLink>
          )}
          <span className="counts text-meta text-page-fg-2">{counts}</span>
        </div>
      </header>
      <div className="flex flex-col gap-9 medium:gap-10">
        {listing.series.map((series) => (
          <Row key={series.id} series={series} />
        ))}
      </div>
    </div>
  );
}

/** The row of a video in the list of a series: its number, its thumbnail, its title, the text of its
 * first paragraph and its count of chapters. */
function SeriesItem({ video, at }: { video: Video; at: number }) {
  const { strings } = useShell();
  return (
    <li>
      <PlayLink
        video={video.id}
        className="item grid grid-cols-[1.5rem_minmax(96px,200px)_minmax(0,1fr)] items-center gap-aula-4 rounded-lg p-aula-3 text-page-fg no-underline hover:bg-page-hover max-medium:grid-cols-[1.5rem_96px_minmax(0,1fr)] max-medium:gap-aula-3"
      >
        <span className="number text-right text-row text-page-fg-2 tabular-nums">{`${String(at + 1)}.`}</span>
        <Thumbnail video={video.id} className="rounded-m" />
        <span className="flex min-w-0 flex-col gap-aula-1">
          <span className="title text-reading leading-title font-semibold">{video.title}</span>
          {video.description == null ? null : (
            <span className="description text-row leading-[1.45] text-pretty text-page-fg-2 max-medium:line-clamp-2">
              {video.description}
            </span>
          )}
          <span className="mt-0.5 text-meta text-page-fg-2">
            {counted(strings, strings.library.chaptersCount, video.chapters)}
          </span>
        </span>
      </PlayLink>
    </li>
  );
}

/** The page of a series: a trail to the landing page (none when the root is the series), the
 * thumbnails of its first four videos, its title, its counts, its description and "Play", then the
 * numbered list of its videos and a link to the next series. One column on a phone. */
function SeriesPage({ listing, series }: { listing: Listing; series: Series }) {
  const { strings } = useShell();
  const settles = useSettles();
  const following = nextSeries(listing, series);
  const [first] = series.videos;
  const counts = [
    counted(strings, strings.library.videosCount, series.videos.length),
    counted(strings, strings.library.chaptersCount, chapterCount(series.videos)),
  ].join(" · ");
  return (
    <div
      ref={settles}
      className="series-page mx-auto box-border flex leading-[normal] w-full max-w-[1240px] flex-col gap-aula-6 pt-aula-6 pr-gutter-right pb-10 pl-gutter-left medium:px-10 medium:pt-8 medium:pb-16 wide:col-span-2"
    >
      {listing.root === "library" ? (
        <nav
          aria-label={strings.library.trail}
          className="trail flex items-center gap-aula-2 text-switch text-page-fg-2"
        >
          <Link to="/" className="font-semibold text-accent no-underline hover:underline">
            {listing.title}
          </Link>
          <Chevron right className="size-3.5" />
          <span aria-current="page">{series.title}</span>
        </nav>
      ) : null}
      <div className="flex flex-wrap items-start gap-12 max-medium:gap-aula-6">
        <div className="flex max-w-[360px] flex-[1_1_300px] flex-col gap-aula-4 max-medium:max-w-none">
          <div className="mosaic grid grid-cols-2 gap-0.5 overflow-hidden rounded-lg bg-stage-line">
            {series.videos.slice(0, 4).map((video) => (
              <Thumbnail key={video.id} video={video.id} className="" />
            ))}
          </div>
          <div className="flex flex-col gap-aula-2">
            <h1 className="m-0 text-display leading-tight font-bold">{series.title}</h1>
            <span className="counts text-meta text-page-fg-2">{counts}</span>
            {series.description == null ? null : (
              <p className="mt-aula-1 mb-0 text-body leading-normal">{series.description}</p>
            )}
          </div>
          {first == null ? null : (
            <PlayLink video={first.id} className={`${BUTTON} w-full`}>
              <PlayIcon />
              {strings.library.play}
            </PlayLink>
          )}
        </div>
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-aula-6">
          <ol className="videos -mt-aula-3 flex flex-col gap-aula-1 max-medium:mt-0">
            {series.videos.map((video, at) => (
              <SeriesItem key={video.id} video={video} at={at} />
            ))}
          </ol>
          {following == null ? null : (
            <Link
              to="/$video/"
              params={{ video: following.id }}
              className="next-series flex items-center gap-aula-3 rounded-lg border border-page-line p-aula-4 text-page-fg no-underline hover:bg-page-hover"
            >
              <span className="flex flex-col gap-0.5">
                <span className="text-note font-semibold tracking-caps text-page-fg-2 uppercase">
                  {strings.library.nextSeries}
                </span>
                <span className="text-reading font-semibold">
                  {following.title}{" "}
                  <span className="text-meta font-normal text-page-fg-2">
                    · {counted(strings, strings.library.videosCount, following.videos.length)}
                  </span>
                </span>
              </span>
              <Chevron right className="ml-auto size-5 text-page-fg-2" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

/** The page of the list at the URL: the landing page or the page of a series. */
export function ListPage({ listing, shown }: { listing: Listing; shown: Exclude<Shown, { kind: "video" }> }) {
  return shown.kind === "landing" ? (
    <Landing listing={listing} />
  ) : (
    <SeriesPage key={shown.series.id} listing={listing} series={shown.series} />
  );
}

/** The link "All videos" of the side column: back to the root of the site (the landing page, or
 * the page of a root series). A root video has none. */
export function AllVideos() {
  const shell = useShell();
  const root = useSelector(shell.side, (side) => side.listing?.root);
  if (root == null || root === "video") return null;
  return (
    <div className="flex">
      <Link
        to="/"
        className="all-videos inline-flex min-h-10 items-center gap-1.5 rounded-m pr-aula-3 pl-aula-2 text-switch font-semibold text-accent no-underline hover:bg-page-hover"
      >
        <Chevron right={false} className="size-[18px] stroke-[2.5]" />
        {shell.strings.library.allVideos}
      </Link>
    </div>
  );
}
