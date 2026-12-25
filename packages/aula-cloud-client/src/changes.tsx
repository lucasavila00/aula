// What a version changes, as text: the videos and chapters (new, removed, changed, unchanged),
// and the narration of each changed chapter as prose, with the changed words marked. A reviewer
// who reads no code reads this section; it names videos and chapters by their titles and
// headings. Code mode adds the ids and the hashes. The server gives the paragraphs; this file only shows them.
import type { Capabilities } from "@beff/diy";
import { Badge, Collapsible, LayerCard, Link, Text } from "@cloudflare/kumo";
import { useState, type ReactNode } from "react";
import { Link as InertiaLink } from "aula-inertia/react";

import type { Base, ChapterChange, Changes, ParagraphChange, VideoChange } from "./generated/contract.ts";
import { clockOf } from "./clock.ts";
import { plural, videoRowLine } from "./page-texts.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { CommitRef } from "./git-parts.tsx";
import { pageLink } from "./links.ts";

const STATE: { readonly [State in VideoChange["state"]]: string } = {
  new: "new",
  removed: "removed",
  changed: "changed",
  same: "unchanged",
};

const BADGE: { readonly [State in VideoChange["state"]]: "success" | "error" | "warning" | "secondary" } = {
  new: "success",
  removed: "error",
  changed: "warning",
  same: "secondary",
};

const short = (hash: string | null | undefined): string => (hash == null ? "—" : hash.slice(0, 7));

/** The heading of the changes from a base. */
export const changesHeading = (base: Base): string =>
  base.kind === "version"
    ? `Changes from ${versionName(base)}`
    : base.kind === "first"
      ? "The first version"
      : "Changes";

/** The name of the version of a base. */
export const versionName = (base: Base & { readonly kind: "version" }): string => `version ${String(base.number)}`;

/** One video of the list of the changes. */
const VIDEO_ROW = "border-b border-kumo-hairline last:border-b-0";
/** The head line of one video of that list: its title, its marks, and its Watch link at the end. */
const VIDEO_HEAD = "flex flex-wrap items-center gap-2 px-4 py-3";
/** One chapter of a video in that list. */
const CHAPTER_ROW = "border-t border-kumo-hairline py-3 first:border-t-0 first:pt-0";

/** The link that plays a video from the place of `link`. */
export function Watch({ capabilities, link }: { capabilities: Capabilities<CloudInertiaCapability>; link: string }) {
  return (
    <Link
      variant="plain"
      className="text-sm pointer-coarse:min-h-10"
      render={<InertiaLink capabilities={capabilities} {...pageLink(link)} />}
    >
      Watch
    </Link>
  );
}

function Words({ paragraph }: { paragraph: ParagraphChange }) {
  const struck = paragraph.state === "removed";
  return (
    <span className={paragraph.state === "same" ? "text-kumo-subtle" : undefined}>
      {paragraph.text.map((span, at) => {
        if (span.change === "removed" || struck) {
          return (
            <mark key={at} className="rounded-sm bg-kumo-danger/20 text-inherit line-through">
              {span.text}
            </mark>
          );
        }
        if (span.change === "added") {
          return (
            <mark key={at} className="rounded-sm bg-kumo-success/20 text-inherit">
              {span.text}
            </mark>
          );
        }
        return <span key={at}>{span.text}</span>;
      })}
    </span>
  );
}

function Paragraph({
  capabilities,
  paragraph,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  paragraph: ParagraphChange;
}) {
  const time = clockOf(paragraph.seconds);
  return (
    <p className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 text-[14px] leading-5">
      {paragraph.link != null ? (
        <InertiaLink
          capabilities={capabilities}
          {...pageLink(paragraph.link)}
          className="text-kumo-subtle hover:underline"
        >
          {time}
        </InertiaLink>
      ) : (
        <span className="text-kumo-subtle">{time}</span>
      )}
      <span className="max-w-[66ch]">
        <Words paragraph={paragraph} />
      </span>
    </p>
  );
}

