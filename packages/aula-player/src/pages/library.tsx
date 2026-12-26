// The pages of the list: the page of all videos of a library (its title, its description, a
// "Play the first video" button, and one row for each playlist) and the page of a playlist (its title,
// its description and "Play", then the numbered list of its videos). They
// are routes of the app, as the article is: the player is hidden there (`main` has `data-view="list"`),
// and no video loads until the viewer picks one. What a path shows comes from the list of the site
// (`shownAt` of src/library.ts), because a playlist and a video share the one
// namespace of `<site>/<id>/`.
//
// The head, the box and the rows are the components of aula-ui (#2155): the same look as the web app
// of aula-cloud. The player gives them the links of its routes and paints each thumbnail with its
// paint worker (stills.ts). A plain click on a video plays it there; a click with a
// key or another button is the browser's. A row scrolls sideways only when its playlist has more
// videos than fit: then an arrow on its edge moves it. A phone has no arrow: the row moves
// with the finger.

import { LayerCard } from "@cloudflare/kumo";
import { useMatches, useNavigate, useRouter } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { useRef, useState } from "react";

import type { Listing, Playlist, Video } from "aula-engine";
import { type PlaylistRow, Playlists, type PlaylistStrings, Thumbnail } from "aula-ui/playlist";
import { ListHead, PlaylistPage, type PlaylistPageVideo } from "aula-ui/playlist-page";

import { listedVideos, type Shown, shownAt } from "../library.ts";
import { fill, plural, type UiStrings } from "../ui-catalog/index.ts";

import { watchDeviceSize } from "../device-size.ts";
import { PAGE_PART } from "../focus.ts";
import { LIST } from "../layout.ts";
import type { StillSize } from "../render/still.ts";
import type { Shell } from "../shell.ts";
import type { ThumbnailAsk } from "../stills.ts";
import { UpLink } from "./up-link.tsx";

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
    previousVideos: (playlist) => fill(strings.library.previousVideos, { playlist }),
    moreVideos: (playlist) => fill(strings.library.moreVideos, { playlist }),
    videosCount: count(strings.library.videosCount),
    chaptersCount: count(strings.library.chaptersCount),
  };
}

/** A video of the list as the shared playlist takes it, with its link. */
const playlistVideo = (video: Video, href: (video: string) => string): PlaylistPageVideo => ({
  id: video.id,
  title: video.title,
  description: video.description,
  chapters: video.chapters,
  href: href(video.id),
});

/** The playlists of the list as the shared component takes them, with the link of each playlist and
 * video. */
function playlistRows(playlists: readonly Playlist[], href: (video: string) => string): PlaylistRow[] {
  return playlists.map((one) => ({
    id: one.id,
    title: one.title,
    href: href(one.id),
    videos: one.videos.map((video) => playlistVideo(video, href)),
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
  if (leaf.loaderData !== "video") return null;
  const params: Partial<Record<string, string>> = leaf.params;
  const shown = shownAt(listing, params["video"]);
  return shown == null || shown.kind === "video" ? null : { listing, shown };
}

/** The thumbnail of the video `video`: a 16:9 box of the colour of the player box. It
 * asks for its picture, at its size in device pixels, when it comes less than one screen from the view, and when it goes
 * away it leaves the queue, or drops its picture (stills.ts closes the bitmap); it asks again when it comes
 * back. When its size changes, it keeps its picture until the one of the new size comes. */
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
  const [shown, setShown] = useState<{ video: string; image: ImageBitmap } | null | undefined>(null);
  const image = shown?.video === video ? shown.image : undefined;
  // The React Compiler keeps the same callback while the video stays: a picture that
  // shows does not start the observer again.
  const watched = (box: HTMLElement | null | undefined): (() => void) => {
    const view = box?.ownerDocument.defaultView;
    if (box == null || view == null) return () => undefined;
    let near = false;
    let size: StillSize = { width: 0, height: 0 };
    /** The last ask, with its size, and the ask whose picture shows. */
    let last: (ThumbnailAsk & { size: StillSize }) | null | undefined = null;
    let drawnAsk: ThumbnailAsk | null | undefined = null;
    const leave = (): void => {
      last?.leave();
      drawnAsk?.leave();
      last = null;
      drawnAsk = null;
    };
    const update = (): void => {
      if (!near || size.width === 0 || size.height === 0) {
        if (last == null) return;
        leave();
        setShown(null);
        return;
      }
      if (last?.size.width === size.width && last.size.height === size.height) return;
      if (last !== drawnAsk) last?.leave();
      const asked = { ...stills.thumbnail(video, size), size };
      last = asked;
      void asked.image.then((painted) => {
        if (last !== asked) return;
        setShown({ video, image: painted });
        drawnAsk?.leave();
        drawnAsk = asked;
      });
    };
    const observer = new view.IntersectionObserver(
      ([entry]) => {
        near = entry?.isIntersecting === true;
        update();
      },
      { rootMargin: "100%" },
    );
    observer.observe(box);
    const stop = watchDeviceSize(box, view, (now) => {
      size = now;
      update();
    });
    return () => {
      observer.disconnect();
      stop();
      leave();
    };
  };
  return (
    <Thumbnail video={video} className={className} boxRef={watched}>
      {image != null ? (
        <canvas ref={drawn(image)} width={image.width} height={image.height} className="block size-full" />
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
const COLUMN = `${LIST} ${PAGE_PART}`;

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
      <ListHead
        title={listing.title}
        description={listing.description}
        stacked
        counts={[
          counted(shell.strings, library.playlistsCount, listing.playlists.length),
          counted(shell.strings, library.videosCount, videos.length),
        ]}
        video={videos[0] == null ? null : playlistVideo(videos[0], href)}
        play={library.playFirst}
        onPlay={(video) => {
          shell.playback.choose(video.id);
        }}
      />
      <LayerCard>
        <Playlists
          playlists={playlistRows(listing.playlists, href)}
          strings={playlistStrings(shell.strings)}
          onPlay={(video) => {
            shell.playback.choose(video.id);
          }}
          onPlaylist={(playlist) => {
            void navigate({ to: "/$video/", params: { video: playlist.id } });
          }}
          renderThumbnail={(video, className) => (
            <PaintedThumbnail shell={shell} video={video.id} className={className} />
          )}
        />
      </LayerCard>
    </div>
  );
}

/** The page of a playlist: the link up to all videos (none when the root is the playlist), its title,
 * its counts, its description and "Play", then the numbered list of its videos. */
function PageOfPlaylist({
  shell,
  listing,
  playlist,
}: {
  shell: Pick<Shell, ListPageShell>;
  listing: Listing;
  playlist: Playlist;
}) {
  const settles = useSettles(shell);
  const router = useRouter();
  const href = (video: string): string => router.buildLocation({ to: "/$video/", params: { video } }).href;
  return (
    <div ref={settles} className={`playlist-page ${COLUMN}`}>
      <PlaylistPage
        up={listing.root === "library" ? <UpLink to="/">{shell.strings.library.allVideos}</UpLink> : null}
        title={playlist.title}
        description={playlist.description}
        videos={playlist.videos.map((video) => playlistVideo(video, href))}
        strings={{ ...playlistStrings(shell.strings), play: shell.strings.library.play }}
        onPlay={(video) => {
          shell.playback.choose(video.id);
        }}
        renderThumbnail={(video, className) => (
          <PaintedThumbnail shell={shell} video={video.id} className={className} />
        )}
      />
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
    <PageOfPlaylist key={shown.playlist.id} shell={shell} listing={listing} playlist={shown.playlist} />
  );
}
