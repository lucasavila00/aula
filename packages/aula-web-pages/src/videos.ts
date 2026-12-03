// The videos of the Pages build: every real video of this repository (projects/). The build makes
// a project zip of each with `aula bundle` (bundle-videos.ts), into public/videos/, with
// videos/index.json, which lists them. The page lists them and opens one as it opens any project zip.

/** One video: its name (the name of its folder in projects/ without the order prefix, and the
 * name of its zip), its title and the heading of its section. */
interface Video {
  name: string;
  title: string;
  section?: string;
}

/** videos/index.json: the videos, in the order of the playlist of projects/. Our own build
 * writes it (bundle-videos.ts), so the page reads it as this type, with no validation. */
export interface VideoList {
  videos: Video[];
}

/** The URL of the list of the videos, relative to the page. */
export const VIDEO_LIST = "videos/index.json";

/** The URL of a video's zip, relative to the page. */
export const videoZip = (name: string): string => `videos/${name}.zip`;
