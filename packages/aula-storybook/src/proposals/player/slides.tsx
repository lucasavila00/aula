// The slides: the picture has the place of the video box. Below it are Previous, one dot for each
// slide in groups of a chapter, and Next.
import { Button } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";

import { type MockVideo, STRINGS } from "./data.ts";
import { PARAGRAPHS } from "./text.ts";

const PICTURE = new URL("./pictures/slide.webp", import.meta.url).href;

export interface Slide {
  readonly chapter: number;
  /** The paragraph of the slide, or null for the card of the chapter. */
  readonly paragraph: number | null | undefined;
  readonly name: string;
}

/** The slides of `video`: a card for each chapter, then one for each of its paragraphs. */
export const slidesOf = (video: MockVideo): readonly Slide[] =>
  video.chapters.flatMap(({ title }, chapter) => [
    { chapter, paragraph: null, name: title },
    ...(PARAGRAPHS[chapter - 1] ?? []).map((name, paragraph) => ({ chapter, paragraph, name })),
  ]);

/** The slide of the picture. */
export const isPictured = (slide: Slide): boolean => slide.chapter === 3 && slide.paragraph === 0;

const dotOf = (position: number, at: number): string => {
  if (position === at) return "size-3 bg-kumo-brand";
  return position < at ? "size-2 bg-kumo-brand" : "size-2 bg-page-fg-2/60";
};

export function Slides({
  video,
  at,
  onSlide,
}: {
  readonly video: MockVideo;
  readonly at: number;
  readonly onSlide: (at: number) => void;
}) {
  const slides = slidesOf(video);
  const slide = slides[at];
  if (slide == null) return null;
  return (
    <section aria-label={STRINGS.views.slides} className="flex flex-col gap-3">
      <div className="aspect-video w-full overflow-hidden bg-stage text-fg medium:rounded-lg">
        {isPictured(slide) ? (
          <img src={PICTURE} alt={slide.name} className="block size-full" />
        ) : (
          <p className="m-0 flex size-full items-center px-[12%] text-[clamp(14px,2.2vw,24px)] leading-normal">
            {slide.name}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 max-medium:px-4 max-medium:pb-3">
        <Button
          variant="secondary"
          shape="square"
          icon={<Icon name="caret-left" />}
          aria-label={STRINGS.slides.previous}
          disabled={at === 0}
          onClick={() => onSlide(at - 1)}
          className="max-wide:size-11"
        />
        <div className="flex min-w-0 flex-1 items-center justify-center gap-3">
          {video.chapters.map(({ title }, chapter) => (
            <span key={title} className={`flex min-w-0 ${chapter === slide.chapter ? "" : "max-medium:hidden"}`}>
              {slides.map((one, position) =>
                one.chapter !== chapter ? null : (
                  <button
                    key={one.name}
                    type="button"
                    aria-label={one.name}
                    aria-current={position === at ? "true" : undefined}
                    onClick={() => onSlide(position)}
                    className="flex h-9 w-4 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 max-medium:h-11 max-medium:w-6"
                  >
                    <span aria-hidden="true" className={`flex-none rounded-full ${dotOf(position, at)}`} />
                  </button>
                ),
              )}
            </span>
          ))}
        </div>
        <Button
          variant="secondary"
          shape="square"
          icon={<Icon name="caret-right" />}
          aria-label={STRINGS.slides.next}
          disabled={at === slides.length - 1}
          onClick={() => onSlide(at + 1)}
          className="max-wide:size-11"
        />
      </div>
    </section>
  );
}
