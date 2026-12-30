// What a version changes, as text: one line that counts the videos, then a group for each kind (added, removed, changed,
// unchanged), then the project. A changed video says what is not the same, and has the narration of each changed chapter as
// prose: the old and the new text of a paragraph are side by side, or one below the other on a phone, with the changed words
// marked. A reviewer who reads no code reads this section; it names videos and chapters by their titles and headings. Code
// mode adds the ids and the hashes. The server gives the changes; this file only shows them.
// The page has the text of each closed part (`hiddenUntilFound`), so the find of the browser opens the part. Such a panel has
// no layout class of its own: a `display` or a padding would show while it is closed.
import type { Capabilities } from "@beff/diy";
import { Badge, Collapsible, Link, Text } from "@cloudflare/kumo";
import { MinusIcon, PencilSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { InertiaLink } from "./inertia/react.tsx";
import { clockOf } from "aula-ui/clock";

import type {
  ChangeSpan,
  Base,
  BeforeAfter,
  ChangeState,
  ChapterChange,
  Changes,
  ParagraphChange,
  ParagraphText,
  ProjectChange,
  VideoChange,
} from "./generated/contract.ts";
import { chapterLine, PLAYLIST_PART, playlistLine, plural, VIDEO_PART, videoRowLine } from "./page-texts.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { CommitRef } from "./git-parts.tsx";
import { Marked } from "./marked.tsx";
import { ClosedRowsPart, RowsPart } from "./part.tsx";

const KIND = {
  added: { word: "Added", variant: "success", Icon: PlusIcon },
  removed: { word: "Removed", variant: "error", Icon: MinusIcon },
  changed: { word: "Changed", variant: "warning", Icon: PencilSimpleIcon },
} as const;

/** What a version does to a video, a chapter or a playlist. One that is the same has no badge. */
export function ChangeBadge({ state }: { state: ChangeState }) {
  if (state === "same") return null;
  const { word, variant, Icon } = KIND[state];
  return (
    <Badge variant={variant} icon={<Icon aria-hidden="true" />} className="flex-none">
      {word}
    </Badge>
  );
}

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

/** One video, or one part of the project, in the list of its group. */
const ROW = "border-b border-kumo-hairline px-4 py-3 last:border-b-0";
/** One chapter of a video in that list. */
const CHAPTER_ROW = "border-t border-kumo-hairline py-3 first:border-t-0 first:pt-0 last:pb-0";
/** The name of a video, a chapter or a part of the project. */
const NAME = "min-w-0 font-medium wrap-anywhere text-kumo-strong";

/** The `localId` of a video or the id of a chapter, for code mode. */
const Id = ({ children }: { children: string }) => (
  <code className="min-w-0 text-[12px] wrap-anywhere text-kumo-subtle">{children}</code>
);

/** The head of each row: its name, its badge, what it says of itself, and its link. On a phone, these are three lines. */
function RowHead({
  name,
  ids,
  state,
  line,
  link,
}: {
  name: ReactNode;
  /** Its id and its hashes, in code mode. */
  ids?: readonly string[] | null | undefined;
  state: ChangeState;
  line?: string | null | undefined;
  link?: ReactNode | null | undefined;
}) {
  const says = line != null && line !== "";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div className="flex max-w-full min-w-0 items-center gap-2 upto640:basis-full">{name}</div>
      {ids != null && (
        <div className="flex max-w-full min-w-0 flex-wrap gap-x-3 upto640:basis-full">
          {ids.map((id) => (
            <Id key={id}>{id}</Id>
          ))}
        </div>
      )}
      <ChangeBadge state={state} />
      {(says || link != null) && (
        <div
          className={`ml-auto flex max-w-full min-w-0 items-center gap-x-3 ${says ? "upto640:ml-0 upto640:basis-full" : ""}`}
        >
          {says && <span className="min-w-0 text-sm text-kumo-subtle">{line}</span>}
          {link != null && <span className="ml-auto flex-none">{link}</span>}
        </div>
      )}
    </div>
  );
}

/** The old and the new text of a part that is not the same. */
function OldAndNew({
  name,
  sides: { before, after },
}: {
  /** Null when the row says it. */
  name: string | null | undefined;
  sides: BeforeAfter;
}) {
  if (before == null && after == null) return null;
  return (
    <p className="m-0 text-[14px] leading-5 wrap-anywhere">
      {name != null && <span className="text-kumo-subtle">{name}: </span>}
      {before ?? "none"} → {after ?? "none"}
    </p>
  );
}