/** A run of unchanged paragraphs: folded, a click shows them in grey. */
function SameRun({
  capabilities,
  paragraphs,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  paragraphs: readonly ParagraphChange[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen}>
      <Collapsible.DefaultTrigger className="min-h-7 text-kumo-subtle">
        {`${plural(paragraphs.length, "paragraph", "paragraphs")} unchanged`}
      </Collapsible.DefaultTrigger>
      <Collapsible.Panel className="flex flex-col gap-2 pt-2">
        {paragraphs.map((paragraph, at) => (
          <Paragraph key={at} capabilities={capabilities} paragraph={paragraph} />
        ))}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

function Paragraphs({
  capabilities,
  paragraphs,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  paragraphs: readonly ParagraphChange[];
}) {
  const rows: ReactNode[] = [];
  for (let at = 0; at < paragraphs.length;) {
    const paragraph = paragraphs[at];
    if (paragraph == null) break;
    if (paragraph.state === "same") {
      const run: ParagraphChange[] = [];
      while (paragraphs[at]?.state === "same") {
        const next = paragraphs[at];
        if (next == null) break;
        run.push(next);
        at += 1;
      }
      rows.push(<SameRun key={`same-${String(at)}`} capabilities={capabilities} paragraphs={run} />);
      continue;
    }
    rows.push(<Paragraph key={at} capabilities={capabilities} paragraph={paragraph} />);
    at += 1;
  }
  return rows.length === 0 ? (
    <Text variant="secondary">This chapter has no narration.</Text>
  ) : (
    <div className="flex flex-col gap-2">{rows}</div>
  );
}

function ChapterMarks({ chapter, many }: { chapter: ChapterChange; many: boolean }) {
  return (
    <>
      {!many && chapter.state !== "changed" && chapter.state !== "same" && (
        <Badge variant={BADGE[chapter.state]}>{STATE[chapter.state]}</Badge>
      )}
      {many && chapter.narration && <Badge variant="secondary">Narration changed</Badge>}
      {chapter.picture && (chapter.state === "changed" || many) && <Badge variant="secondary">Picture changed</Badge>}
    </>
  );
}

function Chapter({
  capabilities,
  chapter,
  codeMode,
  many,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  chapter: ChapterChange;
  codeMode: boolean;
  many: boolean;
}) {
  const [open, setOpen] = useState(!many && chapter.state !== "removed" && chapter.narration);
  if (chapter.state === "same") {
    return (
      <li className={CHAPTER_ROW}>
        <Text variant="secondary" aria-label={`Chapter ${chapter.heading}`}>
          {chapter.heading} — unchanged
          {codeMode && <code className="ml-2 text-[12px]">{chapter.id}</code>}
        </Text>
      </li>
    );
  }
  const pictureOnly = chapter.state === "changed" && !chapter.narration;
  const canOpen = !pictureOnly && (chapter.narration || chapter.state === "new" || chapter.state === "removed");
  const folds = canOpen && (many || chapter.state === "removed");
  const heading = (
    <div className="flex flex-wrap items-center gap-2">
      {folds ? (
        <Collapsible.DefaultTrigger className="min-h-7 text-left">{chapter.heading}</Collapsible.DefaultTrigger>
      ) : (
        <span className="font-medium text-kumo-strong">{chapter.heading}</span>
      )}
      <ChapterMarks chapter={chapter} many={many} />
      {codeMode && <code className="text-[12px] text-kumo-subtle">{chapter.id}</code>}
      {codeMode && chapter.state === "changed" && (
        <code className="text-[12px] text-kumo-subtle">
          {short(chapter.fingerprint.before)} → {short(chapter.fingerprint.after)}
        </code>
      )}
      {chapter.link != null && ((chapter.picture && chapter.state === "changed") || many) && (
        <Link
          variant="plain"
          className="ml-auto text-sm"
          render={<InertiaLink capabilities={capabilities} {...pageLink(chapter.link)} />}
        >
          Watch the chapter
        </Link>
      )}
    </div>
  );
  if (!canOpen) {
    return (
      <li className={`flex flex-col gap-2 ${CHAPTER_ROW}`} aria-label={`Chapter ${chapter.heading}`}>
        {heading}
      </li>
    );
  }
  if (!folds) {
    return (
      <li className={`flex flex-col gap-2 ${CHAPTER_ROW}`} aria-label={`Chapter ${chapter.heading}`}>
        {heading}
        <Paragraphs capabilities={capabilities} paragraphs={chapter.paragraphs} />
      </li>
    );
  }
  return (
    <li className={CHAPTER_ROW} aria-label={`Chapter ${chapter.heading}`}>
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        {heading}
        <Collapsible.Panel className="flex flex-col gap-2 pt-2">
          <Paragraphs capabilities={capabilities} paragraphs={chapter.paragraphs} />
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  );
}

function VideoBody({
  capabilities,
  video,
  codeMode,
  many,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  video: VideoChange;
  codeMode: boolean;
  many: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 pb-3">
      {video.whole && (
        <Text variant="secondary">
          Each chapter changed. The usual cause is a change to shared code, to the theme or to the kit.
        </Text>
      )}
      {video.head.changed && (
        <Text variant="secondary">
          The title, the description, the voice, the music, the title card or the thumbnail changed.
          {codeMode && (
            <code className="ml-2 text-[12px]">
              {short(video.head.before)} → {short(video.head.after)}
            </code>
          )}
        </Text>
      )}
      <VideoChapterChanges capabilities={capabilities} video={video} codeMode={codeMode} many={many} />
    </div>
  );
}

function VideoRow({
  capabilities,
  video,
  codeMode,
  many,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  video: VideoChange;
  codeMode: boolean;
  many: boolean;
}) {
  const startOpen = !many && video.state === "changed";
  const [open, setOpen] = useState(startOpen);
  if (video.state === "same") {
    return <li className={`${VIDEO_ROW} px-4 py-3 text-kumo-subtle`}>{video.title} — unchanged</li>;
  }
  const title =
    video.href == null ? (
      <span className="font-medium text-kumo-strong">{video.title}</span>
    ) : (
      <Link
        variant="plain"
        className="font-medium"
        render={<InertiaLink capabilities={capabilities} {...pageLink(video.href)} />}
      >
        {video.title}
      </Link>
    );
  return (
    <li className={VIDEO_ROW}>
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        <div className={VIDEO_HEAD}>
          {title}
          <Collapsible.DefaultTrigger className="relative -m-1.5 gap-0 p-1.5">
            <span className="sr-only">{`${open ? "Hide" : "Show"} ${video.title}`}</span>
          </Collapsible.DefaultTrigger>
          {!many && <Badge variant={BADGE[video.state]}>{STATE[video.state]}</Badge>}
          {codeMode && <code className="text-[12px] text-kumo-subtle">{video.id}</code>}
          <span className="min-w-0 flex-1" />
          <span className="text-sm text-kumo-subtle">{videoRowLine(video, many)}</span>
          {video.link != null && <Watch capabilities={capabilities} link={video.link} />}
        </div>
        <Collapsible.Panel>
          <VideoBody capabilities={capabilities} video={video} codeMode={codeMode} many={many} />
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  );
}

/** The chapters of one video that changed. */
export function VideoChapterChanges({
  capabilities,
  video,
  codeMode,
  many,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  video: VideoChange;
  codeMode: boolean;
  many: boolean;
}) {
  return video.chapters.length === 0 ? (
    <Text variant="secondary">No chapter changed.</Text>
  ) : (
    <ul className="flex flex-col">
      {video.chapters.map((chapter) => (
        <Chapter key={chapter.id} capabilities={capabilities} chapter={chapter} codeMode={codeMode} many={many} />
      ))}
    </ul>
  );
}

/** What a version changes from its base (with code mode on, the commit of the base shows), or one
 * line while there are no changes to show. */
export function VideoChanges({
  capabilities,
  address,
  changes,
  codeMode,
  base,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  address: string;
  changes: Changes | null | undefined;
  codeMode: boolean;
  base: Base;
}) {
  if (changes == null) {
    return (
      <section aria-label="Changes" className="flex flex-col gap-2">
        <Text variant="heading">Changes</Text>
        <Text variant="secondary">The changes show when the build passes.</Text>
      </section>
    );
  }
  return (
    <section aria-label="Changes" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Text variant="heading">
          {codeMode && base.kind === "version" ? (
            <>
              Changes from <CommitRef capabilities={capabilities} address={address} commit={base.commit} />
            </>
          ) : (
            changesHeading(base)
          )}
        </Text>
        <p>{base.kind === "version" ? changes.line : plural(changes.videos.length, "video", "videos")}</p>
        {base.kind === "version" && changes.many && (
          <Text variant="secondary">
            The usual cause is a change to shared code, to the theme or to the kit, or an update of aula.
          </Text>
        )}
      </div>
      <LayerCard render={<ul />}>
        {changes.videos.map((video) => (
          <VideoRow key={video.id} capabilities={capabilities} video={video} codeMode={codeMode} many={changes.many} />
        ))}
      </LayerCard>
    </section>
  );
}
