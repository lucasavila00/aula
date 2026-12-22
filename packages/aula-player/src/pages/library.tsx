// The pages of the list: the landing page of a library (its title, its description, a
// "Play the first video" button, and one row for each series) and the page of a series (the
// thumbnails of its first four videos, its title, its counts, its description, "Play", then the
// numbered list of its videos and a link to the next series). They are routes of the app, as the
// article is: the player is hidden there (`main` has `data-view="list"`), and no video builds
// until the viewer picks one. What a path shows comes from the list of the site (`shownAt` of
// src/library.ts), because a series and a video share the one namespace of `<site>/<id>/`.
//
// The row and the cards are the shared playlist of aula-ui (#2155): the same look as the web app
// of aula-cloud. The player gives it the links of its routes and paints each thumbnail with its
// build and render task (stills.ts). A plain click on a card plays the video there; a click with a
// key or another button is the browser's. A row scrolls sideways only when its series has more
// videos than fit: then a round arrow on its edge moves it. A phone has no arrow: the row moves
// with the finger.

import { Link, useMatches, useNavigate, useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { useRef, useState } from "react";

import type { Listing, Series, Video } from "aula-engine";
import { Icon } from "aula-ui/icon";
import {
  PLAY_BUTTON,
  PlayLink,
  Playlist,
  Thumbnail,
  type PlaylistSeries,
  type PlaylistStrings,
  type PlaylistVideo,
} from "aula-ui/playlist";

import { chapterCount, listedVideos, nextSeries, type Shown, shownAt } from "../library.ts";
import { fill, plural, type UiStrings } from "../ui-catalog/index.ts";

import { PAGE_FOCUS } from "../focus.ts";
import type { Shell } from "../shell.ts";
import type { ThumbnailAsk, ThumbnailImage } from "../stills.ts";
import type { ViewData } from "./router.tsx";

/** A plural string of the list with its count: "3 videos". */
function counted(strings: UiStrings, forms: UiStrings["library"]["videosCount"], count: number): string {
  return fill(plural(forms, count, strings.language), { count });
}

/** The strings of the playlist, from the catalog of the page in its language. */
function playlistStrings(strings: UiStrings): PlaylistStrings {
  const count =
    (forms: UiStrings["library"]["videosCount"]) =>
    (value: number): string =>
      counted(strings, forms, value);
  return {
    play: strings.library.play,
    playFirst: strings.library.playFirst,
    seeSeries: strings.library.seeSeries,
    nextSeries: strings.library.nextSeries,
    previousVideos: (series) => fill(strings.library.previousVideos, { series }),
    moreVideos: (series) => fill(strings.library.moreVideos, { series }),
    seriesCount: count(strings.library.seriesCount),
    videosCount: count(strings.library.videosCount),
    chaptersCount: count(strings.library.chaptersCount),
  };
}

/** The series of the list as the shared playlist takes them, with the link of each series and
 * video. */
function playlistSeries(series: readonly Series[], href: (video: string) => string): PlaylistSeries[] {
  return series.map((one) => ({
    id: one.id,
    title: one.title,
    href: href(one.id),
    videos: one.videos.map((video): PlaylistVideo => ({
      id: video.id,
      title: video.title,
      chapters: video.chapters,
      href: href(video.id),
    })),
  }));
}

/** The page of the list at the URL (the landing page or the page of a series) with the list of
 * the site, or null: the URL shows a video, or the list is not there yet. */
export function useListPage(
  shell: Pick<Shell, "side">,
): { listing: Listing; shown: Exclude<Shown, { kind: "video" }> } | null | undefined {
  const listing = useSelector(shell.side, (side) => side.listing);
  const leaf = useMatches({ select: (matches) => matches.at(-1) });
  if (listing == null || leaf == null) return null;
  const data: ViewData | null | undefined = leaf.loaderData;
  if (data?.view !== "video") return null;
  const params: Partial<Record<string, string>> = leaf.params;
  const shown = shownAt(listing, params["video"]);
  return shown == null || shown.kind === "video" ? null : { listing, shown };
}

/** The thumbnail of the video `video`: a 16:9 box of the colour of the player box. It
 * asks for its picture when it comes less than one screen from the view, and when it goes away it
 * leaves the queue, or drops its picture (stills.ts closes the bitmap); it asks again when it comes
 * back. An error shows its text. */
function PaintedThumbnail({
  shell,
  video,
  className,
}: {
  shell: Pick<Shell, "stills">;
  video: string;
  className: string;
}) {
  const stills = shell.stills();
  const revision = useSelector(stills.revision, (now) => now);
  const [shown, setShown] = useState<{ key: string; image: ThumbnailImage } | null | undefined>(null);
  const key = JSON.stringify([revision, video]);
  const image = shown?.key === key ? shown.image : undefined;
  // The React Compiler keeps the same callback while the video and the files stay: a picture that
  // shows does not start the observer again.
  const watched = (box: HTMLElement | null | undefined): (() => void) => {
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
  };
  return (
    <Thumbnail video={video} className={className} boxRef={watched}>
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
    </Thumbnail>
  );
}

/** Draws the bitmap `picture` of a thumbnail on its canvas: the bitmap stays, for the next box. */
const drawn =
  (picture: ImageBitmap) =>
  (canvas: HTMLCanvasElement | null | undefined): void => {
    canvas?.getContext("2d")?.drawImage(picture, 0, 0);
  };

/** A plain ref callback (#1554) that ends the loading splash when the page of the list shows. */
function useSettles(shell: Pick<Shell, "splash">): (element: HTMLElement | null | undefined) => void {
  const attached = useRef<HTMLElement>(null);
  return (element) => {
    if (element == null || attached.current === element) return;
    attached.current = element;
    shell.splash.settled();
  };
}

/** The landing page of a library: its title, its description, "Play the first video" with the
 * counts, then a row for each series. */
function Landing({ shell, listing }: { shell: Pick<Shell, ListPageShell>; listing: Listing }) {
  const settles = useSettles(shell);
  const router = useRouter();
  const navigate = useNavigate();
  const href = (video: string): string => router.buildLocation({ to: "/$video/", params: { video } }).href;
  const videos = listedVideos(listing);
  const first = videos[0];
  const counts = [
    counted(shell.strings, shell.strings.library.seriesCount, listing.series.length),
    counted(shell.strings, shell.strings.library.videosCount, videos.length),
  ].join(" · ");
  return (
    <div
      ref={settles}
      className={`landing mx-auto box-border flex leading-[normal] w-full max-w-[1360px] flex-col gap-9 pt-aula-6 pr-gutter-right pb-10 pl-gutter-left medium:gap-11 medium:px-10 medium:pt-12 medium:pb-16 wide:col-span-2 ${PAGE_FOCUS}`}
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
            <PlayLink
              video={first.id}
              href={href(first.id)}
              onActivate={() => {
                shell.playback.choose(first.id);
              }}
              className={PLAY_BUTTON}
            >
              <Icon name="play" className="size-5" />
              {shell.strings.library.playFirst}
            </PlayLink>
          )}
          <span className="counts text-meta text-page-fg-2">{counts}</span>
        </div>
      </header>
      <Playlist
        series={playlistSeries(listing.series, href)}
        strings={playlistStrings(shell.strings)}
        onPlay={(video) => {
          shell.playback.choose(video.id);
        }}
        onSeries={(series) => {
          void navigate({ to: "/$video/", params: { video: series.id } });
        }}
        renderThumbnail={(video, className) => (
          <PaintedThumbnail shell={shell} video={video.id} className={className} />
        )}
      />
    </div>
  );
}

