// The Videos tab of a draft page and of a version page: the videos of one passed build. Each video
// is one row: its thumbnail (a click plays it; the length is on the thumbnail), its title, and its
// chapters as a disclosure ("4 chapters"). Each chapter has its number, its heading and its start;
// a click plays the video. The find of the browser opens a closed disclosure (`hiddenUntilFound`). A list of one video starts open. Code mode adds the ids.
import type { Capabilities } from "@beff/diy";
import { Collapsible, LayerCard, Text } from "@cloudflare/kumo";
import { PlayIcon } from "@phosphor-icons/react";
import { InertiaLink } from "aula-inertia/react";
import { clockOf } from "aula-ui/clock";
import { counted, durationText } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";
import { type ReactNode, useState } from "react";

import type { TabVideo, TabVideos } from "./generated/contract.ts";
import { chapterCount } from "./page-texts.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { PageLink } from "./page-link.tsx";
import { CommitRef } from "./git-parts.tsx";
import { Filled } from "./filled.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** An id of code mode: the `localId` of a video or the id of a chapter. */
export function CodeId({ children }: { readonly children: ReactNode }) {
  return <code className="font-mono text-[12px] wrap-anywhere text-kumo-subtle">{children}</code>;
}

/** The thumbnail of a video: a click plays it. The play mark and the length are on the picture. */
function Thumbnail({
  capabilities,
  strings,
  video,
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  video: TabVideo;
}) {
  const length = durationText(video.seconds * 1000, strings);
  return (
    <InertiaLink
      capabilities={capabilities}
      href={video.link}
      aria-label={fill(strings.videoList.watch, { title: video.title })}
      className="relative block aspect-video w-[224px] shrink-0 self-start overflow-hidden rounded-lg bg-stage"
    >
      {video.still !== "" && <img src={video.still} alt="" className="block size-full object-cover" />}
      <span className="absolute bottom-2 left-2 flex size-7 items-center justify-center rounded-full bg-white/95">
        <PlayIcon weight="fill" aria-hidden="true" className="size-3 text-stage" />
      </span>
      {length !== "" && (
        <span className="absolute right-2 bottom-2 rounded bg-black/80 px-1.5 py-px text-[12px] leading-[18px] text-white tabular-nums">
          {length}
        </span>
      )}
    </InertiaLink>
  );
}

/** One video of the list: its thumbnail, its title, and its chapters as a disclosure. */
function VideoItem({
  capabilities,
  strings,
  video,
  codeMode,
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  video: TabVideo;
  codeMode: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="flex flex-wrap gap-4 border-b border-kumo-hairline p-4 last:border-b-0">
      <Thumbnail capabilities={capabilities} strings={strings} video={video} />
      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <PageLink capabilities={capabilities} href={video.link} className="font-semibold text-kumo-strong">
            {video.title}
          </PageLink>
          {codeMode && <CodeId>{video.localId}</CodeId>}
        </div>
        <Collapsible.Root open={open} onOpenChange={setOpen}>
          <Collapsible.DefaultTrigger className="min-h-7">
            {chapterCount(strings, video.chapters)}
          </Collapsible.DefaultTrigger>
          <Collapsible.Panel hiddenUntilFound>
            <ol
              aria-label={fill(strings.videoList.chaptersOf, { title: video.title })}
              className="mt-1 flex max-w-[560px] flex-col"
            >
              {video.chapters.map((chapter) => (
                <li key={chapter.id} className="border-t border-kumo-hairline">
                  <InertiaLink
                    capabilities={capabilities}
                    href={chapter.link}
                    className="flex min-h-11 items-center gap-3 text-kumo-default"
                  >
                    <span className="w-4 text-kumo-subtle tabular-nums">{chapter.number}</span>
                    <span className="min-w-0 flex-auto">{chapter.heading}</span>
                    {codeMode && (
                      <span className="flex-none">
                        <CodeId>{chapter.id}</CodeId>
                      </span>
                    )}
                    <span className="text-kumo-subtle tabular-nums">{clockOf(chapter.start)}</span>
                  </InertiaLink>
                </li>
              ))}
            </ol>
          </Collapsible.Panel>
        </Collapsible.Root>
      </div>
    </li>
  );
}

/** The sum of the lengths of the videos. */
const totalOf = (strings: CloudStrings, videos: readonly TabVideo[]): string =>
  durationText(videos.reduce((sum, video) => sum + video.seconds, 0) * 1000, strings);

/** The videos of one passed build: how many and how long, then one row for each video. `build`
 * names the commit of the build in code mode; the caller leaves it out when the line
 * above already names it. */
export function VideoList({
  capabilities,
  strings,
  org,
  address,
  branch,
  current,
  codeMode,
  build,
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  org: string;
  address: string;
  branch: string;
  current: TabVideos | null | undefined;
  codeMode: boolean;
  build: boolean;
}) {
  if (current == null) return null;
  const total = totalOf(strings, current.videos);
  return (
    <section aria-label={strings.draft.videos} className="flex flex-col gap-3">
      <Text variant="secondary">
        {counted(strings.project.videos, current.videos.length, strings)}
        {total !== "" && ` · ${total}`}
        {codeMode && build && (
          <>
            {" · "}
            <Filled
              text={strings.videoList.buildOf}
              parts={{
                commit: (
                  <CommitRef
                    capabilities={capabilities}
                    org={org}
                    address={address}
                    branch={branch}
                    commit={current.commit}
                  />
                ),
              }}
            />
          </>
        )}
      </Text>
      <LayerCard render={<ul />}>
        {current.videos.map((video) => (
          <VideoItem
            key={video.linkId}
            capabilities={capabilities}
            strings={strings}
            video={video}
            codeMode={codeMode}
          />
        ))}
      </LayerCard>
    </section>
  );
}
