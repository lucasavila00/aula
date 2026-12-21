// Level 3 of the home page: a playlist is a row of its project, with its name and its count on the
// left and its videos on the right. On a phone, the name is above the videos. The cards are the
// shared `Playlist` of aula-ui, which scrolls sideways.
import { plural } from "aula-cloud-core";
import { Playlist, type PlaylistStrings } from "aula-ui/playlist";

import type { PlaylistData } from "./data.ts";

const STRINGS: PlaylistStrings = {
  play: "Play",
  playFirst: "Play the first video",
  seeSeries: "See the playlist",
  nextSeries: "Next playlist",
  moreVideos: (playlist) => `More videos of ${playlist}`,
  seriesCount: (count) => plural(count, "playlist", "playlists"),
  videosCount: (count) => plural(count, "video", "videos"),
  chaptersCount: (count) => plural(count, "chapter", "chapters"),
};

/** The cards of the row are smaller than on the page of a project: 240 px wide, with a title of
 * 14 px in two lines at most, and the arrow at the middle of the still. A light still has no
 * dark edge. In the app these are a size of `Playlist`. */
const SMALL_CARDS =
  "[&_li]:w-60 [&_.title]:line-clamp-2 [&_.title]:text-[14px] [&_.title]:font-medium [&_.more]:top-[50px] [&_.thumbnail]:bg-transparent";

export function PlaylistRow({ id, name, videos }: PlaylistData) {
  return (
    <section
      aria-labelledby={`playlist-${id}`}
      className="grid grid-cols-[208px_minmax(0,1fr)] gap-x-8 border-t border-kumo-interact py-6 pl-6 upto900:grid-cols-1 upto900:gap-y-3 upto640:py-4 upto640:pl-4"
    >
      <div className="flex flex-col gap-1 upto900:flex-row upto900:flex-wrap upto900:items-baseline upto900:gap-x-3 upto900:pr-4">
        <h3 id={`playlist-${id}`} className="m-0 text-[17px] leading-6 font-semibold text-kumo-default">
          {name}
        </h3>
        <p className="m-0 text-kumo-subtle">{plural(videos.length, "video", "videos")}</p>
      </div>
      <Playlist
        series={[{ id, title: name, videos }]}
        strings={STRINGS}
        showSeriesTitles={false}
        className={SMALL_CARDS}
      />
    </section>
  );
}
