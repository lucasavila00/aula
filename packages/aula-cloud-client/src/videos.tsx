// The Videos tab of a draft page and of a version page: the videos of one passed build. Each video
// is one row: its thumbnail (a click plays it; the length is on the thumbnail), its title, and its
// chapters as a disclosure ("4 chapters"). Each chapter has its number, its heading and its start;
// a click plays the video. A list of one video starts open. Code mode adds the ids.
import type { Capabilities } from "@beff/diy";
import { Collapsible } from "@cloudflare/kumo";
import { Link } from "aula-inertia/react";
import { useState } from "react";

import type { TabVideo, TabVideos } from "./generated/contract.ts";
import { clockOf } from "./clock.ts";
import { plural } from "./page-texts.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { pageLink } from "./links.ts";
import { SURFACE } from "aula-ui/surface";

/** The look of a link in a text. */
export const LINK = "text-kumo-link hover:underline";

/** An id of code mode: a video id, a chapter id or a commit hash. */
export function CodeId({ children }: { readonly children: string }) {
  return <code className="font-mono text-[12px] wrap-anywhere text-kumo-subtle">{children}</code>;
}

/** The chevron of a disclosure: it points down when the disclosure is open. */
export function Chevron({ open }: { readonly open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={`size-4 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
    >
      <path
        d="M6 3.5l4.5 4.5L6 12.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The thumbnail of a video: a click plays it. The play mark and the length are on the picture. */
function Thumbnail({ capabilities, video }: { capabilities: Capabilities<CloudInertiaCapability>; video: TabVideo }) {
  const length = clockOf(video.seconds);
  return (
    <Link
      capabilities={capabilities}
      {...pageLink(video.link)}
      aria-label={`Watch ${video.title}`}
      className="relative block aspect-video w-[224px] shrink-0 self-start overflow-hidden rounded-lg bg-stage"
    >
      {video.still !== "" && <img src={video.still} alt="" className="block size-full object-cover" />}
      <span className="absolute bottom-2 left-2 flex size-7 items-center justify-center rounded-full bg-white/95">
        <svg viewBox="0 0 16 16" aria-hidden="true" className="ml-0.5 size-3">
          <path d="M4 2.5v11l9-5.5z" className="fill-stage" />
        </svg>
      </span>
      {length !== "" && (
        <span className="absolute right-2 bottom-2 rounded bg-black/80 px-1.5 py-px text-[12px] leading-[18px] text-white tabular-nums">
          {length}
        </span>
      )}
    </Link>
  );
}

/** One video of the list: its thumbnail, its title, and its chapters as a disclosure. */
function VideoItem({
  capabilities,
  video,
  codeMode,
  startOpen,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  video: TabVideo;
  codeMode: boolean;
  startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <li className="flex flex-wrap gap-4 border-b border-kumo-hairline p-4 last:border-b-0">
      <Thumbnail capabilities={capabilities} video={video} />
      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <Link capabilities={capabilities} {...pageLink(video.link)} className="font-semibold text-kumo-strong">
            {video.title}
          </Link>
          {codeMode && <CodeId>{video.id}</CodeId>}
        </div>
        <Collapsible.Root open={open} onOpenChange={setOpen}>
          <Collapsible.Trigger className="-ml-1 inline-flex min-h-7 cursor-pointer items-center gap-1 self-start rounded-md pr-1.5 pl-1 text-kumo-subtle">
            <Chevron open={open} />
            <span>{plural(video.chapters.length, "chapter", "chapters")}</span>
          </Collapsible.Trigger>
          <Collapsible.Panel>
            <ol aria-label={`Chapters of ${video.title}`} className="mt-1 flex max-w-[560px] flex-col">
              {video.chapters.map((chapter, at) => (
                <li key={chapter.id} className="border-t border-kumo-hairline">
                  <Link
                    capabilities={capabilities}
                    {...pageLink(chapter.link)}
                    className="flex min-h-11 items-center gap-3 text-kumo-default"
                  >
                    <span className="w-4 text-kumo-subtle tabular-nums">{at + 1}</span>
                    <span className="min-w-0 flex-auto">{chapter.heading}</span>
                    {codeMode && (
                      <span className="flex-none">
                        <CodeId>{chapter.id}</CodeId>
                      </span>
                    )}
                    <span className="text-kumo-subtle tabular-nums">{clockOf(chapter.start)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </Collapsible.Panel>
        </Collapsible.Root>
      </div>
    </li>
  );
}

/** The sum of the lengths of the videos, or "" when a length is not known. */
const totalOf = (videos: readonly TabVideo[]): string =>
  videos.every((video) => video.seconds != null)
    ? clockOf(videos.reduce((sum, video) => sum + (video.seconds ?? 0), 0))
    : "";

/** The videos of one passed build: how many and how long, then one row for each video. `build`
 * names the build in code mode ("build 1 of 3f9c2ab"); the caller leaves it out when the line
 * above already names it. */
export function VideoList({
  capabilities,
  current,
  codeMode,
  build,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  current: TabVideos | null | undefined;
  codeMode: boolean;
  build: boolean;
}) {
  if (current == null) {
    return (
      <section aria-label="Videos">
        <p className="text-kumo-subtle">The videos show when a build passes.</p>
      </section>
    );
  }
  const total = totalOf(current.videos);
  return (
    <section aria-label="Videos" className="flex flex-col gap-3">
      <p className="text-kumo-subtle">
        {plural(current.videos.length, "video", "videos")}
        {total !== "" && ` · ${total}`}
        {codeMode && build && (
          <>
            {` · build ${String(current.n)} of `}
            <CodeId>{current.commit.slice(0, 7)}</CodeId>
          </>
        )}
      </p>
      <ul className={`flex flex-col overflow-hidden rounded-lg ${SURFACE}`}>
        {current.videos.map((video) => (
          <VideoItem
            key={video.id}
            capabilities={capabilities}
            video={video}
            codeMode={codeMode}
            startOpen={current.videos.length === 1}
          />
        ))}
      </ul>
    </section>
  );
}
