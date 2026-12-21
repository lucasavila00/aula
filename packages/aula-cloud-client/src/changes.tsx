// What a version changes, as text: the videos and chapters (new, removed, changed, unchanged),
// and the narration of each changed chapter as prose, with the changed words marked. A reviewer
// who reads no code reads this section; it names videos and chapters by their titles and
// headings. Code mode adds the ids and the hashes. The Worker gives the paragraphs (changes.ts
// of aula-cloud-worker); this file only shows them. The current state of a draft (its videos and
// their chapters) uses the same list of videos.
import type { Capabilities } from "@beff/diy";
import { Badge, Collapsible, LinkButton, Text } from "@cloudflare/kumo";
import {
  changesLine,
  clockOf,
  type ChapterChange,
  type Changes,
  type Check,
  type DraftCurrent,
  type ParagraphChange,
  plural,
  videoRowLine,
  type VideoChange,
} from "aula-cloud-core";
import { useState, type ReactNode } from "react";
import { Icon } from "aula-ui/icon";
import { Link } from "aula-inertia/react";

import type { CloudInertiaCapability } from "./capabilities.ts";
import { pageLink } from "./links.ts";

const STATE: { readonly [State in VideoChange["state"]]: string } = {
  new: "new",
  removed: "removed",
  changed: "changed",
  same: "unchanged",
};

const BADGE: { readonly [State in VideoChange["state"]]: "success" | "error" | "warning" | "neutral" } = {
  new: "success",
  removed: "error",
  changed: "warning",
  same: "neutral",
};

const short = (hash: string | null | undefined): string => (hash == null ? "—" : hash.slice(0, 7));

/** The list of videos of the changes and of the current state of a draft. */
const VIDEO_LIST = "flex flex-col overflow-hidden rounded-lg border border-kumo-hairline";
/** One video of that list. */
const VIDEO_ROW = "border-b border-kumo-hairline last:border-b-0";
/** The head line of one video of that list: its title, its marks, and its Watch link at the end. */
const VIDEO_HEAD = "flex flex-wrap items-center gap-2 px-4 py-3";
/** One chapter of a video in that list. */
const CHAPTER_ROW = "border-t border-kumo-hairline py-3 first:border-t-0 first:pt-0";

