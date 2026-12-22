// The two pages of the list: all videos, and one playlist. They have the titles, the white surface
// and the grey page of the home page of aula-cloud.
import { Button } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import { Playlist, type PlaylistStrings, Thumbnail } from "aula-ui/playlist";

import { PageHeader } from "../../../../aula-cloud-client/src/page-header.tsx";
import { SURFACE } from "../../../../aula-cloud-client/src/surface.ts";
import { fill } from "../../../../aula-player/src/ui-catalog/index.ts";
import { chapterCount, counted, type MockPlaylist, type MockVideo, PLAYLISTS, STRINGS, WORDS } from "./data.ts";
import { COLUMN, FOCUS, PAGE } from "./look.ts";
import { UpButton } from "./up-button.tsx";

const PLAYLIST: PlaylistStrings = {
  play: STRINGS.library.play,
  playFirst: STRINGS.library.playFirst,
  seeSeries: "",
  nextSeries: WORDS.nextPlaylist,
  moreVideos: (series) => fill(STRINGS.library.moreVideos, { series }),
  seriesCount: (count) => counted(WORDS.playlists, count),
  videosCount: (count) => counted(STRINGS.library.videosCount, count),
  chaptersCount: (count) => counted(STRINGS.library.chaptersCount, count),
};

const LINK = "cursor-pointer border-0 bg-transparent p-0 text-left text-inherit hover:underline";

export function AllVideosPage({
  title,
  onPlay,
  onPlaylist,
}: {
  readonly title: string;
  readonly onPlay: (playlist: MockPlaylist, video: MockVideo) => void;
  readonly onPlaylist: (playlist: MockPlaylist) => void;
}) {
  const videos = PLAYLISTS.flatMap((one) => one.videos);
  const [playlist] = PLAYLISTS;
  const first = playlist?.videos[0];
  const play = (
    <Button
      variant="primary"
      size="lg"
      onClick={() => {
        if (playlist != null && first != null) onPlay(playlist, first);
      }}
    >
      {STRINGS.library.playFirst}
    </Button>
  );
  return (
    <div className={PAGE}>
      <main className={`${COLUMN} ${FOCUS}`}>
        <PageHeader
          title={title}
          below={
            <p className="m-0 text-kumo-subtle">
              {counted(WORDS.playlists, PLAYLISTS.length)} · {counted(STRINGS.library.videosCount, videos.length)}
            </p>
          }
        >
          <span className="upto640:hidden">{play}</span>
        </PageHeader>
        <div className="hidden upto640:block">{play}</div>
        <div className={`overflow-hidden rounded-xl ${SURFACE}`}>
          {PLAYLISTS.map((one) => (
            <div
              key={one.id}
              className="grid grid-cols-[208px_minmax(0,1fr)] gap-x-8 border-t border-kumo-interact py-6 pl-6 first:border-t-0 upto900:grid-cols-1 upto900:gap-y-3 upto640:py-4 upto640:pl-4"
            >
              <div className="flex min-w-0 flex-col gap-1 upto900:flex-row upto900:flex-wrap upto900:items-baseline upto900:gap-x-3 upto900:pr-4">
                <h2 className="m-0 text-[17px] leading-6 font-semibold wrap-anywhere">
                  <button type="button" className={LINK} onClick={() => onPlaylist(one)}>
                    {one.title}
                  </button>
                </h2>
                <p className="m-0 text-kumo-subtle">{counted(STRINGS.library.videosCount, one.videos.length)}</p>
              </div>
              <Playlist
                series={[
                  {
                    id: one.id,
                    title: one.title,
                    videos: one.videos.map((video) => ({
                      id: video.id,
                      title: video.title,
                      chapters: video.chapters.length - 1,
                      href: "#",
                      still: video.still,
                    })),
                  },
                ]}
                strings={PLAYLIST}
                showSeriesTitles={false}
                size="small"
                onPlay={({ id }) => {
                  const video = one.videos.find((candidate) => candidate.id === id);
                  if (video != null) onPlay(one, video);
                }}
              />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

export function PlaylistPage({
  playlist,
  onAllVideos,
  onPlay,
  onPlaylist,
}: {
  readonly playlist: MockPlaylist;
  readonly onAllVideos: () => void;
  readonly onPlay: (playlist: MockPlaylist, video: MockVideo) => void;
  readonly onPlaylist: (playlist: MockPlaylist) => void;
}) {
  const [first] = playlist.videos;
  const next = PLAYLISTS[PLAYLISTS.indexOf(playlist) + 1];
  const chapters = playlist.videos.reduce((sum, video) => sum + video.chapters.length - 1, 0);
  return (
    <div className={PAGE}>
      <main className={`${COLUMN} ${FOCUS}`}>
        <UpButton to={STRINGS.library.allVideos} onClick={onAllVideos} />
        <PageHeader
          title={playlist.title}
          below={
            <p className="m-0 text-kumo-subtle">
              {counted(STRINGS.library.videosCount, playlist.videos.length)} ·{" "}
              {counted(STRINGS.library.chaptersCount, chapters)}
            </p>
          }
        >
          {first != null && (
            <Button variant="primary" size="lg" onClick={() => onPlay(playlist, first)}>
              {STRINGS.library.play}
            </Button>
          )}
        </PageHeader>
        <ol className={`m-0 list-none overflow-hidden rounded-xl p-0 ${SURFACE}`}>
          {playlist.videos.map((video, at) => (
            <li key={video.id} className="border-t border-kumo-interact first:border-t-0">
              <button
                type="button"
                onClick={() => onPlay(playlist, video)}
                className="flex w-full cursor-pointer items-start gap-4 border-0 bg-transparent p-6 text-left text-inherit hover:bg-kumo-tint focus-visible:-outline-offset-2 upto640:gap-3 upto640:p-4"
              >
                <Thumbnail
                  video={video.id}
                  still={video.still}
                  className="w-[208px] flex-none rounded-lg upto640:w-[120px]"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-[17px] leading-6 font-semibold wrap-anywhere upto640:text-[14px] upto640:leading-5">
                    {`${String(at + 1)}. ${video.title}`}
                  </span>
                  <span className="line-clamp-3 max-w-[66ch] text-kumo-subtle upto640:hidden">{video.description}</span>
                  <span className="text-kumo-subtle">{chapterCount(video)}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        {next != null && (
          <Button variant="secondary" size="lg" className="self-end" onClick={() => onPlaylist(next)}>
            {`${WORDS.nextPlaylist}: ${next.title}`}
            <Icon name="caret-right" />
          </Button>
        )}
      </main>
    </div>
  );
}
