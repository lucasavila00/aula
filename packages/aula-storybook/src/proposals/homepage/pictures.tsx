// The pictures of the page: a video with its play mark, and a picture of an app in the mode of the page.
import { PICTURE } from "./look.ts";
import type { Shot, Video } from "./data.ts";

/** The sizes of the play mark: the circle, and the triangle in it. */
const MARK = {
  small: ["size-8", "ml-0.5 size-3.5"],
  medium: ["size-10 upto640:size-8", "ml-0.5 size-4 upto640:size-3.5"],
  large: ["size-18 upto640:size-14", "ml-1 size-7 upto640:size-6"],
} as const;

/** The white round play mark on a picture. */
export function PlayMark({ size }: { readonly size: keyof typeof MARK }) {
  const [circle, triangle] = MARK[size];
  return (
    <span className={`flex flex-none items-center justify-center rounded-full bg-white ${circle}`}>
      <svg viewBox="0 0 16 16" aria-hidden="true" className={triangle}>
        <path d="M4 2.5v11l9-5.5z" fill="#0f1318" />
      </svg>
    </span>
  );
}

/** A video: its picture and its title, one link. */
export function VideoCard({
  video,
  language,
}: {
  readonly video: Video;
  /** The name of its language. A card with a language is a small card. */
  readonly language?: string | null | undefined;
}) {
  return (
    <a
      href={video.href}
      hrefLang={video.lang}
      className={`group flex flex-col gap-3 text-inherit no-underline ${language == null ? "" : "upto640:grid upto640:grid-cols-[176px_minmax(0,1fr)] upto640:items-center upto640:gap-4"}`}
    >
      <span className="relative block overflow-hidden rounded-xl bg-stage outline outline-kumo-line">
        <img src={video.still} alt="" width="854" height="480" loading="lazy" className="block h-auto w-full" />
        <span
          className={`${language == null ? "" : "upto640:hidden"} absolute bottom-3 left-3 upto640:bottom-2 upto640:left-2 transition-transform group-hover:scale-110`}
        >
          <PlayMark size={language == null ? "medium" : "small"} />
        </span>
      </span>
      <span className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span
          lang={video.lang}
          className={`font-semibold group-hover:underline ${language != null ? "text-[17px]" : "text-[20px] leading-7"}`}
        >
          {video.title}
        </span>
        <span lang={language == null ? undefined : video.lang} className="text-[15px] text-kumo-subtle">
          {language ?? `${String(video.chapters)} chapters`}
        </span>
      </span>
    </a>
  );
}

/** A picture of an app. The website uses `<picture>` with the mode of the system: the mock has the mode of
 * the toolbar. */
export function AppPicture({
  shot,
  alt,
  className,
}: {
  readonly shot: Shot;
  readonly alt: string;
  readonly className?: string | null | undefined;
}) {
  return (
    <>
      <img src={shot.light} alt={alt} className={`${PICTURE} in-data-[mode=dark]:hidden ${className ?? ""}`} />
      <img src={shot.dark} alt={alt} className={`${PICTURE} not-in-data-[mode=dark]:hidden ${className ?? ""}`} />
    </>
  );
}
