// The playlist of a video, and what comes after the video (`VideoPlaylist` of crates/aula-contract, the one rule): the list of a
// static site has them, and a page of aula-cloud sends them to the player in its frame (`aula-playlist` of frame-host.ts). The
// side column (pages/playlist.tsx) and the screen at the end of a video (pages/end-screen.tsx) show them.

import type { AfterVideo, ListedVideo, VideoPlaylist } from "aula-contract";
import type { Listing, SiteListVideo } from "aula-engine";

import { listedVideos, shownAt } from "./library.ts";

/** What comes after a video. */
export type ShownAfter = AfterVideo<ListedVideo>;

/** The playlist of the video `localId` of the static site of `listing`, whose root is `root`. */
export function videoPlaylist(
  listing: Listing,
  root: string,
  localId: string,
): VideoPlaylist<ListedVideo> | null | undefined {
  const shown = shownAt(listing, localId);
  if (shown?.kind !== "video") return null;
  const { playlist, video } = shown;
  const listed = ({ localId: id, title, thumbnail }: SiteListVideo): ListedVideo => {
    const link = new URL(`${id}/`, root).href;
    return { localId: id, title, link, frame: link, still: thumbnail };
  };
  const { after } = video;
  if (after == null) return null;
  const list = { title: playlist.title, videos: playlist.videos.map(listed) };
  if (after.type === "end") return { ...list, after };
  const next = listedVideos(listing).find((one) => one.localId === after.next);
  return next == null ? null : { ...list, after: { ...after, next: listed(next) } };
}