/** The link that plays a video from the place of `link`. */
function Watch({
  capabilities,
  link,
  children,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  link: string;
  /** The words, when they are not only "Watch". */
  children?: string | null | undefined;
}) {
  return (
    <Link
      variant="plain"
      className="flex-none text-sm pointer-coarse:min-h-10"
      render={<InertiaLink capabilities={capabilities} href={link} />}
    >
      {children ?? "Watch"}
    </Link>
  );
}

/** The look of the old and of the new text of a paragraph, here and in an issue or a comment (feedback-place.tsx). A screen reader says `name` in the place of `mark`. */
export const SIDE = {
  before: { name: "Before: ", mark: "−", paragraph: "bg-kumo-danger-tint", words: "bg-kumo-danger/20" },
  after: { name: "Now: ", mark: "+", paragraph: "bg-kumo-success-tint", words: "bg-kumo-success/20" },
} as const;

/** The words of the old or of the new text. Those that changed have a mark. */
export function ChangedWords({
  side,
  spans,
  words,
}: {
  readonly side?: keyof typeof SIDE | null | undefined;
  readonly spans: readonly ChangeSpan[];
  /** The words of the search of the list. */
  readonly words?: readonly string[] | null | undefined;
}) {
  return spans.map(({ text, changed }, at) => {
    const part = <Marked text={text} words={words} />;
    return changed && side != null ? (
      <mark key={at} className={`rounded-sm text-inherit ${SIDE[side].words}`}>
        {part}
      </mark>
    ) : (
      <span key={at}>{part}</span>
    );
  });
}

/** The box of the old or of the new text. */
export function ChangeSide({ side, children }: { readonly side: keyof typeof SIDE; readonly children: ReactNode }) {
  const { name, mark, paragraph } = SIDE[side];
  return (
    <p className={`m-0 flex gap-x-3 rounded-md px-3 py-2 text-[14px] leading-5 ${paragraph}`}>
      <span className="sr-only">{name}</span>
      <span aria-hidden className="w-2 shrink-0">
        {mark}
      </span>
      {children}
    </p>
  );
}

/** The time of a paragraph, its link when it has one, then its words. */
function Said({
  capabilities,
  said,
  link,
  side,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  said: ParagraphText;
  link: string | null | undefined;
  /** Null: its words did not change. */
  side?: keyof typeof SIDE | null | undefined;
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
        <ChangedWords side={side} spans={said.text} />
      </span>
    </>
  );
}

/** A paragraph that changed, or that is added or removed: the old text at the left and the new one at the right. On a phone,
 * and in an added or a removed chapter (`whole`), it is one column. */
function Paragraph({
  capabilities,
  paragraph: { before, after, link },
  whole,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  paragraph: ParagraphChange;
  whole: boolean;
}) {
  const old = before != null && (
    <ChangeSide side="before">
      <Said capabilities={capabilities} side="before" said={before} link={null} />
    </ChangeSide>
  );
  const now = after != null && (
    <ChangeSide side="after">
      <Said capabilities={capabilities} side="after" said={after} link={link} />
    </ChangeSide>
  );
  return (
    <div className={`grid gap-x-2 gap-y-1 ${whole ? "" : "grid-cols-2 upto640:grid-cols-1"}`}>
      {old}
      {!whole && before == null && <span className="upto640:hidden" />}
      {now}
    </div>
  );
}

/** Paragraphs with no mark: they are the same, or their video is added or removed as a whole. */
function PlainParagraphs({
  capabilities,
  paragraphs,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  paragraphs: readonly ParagraphChange[];
}) {
  return paragraphs.map(({ before, after, link }, at) => {
    const said = after ?? before;
    return (
      said != null && (
        <p key={at} className="m-0 flex gap-x-3 px-3 text-[14px] leading-5 text-kumo-subtle">
          <Said capabilities={capabilities} said={said} link={link} />
        </p>
      )
    );
  });
}

