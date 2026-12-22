// The pages of the list: the page of all videos of a library (its title, its description, a
// "Play the first video" button, and one row for each playlist) and the page of a playlist (its title,
// its description, "Play", then the numbered list of its videos and a link to the next playlist). They
// are routes of the app, as the article is: the player is hidden there (`main` has `data-view="list"`),
// and no video builds until the viewer picks one. What a path shows comes from the list of the site
// (`shownAt` of src/library.ts), because a playlist (a series of the site) and a video share the one
// namespace of `<site>/<id>/`.
//
// The head, the box and the rows are the components of aula-ui (#2155): the same look as the web app
// of aula-cloud. The player gives them the links of its routes and paints each thumbnail with its
// build and render task (stills.ts). A plain click on a video plays it there; a click with a
// key or another button is the browser's. A row scrolls sideways only when its playlist has more
// videos than fit: then an arrow on its edge moves it. A phone has no arrow: the row moves
// with the finger.

import { LinkButton } from "@cloudflare/kumo";
import { useMatches, useNavigate, useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { type ReactNode, useRef, useState } from "react";

import type { Listing, Series, Video } from "aula-engine";
import { Icon } from "aula-ui/icon";
import { PageHeader } from "aula-ui/page-header";
import {
  onPlainClick,
  PlayLink,
  Playlist,
  Thumbnail,
  type PlaylistSeries,
  type PlaylistStrings,
  type PlaylistVideo,
} from "aula-ui/playlist";
import { SURFACE } from "aula-ui/surface";

import { chapterCount, listedVideos, nextSeries, type Shown, shownAt } from "../library.ts";
import { fill, plural, type UiStrings } from "../ui-catalog/index.ts";

import { PAGE_PART } from "../focus.ts";
import type { Shell } from "../shell.ts";
import type { ThumbnailAsk, ThumbnailImage } from "../stills.ts";
import type { ViewData } from "./router.tsx";
import { RouteButton, UpLink } from "./up-link.tsx";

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
    previousVideos: (series) => fill(strings.library.previousVideos, { series }),
    moreVideos: (series) => fill(strings.library.moreVideos, { series }),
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

/** The page of the list at the URL (the page of all videos or the page of a playlist) with the list of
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

/** The column of a page of the list. */
const COLUMN = `mx-auto box-border flex w-full max-w-[1360px] flex-col gap-6 pr-side-right-10 pl-side-left-10 pt-8 pb-16 wide:col-span-2 upto640:gap-4 upto640:px-4 upto640:pt-5 ${PAGE_PART}`;

/** The head of a page of the list: its title, its description, its counts, and the button `play`. */
function Head({
  title,
  description,
  counts,
  stacked,
  play,
}: {
  title: string;
  description: string | null | undefined;
  counts: readonly string[];
  /** On a phone, the button is below the title. */
  stacked?: boolean | null | undefined;
  play: ReactNode;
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
      {play}
    </PageHeader>
  );
}

/** The primary button of a page of the list: it plays `video`. None on a page with no video. */
function Play({
  shell,
  video,
  href,
  children,
}: {
  shell: Pick<Shell, "playback">;
  video: Video | null | undefined;
  href: (video: string) => string;
  children: ReactNode;
}) {
  if (video == null) return null;
  return (
    <LinkButton
      variant="primary"
      size="lg"
      className="play-first"
      data-id={video.id}
      href={href(video.id)}
      onClick={onPlainClick(() => {
        shell.playback.choose(video.id);
      })}
    >
      {children}
    </LinkButton>
  );
}

/** The page of all videos of a library. */
function Landing({ shell, listing }: { shell: Pick<Shell, ListPageShell>; listing: Listing }) {
  const settles = useSettles(shell);
  const router = useRouter();
  const navigate = useNavigate();
  const href = (video: string): string => router.buildLocation({ to: "/$video/", params: { video } }).href;
  const videos = listedVideos(listing);
  const { library } = shell.strings;
  return (
    <div ref={settles} className={`landing ${COLUMN}`}>
      <Head
        title={listing.title}
        description={listing.description}
        stacked
        counts={[
          counted(shell.strings, library.playlistsCount, listing.series.length),
          counted(shell.strings, library.videosCount, videos.length),
        ]}
        play={
          <Play shell={shell} video={videos[0]} href={href}>
            {library.playFirst}
          </Play>
        }
      />
      <div className={`overflow-hidden rounded-xl ${SURFACE}`}>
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
    </div>
  );
}

/** The row of a video in the page of its playlist: its thumbnail, its number and its title, the text of
 * its first paragraph and its count of chapters. */
function PlaylistItem({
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
    <li className="border-t border-kumo-interact first:border-t-0">
      <PlayLink
        video={video.id}
        href={href}
        onActivate={() => {
          shell.playback.choose(video.id);
        }}
        className="item flex w-full items-start gap-4 p-6 text-inherit no-underline hover:bg-kumo-tint focus-visible:-outline-offset-2 upto640:gap-3 upto640:p-4"
      >
        <PaintedThumbnail shell={shell} video={video.id} className="w-[208px] flex-none rounded-lg upto640:w-[120px]" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="title text-[17px] leading-6 font-semibold wrap-anywhere upto640:text-[14px] upto640:leading-5">
            {`${String(at + 1)}. ${video.title}`}
          </span>
          {video.description == null ? null : (
            <span className="description line-clamp-3 max-w-[66ch] text-pretty text-kumo-subtle upto640:hidden">
              {video.description}
            </span>
          )}
          <span className="text-kumo-subtle">
            {counted(shell.strings, shell.strings.library.chaptersCount, video.chapters)}
          </span>
        </span>
      </PlayLink>
    </li>
  );
}

/** The page of a playlist: the link up to all videos (none when the root is the playlist), its title,
 * its counts, its description and "Play", then the numbered list of its videos and a link to the next
 * playlist. */
function PlaylistPage({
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
  const { library } = shell.strings;
  return (
    <div ref={settles} className={`playlist-page ${COLUMN}`}>
      {listing.root === "library" ? <UpLink to="/">{library.allVideos}</UpLink> : null}
      <Head
        title={series.title}
        description={series.description}
        counts={[
          counted(shell.strings, library.videosCount, series.videos.length),
          counted(shell.strings, library.chaptersCount, chapterCount(series.videos)),
        ]}
        play={
          <Play shell={shell} video={series.videos[0]} href={href}>
            {library.play}
          </Play>
        }
      />
      <ol className={`videos m-0 list-none overflow-hidden rounded-xl p-0 ${SURFACE}`}>
        {series.videos.map((video, at) => (
          <PlaylistItem key={video.id} shell={shell} video={video} at={at} href={href(video.id)} />
        ))}
      </ol>
      {following == null ? null : (
        <RouteButton
          to="/$video/"
          params={{ video: following.id }}
          variant="secondary"
          size="lg"
          className="next-playlist max-w-full self-end"
        >
          <span className="truncate">{fill(library.nextPlaylist, { title: following.title })}</span>
          <Icon name="caret-right" className="size-4 flex-none" />
        </RouteButton>
      )}
    </div>
  );
}

/** What the page of the list uses. */
export type ListPageShell = "strings" | "playback" | "stills" | "splash";

/** The page of the list at the URL: the page of all videos or the page of a playlist. */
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
    <PlaylistPage key={shown.series.id} shell={shell} listing={listing} series={shown.series} />
  );
}
