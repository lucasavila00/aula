// What a site lists (`Listing` of aula-engine), for the tests: a video, a playlist, and a site whose
// root is one playlist (the shape of a repository that exports an `AulaPlaylist`) or a library of playlists.

import type { Listing, Playlist, Video } from "aula-engine";

/** The video `id` titled `title`, with 2 chapters and no description unless given. */
export const video = (
  id: string,
  title: string,
  more?: Partial<Pick<Video, "chapters" | "description">> | null | undefined,
): Video => ({
  id,
  title,
  description: null,
  chapters: 2,
  bundle: `${id}/`,
  manifest: "aula-bundle-0a1b2c3d.json",
  ...more,
});

/** The playlist `id` titled `title`, with `videos`. */
export const playlist = (
  id: string,
  title: string,
  videos: Video[],
  description?: string | null | undefined,
): Playlist => ({
  id,
  title,
  description,
  videos,
});

/** A site whose root is one playlist titled `title` (its id `course`), with `videos`. */
export const playlistListing = (title: string, videos: Video[]): Listing => ({
  root: "playlist",
  title,
  description: null,
  playlists: [playlist("course", title, videos)],
});

/** A site whose root is a library titled `title`, with `all` its playlists. */
export const library = (title: string, all: Playlist[], description?: string | null | undefined): Listing => ({
  root: "library",
  title,
  description,
  playlists: all,
});