/** Paragraphs or chapters next to each other that are the same: one closed line, that opens to them. */
function SameRun({ count, children }: { count: string; children: ReactNode }) {
  return (
    <Collapsible.Root>
      <Collapsible.DefaultTrigger className="min-h-7 text-kumo-subtle">{`${count} unchanged`}</Collapsible.DefaultTrigger>
      <Collapsible.Panel hiddenUntilFound>
        <div className="flex flex-col gap-2 pt-2">{children}</div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

/** `items` in their order: those next to each other that are the same are one list, and each other one is alone. */
function runsOf<Item extends { readonly state: ChangeState }>(items: readonly Item[]): (Item | Item[])[] {
  const runs: (Item | Item[])[] = [];
  for (const item of items) {
    const last = runs.at(-1);
    if (item.state !== "same") runs.push(item);
    else if (Array.isArray(last)) last.push(item);
    else runs.push([item]);
  }
  return runs;
}

function Paragraphs({
  capabilities,
  chapter: { state, paragraphs },
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  chapter: ChapterChange;
}) {
  if (paragraphs.length === 0) return <Text variant="secondary">This chapter has no narration.</Text>;
  return (
    <div className="flex flex-col gap-2">
      {runsOf(paragraphs).map((run, at) =>
        Array.isArray(run) ? (
          <SameRun key={at} count={plural(run.length, "paragraph", "paragraphs")}>
            <PlainParagraphs capabilities={capabilities} paragraphs={run} />
          </SameRun>
        ) : (
          <Paragraph key={at} capabilities={capabilities} paragraph={run} whole={state !== "changed"} />
        ),
      )}
    </div>
  );
}

/** An added, a removed or a changed chapter of a changed video. The text of a removed one is closed. */
function Chapter({
  capabilities,
  chapter,
  codeMode,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  chapter: ChapterChange;
  codeMode: boolean;
}) {
  const { id, heading, oldHeading, state, parts, fingerprint, link } = chapter;
  const removed = state === "removed";
  const hashes = `${short(fingerprint.before)} → ${short(fingerprint.after)}`;
  const head = (
    <RowHead
      name={
        removed ? (
          <Collapsible.DefaultTrigger className="min-h-7 min-w-0 text-left wrap-anywhere">
            {heading}
          </Collapsible.DefaultTrigger>
        ) : (
          <span className={NAME}>{heading}</span>
        )
      }
      ids={codeMode ? [id, ...(state === "changed" ? [hashes] : [])] : null}
      state={state}
      line={chapterLine(chapter)}
      link={
        link == null ? null : (
          <Watch capabilities={capabilities} link={link}>
            Watch the chapter
          </Watch>
        )
      }
    />
  );
  const says = state !== "changed" || parts.includes("narration");
  const paragraphs = says && <Paragraphs capabilities={capabilities} chapter={chapter} />;
  return (
    <li className={`flex flex-col gap-2 ${CHAPTER_ROW}`} aria-label={`Chapter ${heading}`}>
      {removed ? (
        <Collapsible.Root>
          {head}
          <Collapsible.Panel hiddenUntilFound>
            <div className="pt-2">{paragraphs}</div>
          </Collapsible.Panel>
        </Collapsible.Root>
      ) : (
        <>
          {head}
          {oldHeading != null && <OldAndNew name="Heading" sides={{ before: oldHeading, after: heading }} />}
          {paragraphs}
        </>
      )}
    </li>
  );
}

/** What an open video shows: the headings and the text of an added or a removed one. Of a changed one, the old and the new
 * text of its parts, then its chapters. */
export function VideoBody({
  capabilities,
  video: { state, parts, chapters },
  codeMode,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  video: VideoChange;
  codeMode: boolean;
}) {
  if (state === "added" || state === "removed")
    return (
      <ul className="flex flex-col gap-3">
        {chapters.map(({ id, heading, paragraphs }) => (
          <li key={id} className="flex flex-col gap-2" aria-label={`Chapter ${heading}`}>
            <div className="flex items-center gap-2">
              <span className={NAME}>{heading}</span>
              {codeMode && <Id>{id}</Id>}
            </div>
            <PlainParagraphs capabilities={capabilities} paragraphs={paragraphs} />
          </li>
        ))}
      </ul>
    );
  const texts = parts.filter(({ before, after }) => before != null || after != null);
  return (
    <div className="flex flex-col gap-3">
      {texts.length > 0 && (
        <div className="flex flex-col gap-1">
          {texts.map((sides) => (
            <OldAndNew key={sides.part} name={VIDEO_PART[sides.part]} sides={sides} />
          ))}
        </div>
      )}
      <ul className="flex flex-col">
        {runsOf(chapters).map((run) =>
          Array.isArray(run) ? (
            <li key={run[0]?.id} className={CHAPTER_ROW}>
              <SameRun count={plural(run.length, "chapter", "chapters")}>
                {run.map(({ id, heading }) => (
                  <span key={id} className="flex items-center gap-2 px-3 text-[14px] leading-5 text-kumo-subtle">
                    <span className="min-w-0 wrap-anywhere">{heading}</span>
                    {codeMode && <Id>{id}</Id>}
                  </span>
                ))}
              </SameRun>
            </li>
          ) : (
            <Chapter key={run.id} capabilities={capabilities} chapter={run} codeMode={codeMode} />
          ),
        )}
      </ul>
    </div>
  );
}

function VideoRow({
  capabilities,
  video,
  codeMode,
  startOpen,
}: {
  capabilities: Capabilities<CloudInertiaCapability>;
  video: VideoChange;
  codeMode: boolean;
  startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <li className={ROW} aria-label={video.title}>
      <Collapsible.Root open={open} onOpenChange={setOpen}>
        <RowHead
          name={
            <>
              {video.href == null ? (
                <span className={NAME}>{video.title}</span>
              ) : (
                <Link
                  variant="plain"
                  className="min-w-0 font-medium wrap-anywhere"
                  render={<InertiaLink capabilities={capabilities} href={video.href} />}
                >
                  {video.title}
                </Link>
              )}
              <Collapsible.DefaultTrigger className="relative -m-1.5 flex-none gap-0 p-1.5">
                <span className="sr-only">{`${open ? "Hide" : "Show"} ${video.title}`}</span>
              </Collapsible.DefaultTrigger>
            </>
          }
          ids={codeMode ? [video.localId] : null}
          state={video.state}
          line={videoRowLine(video)}
          link={video.link == null ? null : <Watch capabilities={capabilities} link={video.link} />}
        />
        <Collapsible.Panel hiddenUntilFound>
          <div className="pt-3 medium:pl-4">
            <div className="border-t border-kumo-hairline pt-3">
              <VideoBody capabilities={capabilities} video={video} codeMode={codeMode} />
            </div>
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  );
}

/** The changes of the project: its description, the order of its playlists, and each playlist that is not the same. */
function ProjectRows({ project: { description, playlistOrder, playlists } }: { project: ProjectChange }) {
  return (
    <ul>
      {description != null && (
        <li className={`flex flex-col gap-2 ${ROW}`}>
          <RowHead name={<span className={NAME}>Description of the project</span>} state="changed" />
          <OldAndNew name={null} sides={description} />
        </li>
      )}
      {playlistOrder && (
        <li className={ROW}>
          <RowHead name={<span className={NAME}>Order of the playlists</span>} state="changed" />
        </li>
      )}
      {playlists.map((playlist) => (
        <li key={playlist.id} className={`flex flex-col gap-2 ${ROW}`}>
          <RowHead
            name={<span className={NAME}>{`Playlist ${playlist.title}`}</span>}
            state={playlist.state}
            line={playlistLine(playlist)}
          />
          {playlist.parts.map((sides) => (
            <OldAndNew key={sides.part} name={PLAYLIST_PART[sides.part]} sides={sides} />
          ))}
        </li>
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
        <Text variant="heading" as="h2">
          Changes
        </Text>
        <Text variant="secondary">The changes show when the videos are ready.</Text>
      </section>
    );
  }
  const same = changes.videos.filter((video) => video.state === "same");
  return (
    <section aria-label="Changes" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Text variant="heading" as="h2">
          {changesHeading(base)}
          {codeMode && base.kind === "version" && (
            <>
              {" "}
              <CommitRef capabilities={capabilities} org={org} address={address} commit={base.commit} />
            </>
          )}
        </Text>
        <p>{changes.line}</p>
      </div>
      {(["added", "removed", "changed"] as const).map((state) => {
        const videos = changes.videos.filter((video) => video.state === state);
        return (
          videos.length > 0 && (
            <RowsPart key={state} level={3} title={KIND[state].word} count={String(videos.length)}>
              <ul>
                {videos.map((video) => (
                  <VideoRow
                    key={video.linkId}
                    capabilities={capabilities}
                    video={video}
                    codeMode={codeMode}
                    startOpen={state === "changed" && !changes.many}
                  />
                ))}
              </ul>
            </RowsPart>
          )
        );
      })}
      {same.length > 0 && (
        <ClosedRowsPart level={3} title="Unchanged" count={String(same.length)}>
          <ul>
            {same.map(({ linkId, title }) => (
              <li key={linkId} className={`wrap-anywhere text-kumo-subtle ${ROW}`}>
                {title}
              </li>
            ))}
          </ul>
        </ClosedRowsPart>
      )}
      {changes.project != null && (
        <RowsPart level={3} title="Project">
          <ProjectRows project={changes.project} />
        </RowsPart>
      )}
    </section>
  );
}
