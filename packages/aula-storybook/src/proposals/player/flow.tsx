// The mock as one app with local state only: it loads, then shows all videos, a playlist, or a video.
import { useState } from "react";

import { PROJECT_NAME } from "../../happy-path/data.ts";
import { SPLASH_STATES, type SplashStateName, STATE_NAMES } from "../../splash/states.ts";
import { type MockPlaylist, type MockVideo, playlistAt, type View, videoAt } from "./data.ts";
import { sectionId } from "./article.tsx";
import { InfoDialog } from "./info-dialog.tsx";
import { AllVideosPage, PlaylistPage } from "./library.tsx";
import { LoadingScreen } from "./loading-screen.tsx";
import type { List, PanelProps } from "./side-panel.tsx";
import { isPictured, slidesOf } from "./slides.tsx";
import { NOW } from "./transcript.tsx";
import { VideoPage } from "./video-page.tsx";

/** The steps of the loading screen, in order. */
const STEPS: readonly SplashStateName[] = STATE_NAMES.filter((name) => name !== "done" && name !== "failed");

/** The page that the mock shows: with a playlist and no video, it is the page of the playlist. */
export interface Place {
  readonly playlist?: MockPlaylist | null | undefined;
  readonly video?: MockVideo | null | undefined;
}

export interface MockProps {
  readonly start: Place;
  readonly view?: View | null | undefined;
  readonly list?: List | null | undefined;
  readonly info?: boolean | null | undefined;
  readonly error?: PanelProps["error"] | null | undefined;
  readonly notice?: string | null | undefined;
}

/** The video page of the stories: the first video of the first playlist. */
export const MAIN_PLACE: Place = { playlist: playlistAt(0), video: videoAt(playlistAt(0), 0) };

/** The chapter of the picture of the video. */
const PLAYING = 3;

export function Mock(props: MockProps) {
  const [place, setPlace] = useState(props.start);
  const [view, setView] = useState<View>(props.view ?? "video");
  const [list, setList] = useState<List>(props.list ?? "chapters");
  const [info, setInfo] = useState(props.info ?? false);
  const [cue, setCue] = useState(NOW.cue);
  const pictured = place.video == null ? 0 : slidesOf(place.video).findIndex(isPictured);
  const [slide, setSlide] = useState(pictured === -1 ? 0 : pictured);
  const [chapter, setChapter] = useState(props.view === "article" || props.view === "markdown" ? 1 : PLAYING);
  const { playlist, video } = place;
  const play = (from: MockPlaylist, next: MockVideo): void => {
    const main = next === MAIN_PLACE.video;
    setPlace({ playlist: from, video: next });
    setView("video");
    setChapter(main ? PLAYING : 0);
    setCue(NOW.cue);
    setSlide(slidesOf(next).findIndex((one) => !main || isPictured(one)));
  };
  const home = (): void => setPlace({});
  const openPlaylist = (next: MockPlaylist): void => setPlace({ playlist: next });
  if (video == null) {
    return playlist == null ? (
      <AllVideosPage title={PROJECT_NAME} onPlay={play} onPlaylist={openPlaylist} />
    ) : (
      <PlaylistPage playlist={playlist} onAllVideos={home} onPlay={play} onPlaylist={openPlaylist} />
    );
  }
  const slides = slidesOf(video);
  return (
    <>
      <VideoPage
        playlist={playlist}
        video={video}
        view={view}
        list={list}
        chapter={view === "slides" ? (slides[slide]?.chapter ?? 0) : chapter}
        cue={cue}
        slide={slide}
        error={props.error}
        notice={props.notice}
        onUp={() => setPlace({ playlist })}
        onView={setView}
        onList={setList}
        onChapter={(at) => {
          setChapter(at);
          setSlide(slides.findIndex((one) => one.chapter === at));
          document.getElementById(sectionId(at))?.scrollIntoView();
        }}
        onCue={(at, block) => {
          setChapter(at);
          setCue(block);
        }}
        onSlide={setSlide}
        onInfo={() => setInfo(true)}
      />
      <InfoDialog voice="George" open={info} onOpenChange={setInfo} />
    </>
  );
}

/** The whole flow: the loading screen, one step after each `wait`, then the page of all videos. */
export function Flow({ wait }: { readonly wait: () => Promise<void> }) {
  const [step, setStep] = useState(0);
  // A plain ref callback (#1554): each step of the loading screen starts the next one when it shows.
  const next = (element: HTMLElement | null | undefined): void => {
    if (element != null) void wait().then(() => setStep(step + 1));
  };
  const name = STEPS[step];
  if (name == null) return <Mock start={{}} />;
  return (
    <div key={name} ref={next}>
      <LoadingScreen state={SPLASH_STATES[name]} />
    </div>
  );
}
