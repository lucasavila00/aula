// The videos of the Pages build: every real video of this repository (projects/). The build makes
// a project zip of each with `aula bundle` (bundle-videos.ts), into public/videos/, with
// videos/index.json, which lists them. The page lists them and opens one as it opens any project zip.

/** One video: the slug of its title (its name in `aula bundle`, and the name of its zip) and the
 * title. */
interface Video {
  slug: string;
  title: string;
}

/** videos/index.json: the videos, in the order of the folder names of projects/. Our own build
 * writes it (bundle-videos.ts), so the page reads it as this type, with no validation. */
export interface VideoList {
  videos: Video[];
}

/** The URL of the list of the videos, relative to the page. */
export const VIDEO_LIST = "videos/index.json";

/** The URL of a video's zip, relative to the page. */
export const videoZip = (slug: string): string => `videos/${slug}.zip`;
