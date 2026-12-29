// What a site lists (`Listing` of aula-engine), for the tests: a video, a playlist, and a site of one
// playlist or of more.

import type { Listing, SiteListPlaylist, SiteListVideo } from "aula-engine";

/** The video `localId` titled `title`, with 2 chapters and no description unless given. */
export const video = (
  localId: string,
  title: string,
  more?: Partial<Pick<SiteListVideo, "chapters" | "description">> | null | undefined,
): SiteListVideo => ({
  localId,
  title,
  description: null,
  chapters: 2,
  thumbnail: `https://site.example/aula-mix/${localId}.png`,
  ...more,
});

/** The playlist `id` titled `title`, with `videos`. */
export const playlistOf = (
  id: string,
  title: string,
  videos: SiteListVideo[],
  description?: string | null | undefined,
): SiteListPlaylist => ({
  id,
  title,
  description,
  videos,
});

/** A site of one playlist, both titled `title` (the id of the playlist is `course`), with `videos`. */
export const playlistListing = (title: string, videos: SiteListVideo[]): Listing => ({
  title,
  description: null,
  playlists: [playlistOf("course", title, videos)],
  pages: true,
});

/** A site titled `title`, with `all` its playlists. */
export const library = (title: string, all: SiteListPlaylist[], description?: string | null | undefined): Listing => ({
  title,
  description,
  playlists: all,
  pages: true,
});
