// What a site lists (`Listing` of aula-engine), for the tests: a video, a playlist, and a site whose
// root is one playlist (the shape of a project that exports an `AulaPlaylist`) or a library of playlists.

import type { Listing, SiteListPlaylist, SiteListVideo } from "aula-engine";

/** The video `id` titled `title`, with 2 chapters and no description unless given. */
export const video = (
  id: string,
  title: string,
  more?: Partial<Pick<SiteListVideo, "chapters" | "description">> | null | undefined,
): SiteListVideo => ({
  id,
  title,
  description: null,
  chapters: 2,
  thumbnail: `https://site.example/aula-mix/${id}.png`,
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

/** A site whose root is one playlist titled `title` (its id `course`), with `videos`. */
export const playlistListing = (title: string, videos: SiteListVideo[]): Listing => ({
  root: "playlist",
  title,
  description: null,
  playlists: [playlistOf("course", title, videos)],
});

/** A site whose root is a library titled `title`, with `all` its playlists. */
export const library = (title: string, all: SiteListPlaylist[], description?: string | null | undefined): Listing => ({
  root: "library",
  title,
  description,
  playlists: all,
});
