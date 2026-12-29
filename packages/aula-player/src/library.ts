// The pages of a site and their order: the root of a site is the page of the project (one row for each
// playlist), a playlist is at `<site>/<playlist>/`, and a video is at `<site>/<video>/`. The number of a
// video is its place in its playlist. Pure functions of the `Listing`: `aula build` and the app read the same.

import type { Listing, SiteListPlaylist, SiteListVideo } from "aula-engine";

/** Every video of `listing`, in order: the order of its playlists, then of their videos. */
export const listedVideos = (listing: Pick<Listing, "playlists">): SiteListVideo[] =>
  listing.playlists.flatMap((playlist) => playlist.videos);

/** What a path of a site shows: the page of the project, the page of a playlist, or a video
 * (the player or another view of it) with its playlist and its place in it (0 first). */
export type Shown =
  | { kind: "landing" }
  | { kind: "playlist"; playlist: SiteListPlaylist }
  | { kind: "video"; video: SiteListVideo; playlist: SiteListPlaylist; index: number };

/** What the path of `id` (a video by its `localId`, or a playlist) shows on the site of `listing` (`id` null: the root), or null when the
 * site has no page there. */
export function shownAt(listing: Listing, id: string | null | undefined): Shown | null | undefined {
  if (id == null) return listing.pages ? { kind: "landing" } : null;
  for (const playlist of listing.playlists) {
    if (listing.pages && playlist.id === id) return { kind: "playlist", playlist };
    const index = playlist.videos.findIndex((video) => video.localId === id);
    const video = playlist.videos[index];
    if (video != null) return { kind: "video", video, playlist, index };
  }
  return null;
}