/** The Watch link of a video in the list of videos. */
function Watch({ capabilities, link }: { capabilities: Capabilities<CloudInertiaCapability>; link: string }) {
  return (
    <Link capabilities={capabilities} {...pageLink(link)} className="text-sm text-kumo-link hover:underline">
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
      {paragraph.link != null && time !== "" ? (
        <Link capabilities={capabilities} {...pageLink(paragraph.link)} className="text-kumo-subtle hover:underline">
          {time}
        </Link>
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
  const label = `${plural(paragraphs.length, "paragraph", "paragraphs")} unchanged`;
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen}>
      <Collapsible.Trigger className="flex items-center gap-1 text-sm text-kumo-subtle">
        <Icon name={open ? "caret-down" : "caret-right"} className="size-4" />
        {label}
      </Collapsible.Trigger>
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
  return <div className="flex flex-col gap-2">{rows}</div>;
}

function ChapterMarks({ chapter, many }: { chapter: ChapterChange; many: boolean }) {
  return (
    <>
      {!many && chapter.state !== "changed" && chapter.state !== "same" && (
        <Badge variant={BADGE[chapter.state]}>{STATE[chapter.state]}</Badge>
      )}
      {many && chapter.narration && <Badge variant="neutral">Narration changed</Badge>}
      {chapter.picture && (chapter.state === "changed" || many) && <Badge variant="neutral">Picture changed</Badge>}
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
        <p className="text-kumo-subtle" aria-label={`Chapter ${chapter.heading}`}>
          {chapter.heading} — unchanged
          {codeMode && <code className="ml-2 text-[12px]">{chapter.id}</code>}
        </p>
      </li>
    );
  }
  const pictureOnly = chapter.state === "changed" && !chapter.narration;
  const canOpen = !pictureOnly && (chapter.narration || chapter.state === "new" || chapter.state === "removed");
  const folds = canOpen && (many || chapter.state === "removed");
  const heading = (
    <div className="flex flex-wrap items-center gap-2">
      {folds && <Icon name={open ? "caret-down" : "caret-right"} className="size-4 text-kumo-subtle" />}
      <span className="font-medium text-kumo-strong">{chapter.heading}</span>
      <ChapterMarks chapter={chapter} many={many} />
      {codeMode && <code className="text-[12px] text-kumo-subtle">{chapter.id}</code>}
      {codeMode && chapter.state === "changed" && (
        <code className="text-[12px] text-kumo-subtle">
          {short(chapter.fingerprint.before)} → {short(chapter.fingerprint.after)}
        </code>
      )}
      {chapter.link != null && ((chapter.picture && chapter.state === "changed") || many) && (
        <Link
          capabilities={capabilities}
          {...pageLink(chapter.link)}
          className="ml-auto text-sm text-kumo-link hover:underline"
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
        <Collapsible.Trigger className="w-full text-left">{heading}</Collapsible.Trigger>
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
        <p className="text-kumo-subtle">
          Each chapter changed. The usual cause is a change to shared code, to the theme or to the kit.
        </p>
      )}
      {video.head.changed && (
        <p className="text-kumo-subtle">
          The title, the description, the voice, the music, the title card or the thumbnail changed.
          {codeMode && (
            <code className="ml-2 text-[12px]">
              {short(video.head.before)} → {short(video.head.after)}
            </code>
          )}
        </p>
      )}
      <ul className="flex flex-col">
        {video.chapters.map((chapter) => (
          <Chapter key={chapter.id} capabilities={capabilities} chapter={chapter} codeMode={codeMode} many={many} />
        ))}
      </ul>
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
        capabilities={capabilities}
        {...pageLink(video.href)}
        className="font-medium text-kumo-link hover:underline"
      >
        {video.title}
      </Link>
    );
  return (
    <li className={VIDEO_ROW}>
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        <div className={VIDEO_HEAD}>
          <Collapsible.Trigger
            className="flex items-center text-left"
            aria-label={`${open ? "Hide" : "Show"} ${video.title}`}
          >
            <Icon name={open ? "caret-down" : "caret-right"} className="size-4 text-kumo-subtle" />
          </Collapsible.Trigger>
          {title}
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

/** The chapters of one video, as the one-video page shows them. */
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
  return (
    <ul className="flex flex-col">
      {video.chapters.map((chapter) => (
        <Chapter key={chapter.id} capabilities={capabilities} chapter={chapter} codeMode={codeMode} many={many} />
      ))}
    </ul>
  );
}

/** The head of the page of the diff of one video. */
export function VideoDiffHead({ video }: { video: VideoChange }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Text variant="heading" size="lg" as="h1">
        {video.title}
      </Text>
      <Badge variant={BADGE[video.state]}>{STATE[video.state]}</Badge>
      {video.link != null && (
        <LinkButton className="ml-auto" href={video.link} variant="secondary">
          Watch
        </LinkButton>
      )}
    </div>
  );
}

/** What a version changes from its base: `base` names the base (the published version when it is
 * absent; with code mode on, its commit). A build that runs or failed has one line. */
export function VideoChanges({
  capabilities,
  changes,
  check,
  codeMode,
  base,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  changes: Changes | null | undefined;
  check: Check;
  codeMode: boolean;
  base?: string | null | undefined;
}) {
  if (check.state !== "passed") {
    return (
      <section aria-label="Changes" className="flex flex-col gap-2">
        <Text variant="heading">Changes</Text>
        <p className="text-kumo-subtle">The changes show when the build passes.</p>
      </section>
    );
  }
  if (changes == null) return null;
  const name =
    codeMode && changes.base != null ? (
      <code>{short(changes.base)}</code>
    ) : (
      (base ?? (changes.base == null ? "nothing" : "the published version"))
    );
  return (
    <section aria-label="Changes" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Text variant="heading">Changes from {name}</Text>
        <p>{changesLine(changes)}</p>
        {changes.many && changes.aula != null && (
          <p className="text-kumo-subtle">
            Built with aula {changes.aula.to}, was {changes.aula.from}.
          </p>
        )}
        {changes.many && changes.aula == null && (
          <p className="text-kumo-subtle">The usual cause is a change to shared code, to the theme or to the kit.</p>
        )}
      </div>
      <ul className={VIDEO_LIST}>
        {changes.videos.map((video) => (
          <VideoRow key={video.id} capabilities={capabilities} video={video} codeMode={codeMode} many={changes.many} />
        ))}
      </ul>
    </section>
  );
}

/** The current state of a draft: each video of its newest passed build, with its title, its Watch
 * link and its chapters. A chapter heading plays the video from the start of the chapter. */
export function DraftVideos({
  capabilities,
  current,
  head,
  codeMode,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  current: DraftCurrent | null | undefined;
  /** The head commit of the draft. */
  head: string;
  codeMode: boolean;
}) {
  if (current == null) {
    return (
      <section aria-label="Videos" className="flex flex-col gap-2">
        <p className="text-kumo-subtle">The videos show when a build of the draft passes.</p>
      </section>
    );
  }
  return (
    <section aria-label="Videos" className="flex flex-col gap-4">
      {current.commit !== head && (
        <p className="text-kumo-subtle">
          The newest build did not pass. These are the videos of the last build that passed
          {codeMode ? (
            <>
              , <code>{short(current.commit)}</code>
            </>
          ) : null}
          .
        </p>
      )}
      <ul className={VIDEO_LIST}>
        {current.videos.map((video) => (
          <li key={video.id} className={VIDEO_ROW}>
            <div className={VIDEO_HEAD}>
              <span className="font-medium text-kumo-strong">{video.title}</span>
              {codeMode && <code className="text-[12px] text-kumo-subtle">{video.id}</code>}
              <span className="min-w-0 flex-1" />
              <span className="text-sm text-kumo-subtle">{plural(video.chapters.length, "chapter", "chapters")}</span>
              <Watch capabilities={capabilities} link={video.link} />
            </div>
            <ol className="flex flex-col px-4 pb-3">
              {video.chapters.map((chapter) => (
                <li key={chapter.id} className={CHAPTER_ROW} aria-label={`Chapter ${chapter.heading}`}>
                  <Link
                    capabilities={capabilities}
                    {...pageLink(chapter.link)}
                    className="text-kumo-link hover:underline"
                  >
                    {chapter.heading}
                  </Link>
                  {codeMode && <code className="ml-2 text-[12px] text-kumo-subtle">{chapter.id}</code>}
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </section>
  );
}