/** The row of a video in the list of a series: its number, its thumbnail, its title, the text of its
 * first paragraph and its count of chapters. */
function SeriesItem({
  shell,
  video,
  at,
  href,
}: {
  shell: Pick<Shell, "strings" | "playback" | "stills">;
  video: Video;
  at: number;
  href: string;
}) {
  return (
    <li>
      <PlayLink
        video={video.id}
        href={href}
        onActivate={() => {
          shell.playback.choose(video.id);
        }}
        className="item grid grid-cols-[1.5rem_minmax(96px,200px)_minmax(0,1fr)] items-center gap-aula-4 rounded-lg p-aula-3 text-page-fg no-underline hover:bg-page-hover max-medium:grid-cols-[1.5rem_96px_minmax(0,1fr)] max-medium:gap-aula-3"
      >
        <span className="number text-right text-row text-page-fg-2 tabular-nums">{`${String(at + 1)}.`}</span>
        <PaintedThumbnail shell={shell} video={video.id} className="rounded-m" />
        <span className="flex min-w-0 flex-col gap-aula-1">
          <span className="title text-reading leading-title font-semibold">{video.title}</span>
          {video.description == null ? null : (
            <span className="description text-row leading-[1.45] text-pretty text-page-fg-2 max-medium:line-clamp-2">
              {video.description}
            </span>
          )}
          <span className="mt-0.5 text-meta text-page-fg-2">
            {counted(shell.strings, shell.strings.library.chaptersCount, video.chapters)}
          </span>
        </span>
      </PlayLink>
    </li>
  );
}

