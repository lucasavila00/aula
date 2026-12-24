// The videos of a listed project for a person with no sign-in, in the lists of aula-ui: no menu, no draft and no comment.
import type { Capabilities } from "@beff/diy";
import { Playlist } from "aula-ui/playlist";
import type { PlaylistPageVideo } from "aula-ui/playlist-page";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { clockOf } from "./clock.ts";
import type { ListedProject, ListedVideo } from "./generated/contract.ts";
import { visitHref } from "./links.ts";
import { PLAYLIST_STRINGS } from "./project.tsx";

/** A video of a listed project, for the lists of aula-ui. */
export const listedVideo = ({
  video,
  title,
  description,
  chapters,
  seconds,
  link,
  still,
}: ListedVideo): PlaylistPageVideo => ({
  id: video,
  title,
  description,
  chapters,
  length: clockOf(seconds),
  href: link,
  still,
});

/** The playlists of a listed project, one row for each. */
export function ListedRows({
  capabilities,
  project: { address, name, kind, series },
  headingLevel,
}: {
  readonly capabilities: Capabilities<CloudInertiaCapability>;
  readonly project: ListedProject;
  /** The heading of the name of a playlist: one level below the name of the project. */
  readonly headingLevel: 2 | 3;
}) {
  return (
    <Playlist
      series={series.map((one, at) => ({
        id: `${address}-${String(at)}`,
        title: kind === "video" ? name : one.title,
        href: one.link,
        videos: one.videos.map(listedVideo),
      }))}
      strings={PLAYLIST_STRINGS}
      showSeriesTitles={kind !== "video"}
      headingLevel={headingLevel}
      onPlay={(video) => visitHref(capabilities, video.href)}
      onSeries={({ href }) => {
        if (href != null) visitHref(capabilities, href);
      }}
    />
  );
}
