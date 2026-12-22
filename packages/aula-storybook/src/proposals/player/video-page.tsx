// The page of a video: the video, its article, its slides or its Markdown on the left, and the side
// panel on the right. The frame is the same for all the views. On a narrow screen there is one column:
// the video or the slide is first, then the panel. The article comes after the panel.
import { Article } from "./article.tsx";
import { FOCUS, PAGE } from "./look.ts";
import { type PanelProps, SidePanel } from "./side-panel.tsx";
import { Slides } from "./slides.tsx";
import { VideoBox } from "./video-box.tsx";

export interface VideoPageProps extends PanelProps {
  readonly slide: number;
  readonly onSlide: (at: number) => void;
  readonly onInfo: () => void;
}

export function VideoPage({ slide, onSlide, onInfo, ...panel }: VideoPageProps) {
  const { view, video } = panel;
  const article = view === "article" || view === "markdown";
  return (
    <div
      className={`${PAGE} ${FOCUS} flex flex-col max-wide:bg-kumo-base wide:grid wide:grid-cols-[minmax(0,1fr)_360px] wide:gap-3 wide:pl-3`}
    >
      <main
        className={`min-w-0 flex-none wide:self-center ${
          article ? "max-wide:order-1 wide:self-start wide:py-3" : "max-medium:sticky max-medium:top-0 max-medium:z-1"
        }`}
      >
        {article && <Article video={video} markdown={view === "markdown"} />}
        {view === "slides" && (
          <div className="bg-kumo-base wide:bg-transparent">
            <Slides video={video} at={slide} onSlide={onSlide} />
          </div>
        )}
        {view === "video" && (
          <div className="overflow-hidden bg-stage medium:rounded-lg">
            <VideoBox video={video} onInfo={onInfo} />
          </div>
        )}
      </main>
      <div
        className={`flex min-h-0 flex-col wide:sticky wide:top-0 wide:h-dvh wide:py-3 wide:pr-3 ${article ? "" : "max-wide:flex-1"}`}
      >
        <SidePanel key={video.id} {...panel} />
      </div>
    </div>
  );
}