/** The page of a series: a trail to the landing page (none when the root is the series), the
 * thumbnails of its first four videos, its title, its counts, its description and "Play", then the
 * numbered list of its videos and a link to the next series. One column on a phone. */
function SeriesPage({
  shell,
  listing,
  series,
}: {
  shell: Pick<Shell, ListPageShell>;
  listing: Listing;
  series: Series;
}) {
  const settles = useSettles(shell);
  const router = useRouter();
  const href = (video: string): string => router.buildLocation({ to: "/$video/", params: { video } }).href;
  const following = nextSeries(listing, series);
  const [first] = series.videos;
  const counts = [
    counted(shell.strings, shell.strings.library.videosCount, series.videos.length),
    counted(shell.strings, shell.strings.library.chaptersCount, chapterCount(series.videos)),
  ].join(" · ");
  return (
    <div
      ref={settles}
      className={`series-page mx-auto box-border flex leading-[normal] w-full max-w-[1240px] flex-col gap-aula-6 pt-aula-6 pr-gutter-right pb-10 pl-gutter-left medium:px-10 medium:pt-8 medium:pb-16 wide:col-span-2 ${PAGE_FOCUS}`}
    >
      {listing.root === "library" ? (
        <nav
          aria-label={shell.strings.library.trail}
          className="trail flex items-center gap-aula-2 text-switch text-page-fg-2"
        >
          <Link to="/" className="font-semibold text-accent no-underline hover:underline">
            {listing.title}
          </Link>
          <Icon name="caret-right" className="size-3.5" />
          <span aria-current="page">{series.title}</span>
        </nav>
      ) : null}
      <div className="flex flex-wrap items-start gap-12 max-medium:gap-aula-6">
        <div className="flex max-w-[360px] flex-[1_1_300px] flex-col gap-aula-4 max-medium:max-w-none">
          <div className="mosaic grid grid-cols-2 gap-0.5 overflow-hidden rounded-lg bg-stage-line">
            {series.videos.slice(0, 4).map((video) => (
              <PaintedThumbnail key={video.id} shell={shell} video={video.id} className="" />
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
            <PlayLink
              video={first.id}
              href={href(first.id)}
              onActivate={() => {
                shell.playback.choose(first.id);
              }}
              className={`${PLAY_BUTTON} w-full`}
            >
              <Icon name="play" className="size-5" />
              {shell.strings.library.play}
            </PlayLink>
          )}
        </div>
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-aula-6">
          <ol className="videos -mt-aula-3 flex flex-col gap-aula-1 max-medium:mt-0">
            {series.videos.map((video, at) => (
              <SeriesItem key={video.id} shell={shell} video={video} at={at} href={href(video.id)} />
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
                  {shell.strings.library.nextSeries}
                </span>
                <span className="text-reading font-semibold">
                  {following.title}{" "}
                  <span className="text-meta font-normal text-page-fg-2">
                    · {counted(shell.strings, shell.strings.library.videosCount, following.videos.length)}
                  </span>
                </span>
              </span>
              <Icon name="caret-right" className="ml-auto size-5 text-page-fg-2" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

/** What the page of the list uses. */
export type ListPageShell = "strings" | "playback" | "stills" | "splash";

/** The page of the list at the URL: the landing page or the page of a series. */
export function ListPage({
  shell,
  listing,
  shown,
}: {
  shell: Pick<Shell, ListPageShell>;
  listing: Listing;
  shown: Exclude<Shown, { kind: "video" }>;
}) {
  return shown.kind === "landing" ? (
    <Landing shell={shell} listing={listing} />
  ) : (
    <SeriesPage key={shown.series.id} shell={shell} listing={listing} series={shown.series} />
  );
}

/** The link "All videos" of the side column: back to the root of the site (the landing page, or
 * the page of a root series). A root video has none. */
export function AllVideos({ shell }: { shell: Pick<Shell, "side" | "strings"> }) {
  const root = useSelector(shell.side, (side) => side.listing?.root);
  if (root == null || root === "video") return null;
  return (
    <div className="flex">
      <Link
        to="/"
        className="all-videos inline-flex min-h-10 items-center gap-1.5 rounded-m pr-aula-3 pl-aula-2 text-switch font-semibold text-accent no-underline hover:bg-page-hover"
      >
        <Icon name="caret-left" className="size-[18px]" />
        {shell.strings.library.allVideos}
      </Link>
    </div>
  );
}
