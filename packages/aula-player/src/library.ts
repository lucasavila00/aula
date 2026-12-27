// The pages of a site and their order: the root of a site is a library (the landing page,
// one row for each playlist), a playlist (its page) or a video (its player). A library has a page for
// each playlist at `<site>/<playlist>/`. A video is at `<site>/<video>/` in each project. The number of a
// video is its place in its playlist. Pure functions of the `Listing`: `aula build` and the app read the same.

import type { Listing, SiteListPlaylist, SiteListVideo } from "aula-engine";

/** Every video of `listing`, in order: the order of its playlists, then of their videos. */
export const listedVideos = (listing: Pick<Listing, "playlists">): SiteListVideo[] =>
  listing.playlists.flatMap((playlist) => playlist.videos);

/** What a path of a site shows: the landing page of a library, the page of a playlist, or a video
 * (the player or another view of it) with its playlist and its place in it (0 first). */
export type Shown =
  | { kind: "landing" }
  | { kind: "playlist"; playlist: SiteListPlaylist }
  | { kind: "video"; video: SiteListVideo; playlist: SiteListPlaylist; index: number };

/** What the path of `id` shows on the site of `listing` (`id` null: the root), or null when the
 * site has no page there. */
export function shownAt(listing: Listing, id: string | null | undefined): Shown | null | undefined {
  if (id == null) {
    const [first] = listing.playlists;
    if (listing.root === "library") return { kind: "landing" };
    if (first == null) return null;
    if (listing.root === "playlist") return { kind: "playlist", playlist: first };
    const [video] = first.videos;
    return video == null ? null : { kind: "video", video, playlist: first, index: 0 };
  }
  for (const playlist of listing.playlists) {
    if (listing.root === "library" && playlist.id === id) return { kind: "playlist", playlist };
    const index = playlist.videos.findIndex((video) => video.id === id);
    const video = playlist.videos[index];
    if (video != null) return { kind: "video", video, playlist, index };
  }
  return null;
}
