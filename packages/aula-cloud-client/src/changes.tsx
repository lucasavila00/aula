// What a version changes, as text: the videos and chapters (new, removed, changed, unchanged),
// and the narration of each changed chapter as prose: the old and the new text of a paragraph are side by side, or one below
// the other on a phone, with the changed words marked. A reviewer who reads no code reads this section; it names videos and chapters by their titles and
// headings. Code mode adds the ids and the hashes. The server gives the paragraphs; this file only shows them.
import type { Capabilities } from "@beff/diy";
import { Badge, Collapsible, LayerCard, Link, Text } from "@cloudflare/kumo";
import { useState, type ReactNode } from "react";
import { InertiaLink } from "aula-inertia/react";
import { clockOf } from "aula-ui/clock";

import type {
  Base,
  ChapterChange,
  Changes,
  ParagraphChange,
  ParagraphText,
  VideoChange,
} from "./generated/contract.ts";
import { plural, videoRowLine } from "./page-texts.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { CommitRef } from "./git-parts.tsx";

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
const versionName = (base: Base & { readonly kind: "version" }): string => `version ${String(base.number)}`;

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
      render={<InertiaLink capabilities={capabilities} href={link} />}
    >
      Watch
    </Link>
  );
}

/** The look of the old and of the new text of a paragraph. `mark` shows on a phone, and a screen reader says `name`. */
const SIDE = {
  before: { name: "Before: ", mark: "−", paragraph: "bg-kumo-danger-tint", words: "bg-kumo-danger/30" },
  after: { name: "Now: ", mark: "+", paragraph: "bg-kumo-success-tint", words: "bg-kumo-success/30" },
} as const;

/** The time of a paragraph, its link when it has one, then its words. */
function Said({
  capabilities,
  said,
  link,
  marked,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  said: ParagraphText;
  link: string | null | undefined;
  /** The class of its changed words. */
  marked: string;
}) {
  const time = clockOf(said.seconds);
  return (
    <>
      {link != null ? (
        <InertiaLink capabilities={capabilities} href={link} className="w-10 shrink-0 text-kumo-subtle hover:underline">
          {time}
        </InertiaLink>
      ) : (
        <span className="w-10 shrink-0 text-kumo-subtle">{time}</span>
      )}
      <span className="max-w-[66ch] min-w-0 flex-1 wrap-anywhere">
        {said.text.map(({ text, changed }, at) =>
          changed ? (
            <mark key={at} className={`rounded-sm text-inherit ${marked}`}>
              {text}
            </mark>
          ) : (
            <span key={at}>{text}</span>
          ),
        )}
      </span>
    </>
  );
}

/** The old or the new text of a paragraph. */
function Side({
  capabilities,
  side,
  said,
  link,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  side: keyof typeof SIDE;
  said: ParagraphText;
  link: string | null | undefined;
}) {
  const { name, mark, paragraph, words } = SIDE[side];
  return (
    <p className={`m-0 flex gap-x-3 rounded-md px-3 py-1.5 text-[14px] leading-5 ${paragraph}`}>
      <span className="sr-only">{name}</span>
      <span aria-hidden className="hidden w-2 shrink-0 upto640:inline">
        {mark}
      </span>
      <Said capabilities={capabilities} said={said} link={link} marked={words} />
    </p>
  );
}

/** A paragraph that changed, or that is new or removed: the old text at the left and the new one at the right. On a phone, and
 * in a new or a removed chapter (`whole`), it is one column. */
function Paragraph({
  capabilities,
  paragraph: { before, after, link },
  whole,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  paragraph: ParagraphChange;
  whole: boolean;
}) {
  const old = before != null && <Side capabilities={capabilities} side="before" said={before} link={null} />;
  const now = after != null && <Side capabilities={capabilities} side="after" said={after} link={link} />;
  return (
    <div className={`grid gap-x-2 gap-y-1 ${whole ? "" : "grid-cols-2 upto640:grid-cols-1"}`}>
      {old}
      {!whole && before == null && <span className="upto640:hidden" />}
      {now}
    </div>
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
        {paragraphs.map(
          ({ after, link }, at) =>
            after != null && (
              <p key={at} className="m-0 flex gap-x-3 px-3 text-[14px] leading-5 text-kumo-subtle">
                <Said capabilities={capabilities} said={after} link={link} marked="" />
              </p>
            ),
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

function Paragraphs({
  capabilities,
  chapter: { state, paragraphs },
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  chapter: ChapterChange;
}) {
  const whole = state !== "changed";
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
    rows.push(<Paragraph key={at} capabilities={capabilities} paragraph={paragraph} whole={whole} />);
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
          render={<InertiaLink capabilities={capabilities} href={chapter.link} />}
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
        <Paragraphs capabilities={capabilities} chapter={chapter} />
      </li>
    );
  }
  return (
    <li className={CHAPTER_ROW} aria-label={`Chapter ${chapter.heading}`}>
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        {heading}
        <Collapsible.Panel className="flex flex-col gap-2 pt-2">
          <Paragraphs capabilities={capabilities} chapter={chapter} />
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
        render={<InertiaLink capabilities={capabilities} href={video.href} />}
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
  org,
  address,
  changes,
  codeMode,
  base,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  org: string;
  address: string;
  changes: Changes | null | undefined;
  codeMode: boolean;
  base: Base;
}) {
  if (changes == null) {
    return (
      <section aria-label="Changes" className="flex flex-col gap-2">
        <Text variant="heading">Changes</Text>
        <Text variant="secondary">The changes show when the videos are ready.</Text>
      </section>
    );
  }
  return (
    <section aria-label="Changes" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Text variant="heading">
          {changesHeading(base)}
          {codeMode && base.kind === "version" && (
            <>
              {" "}
              <CommitRef capabilities={capabilities} org={org} address={address} commit={base.commit} />
            </>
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
