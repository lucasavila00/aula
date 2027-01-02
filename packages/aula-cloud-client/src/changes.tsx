// What a version changes, as text: one line that counts the videos, then a group for each kind (added, removed, changed,
// unchanged), then the project. A changed video says what is not the same, and has the narration of each changed chapter as
// prose: the old and the new text of a paragraph are side by side, or one below the other on a phone, with the changed words
// marked. A reviewer who reads no code reads this section; it names videos and chapters by their titles and headings. Code
// mode adds the ids and the hashes. The server gives the changes; this file only shows them.
// The page has the text of each closed part (`hiddenUntilFound`), so the find of the browser opens the part. Such a panel has
// no layout class of its own: a `display` or a padding would show while it is closed.
import type { Capabilities } from "@beff/diy";
import { Badge, Collapsible, Text } from "@cloudflare/kumo";
import { MinusIcon, PencilSimpleIcon, PlusIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { clockOf } from "aula-ui/clock";
import { countText } from "aula-ui/numbers";
import { fill } from "aula-ui/ui-catalog";

import type {
  ChangeSpan,
  Base,
  BeforeAfter,
  ChangeState,
  ChapterChange,
  Changes,
  ParagraphChange,
  ChangeText,
  ProjectChange,
  VideoChange,
} from "./generated/contract.ts";
import { chapterLine, chaptersAre, changesLine, playlistLine, sameParagraphs, videoRowLine } from "./page-texts.ts";
import type { CloudInertiaCapability } from "./capabilities.ts";
import { CommitRef } from "./git-parts.tsx";
import { Marked } from "./marked.tsx";
import { PageLink } from "./page-link.tsx";
import { ClosedRowsPart, RowsPart } from "./part.tsx";
import type { CloudStrings } from "./ui-catalog/index.ts";

const KIND = {
  added: { variant: "success", Icon: PlusIcon },
  removed: { variant: "error", Icon: MinusIcon },
  changed: { variant: "warning", Icon: PencilSimpleIcon },
} as const;

/** What gives the word of a badge: `badges` is for a video or a chapter, `projectBadges` for a part of the project. */
type Badges = keyof Pick<CloudStrings["changes"], "badges" | "projectBadges">;

/** What a version does to a video, a chapter or a playlist. One that is the same has no badge. */
export function ChangeBadge({
  strings,
  state,
  badges,
}: {
  readonly strings: CloudStrings;
  state: ChangeState;
  badges?: Badges | null | undefined;
}) {
  if (state === "same") return null;
  const { variant, Icon } = KIND[state];
  return (
    <Badge variant={variant} icon={<Icon aria-hidden="true" />} className="flex-none">
      {strings.changes[badges ?? "badges"][state]}
    </Badge>
  );
}

const short = (hash: string | null | undefined): string => (hash == null ? "—" : hash.slice(0, 7));

/** The heading of the changes from a base. */
export const changesHeading = ({ changes }: CloudStrings, base: Base): string =>
  base.kind === "version"
    ? fill(changes.from, { number: base.number })
    : base.kind === "first"
      ? changes.first
      : changes.changes;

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
  strings,
  name,
  ids,
  state,
  badges,
  line,
  link,
}: {
  readonly strings: CloudStrings;
  name: ReactNode;
  /** Its id and its hashes, in code mode. */
  ids?: readonly string[] | null | undefined;
  state: ChangeState;
  badges?: Badges | null | undefined;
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
      <ChangeBadge strings={strings} state={state} badges={badges} />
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
  strings,
  name,
  sides: { before, after },
}: {
  readonly strings: CloudStrings;
  /** Null when the row says it. */
  name: string | null | undefined;
  sides: BeforeAfter;
}) {
  if (before == null && after == null) return null;
  return (
    <p className="m-0 text-[14px] leading-5 wrap-anywhere">
      {name != null && <span className="text-kumo-subtle">{name}: </span>}
      {before ?? strings.changes.noText} → {after ?? strings.changes.noText}
    </p>
  );
}

/** The link that plays a video from the place of `link`. */
function Watch({
  capabilities,
  strings,
  link,
  children,
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  link: string;
  /** The words, when they are not only "Watch". */
  children?: string | null | undefined;
}) {
  return (
    <PageLink capabilities={capabilities} href={link} className="flex-none text-sm pointer-coarse:min-h-10">
      {children ?? strings.changes.watch}
    </PageLink>
  );
}

/** The look of the old and of the new text of a paragraph, here and in an issue or a comment (feedback-place.tsx). A screen reader says `before` or `now` of the catalog in the place of `mark`. */
export const SIDE = {
  before: { label: "before", mark: "−", paragraph: "bg-kumo-danger-tint", words: "bg-kumo-danger/20" },
  after: { label: "now", mark: "+", paragraph: "bg-kumo-success-tint", words: "bg-kumo-success/20" },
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
export function ChangeSide({
  strings,
  side,
  children,
}: {
  readonly strings: CloudStrings;
  readonly side: keyof typeof SIDE;
  readonly children: ReactNode;
}) {
  const { label, mark, paragraph } = SIDE[side];
  return (
    <p className={`m-0 flex gap-x-3 rounded-md px-3 py-2 text-[14px] leading-5 ${paragraph}`}>
      <span className="sr-only">{strings.changes[label]}</span>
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
  said: ChangeText;
  link: string | null | undefined;
  /** Null: its words did not change. */
  side?: keyof typeof SIDE | null | undefined;
}) {
  const time = clockOf(said.seconds);
  return (
    <>
      {link != null ? (
        <PageLink capabilities={capabilities} href={link} className="w-10 shrink-0 text-kumo-subtle">
          {time}
        </PageLink>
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
  strings,
  paragraph: { before, after, link },
  whole,
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  paragraph: ParagraphChange;
  whole: boolean;
}) {
  const old = before != null && (
    <ChangeSide strings={strings} side="before">
      <Said capabilities={capabilities} side="before" said={before} link={null} />
    </ChangeSide>
  );
  const now = after != null && (
    <ChangeSide strings={strings} side="after">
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
function SameRun({ line, children }: { line: string; children: ReactNode }) {
  return (
    <Collapsible.Root>
      <Collapsible.DefaultTrigger className="min-h-7 text-kumo-subtle">{line}</Collapsible.DefaultTrigger>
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
  strings,
  chapter: { state, paragraphs },
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  chapter: ChapterChange;
}) {
  if (paragraphs.length === 0) return <Text variant="secondary">{strings.changes.noNarration}</Text>;
  return (
    <div className="flex flex-col gap-2">
      {runsOf(paragraphs).map((run, at) =>
        Array.isArray(run) ? (
          <SameRun key={at} line={sameParagraphs(strings, run.length)}>
            <PlainParagraphs capabilities={capabilities} paragraphs={run} />
          </SameRun>
        ) : (
          <Paragraph
            key={at}
            capabilities={capabilities}
            strings={strings}
            paragraph={run}
            whole={state !== "changed"}
          />
        ),
      )}
    </div>
  );
}

/** An added, a removed or a changed chapter of a changed video. The text of a removed one is closed. */
function Chapter({
  capabilities,
  strings,
  chapter,
  codeMode,
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  chapter: ChapterChange;
  codeMode: boolean;
}) {
  const { id, heading, oldHeading, state, parts, fingerprint, link } = chapter;
  const removed = state === "removed";
  const hashes = `${short(fingerprint.before)} → ${short(fingerprint.after)}`;
  const head = (
    <RowHead
      strings={strings}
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
      line={chapterLine(strings, chapter)}
      link={
        link == null ? null : (
          <Watch capabilities={capabilities} strings={strings} link={link}>
            {strings.changes.watchChapter}
          </Watch>
        )
      }
    />
  );
  const says = state !== "changed" || parts.includes("narration");
  const paragraphs = says && <Paragraphs capabilities={capabilities} strings={strings} chapter={chapter} />;
  return (
    <li className={`flex flex-col gap-2 ${CHAPTER_ROW}`} aria-label={fill(strings.changes.chapter, { heading })}>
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
          {oldHeading != null && (
            <OldAndNew
              strings={strings}
              name={strings.changes.heading}
              sides={{ before: oldHeading, after: heading }}
            />
          )}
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
  strings,
  video: { state, parts, chapters },
  codeMode,
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  video: VideoChange;
  codeMode: boolean;
}) {
  if (state === "added" || state === "removed")
    return (
      <ul className="flex flex-col gap-3">
        {chapters.map(({ id, heading, paragraphs }) => (
          <li key={id} className="flex flex-col gap-2" aria-label={fill(strings.changes.chapter, { heading })}>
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
            <OldAndNew strings={strings} key={sides.part} name={strings.changes.videoParts[sides.part]} sides={sides} />
          ))}
        </div>
      )}
      <ul className="flex flex-col">
        {runsOf(chapters).map((run) =>
          Array.isArray(run) ? (
            <li key={run[0]?.id} className={CHAPTER_ROW}>
              <SameRun line={chaptersAre(strings, "same", run)}>
                {run.map(({ id, heading }) => (
                  <span key={id} className="flex items-center gap-2 px-3 text-[14px] leading-5 text-kumo-subtle">
                    <span className="min-w-0 wrap-anywhere">{heading}</span>
                    {codeMode && <Id>{id}</Id>}
                  </span>
                ))}
              </SameRun>
            </li>
          ) : (
            <Chapter key={run.id} capabilities={capabilities} strings={strings} chapter={run} codeMode={codeMode} />
          ),
        )}
      </ul>
    </div>
  );
}

function VideoRow({
  capabilities,
  strings,
  video,
  codeMode,
  startOpen,
}: {
  readonly strings: CloudStrings;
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
          strings={strings}
          name={
            <>
              {video.href == null ? (
                <span className={NAME}>{video.title}</span>
              ) : (
                <PageLink capabilities={capabilities} href={video.href} className="min-w-0 font-medium wrap-anywhere">
                  {video.title}
                </PageLink>
              )}
              <Collapsible.DefaultTrigger className="relative -m-1.5 flex-none gap-0 p-1.5">
                <span className="sr-only">
                  {fill(open ? strings.changes.hide : strings.changes.show, { title: video.title })}
                </span>
              </Collapsible.DefaultTrigger>
            </>
          }
          ids={codeMode ? [video.localId] : null}
          state={video.state}
          line={videoRowLine(strings, video)}
          link={video.link == null ? null : <Watch capabilities={capabilities} strings={strings} link={video.link} />}
        />
        <Collapsible.Panel hiddenUntilFound>
          <div className="pt-3 medium:pl-4">
            <div className="border-t border-kumo-hairline pt-3">
              <VideoBody capabilities={capabilities} strings={strings} video={video} codeMode={codeMode} />
            </div>
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </li>
  );
}

/** The changes of the project: its description, the order of its playlists, and each playlist that is not the same. */
function ProjectRows({
  strings,
  project: { description, playlistOrder, playlists },
}: {
  readonly strings: CloudStrings;
  project: ProjectChange;
}) {
  return (
    <ul>
      {description != null && (
        <li className={`flex flex-col gap-2 ${ROW}`}>
          <RowHead
            strings={strings}
            name={<span className={NAME}>{strings.changes.projectDescription}</span>}
            state="changed"
            badges="projectBadges"
          />
          <OldAndNew strings={strings} name={null} sides={description} />
        </li>
      )}
      {playlistOrder && (
        <li className={ROW}>
          <RowHead
            strings={strings}
            name={<span className={NAME}>{strings.changes.playlistOrder}</span>}
            state="changed"
            badges="projectBadges"
          />
        </li>
      )}
      {playlists.map((playlist) => (
        <li key={playlist.id} className={`flex flex-col gap-2 ${ROW}`}>
          <RowHead
            strings={strings}
            name={<span className={NAME}>{fill(strings.changes.playlist, { title: playlist.title })}</span>}
            state={playlist.state}
            badges="projectBadges"
            line={playlistLine(strings, playlist)}
          />
          {playlist.parts.map((sides) => (
            <OldAndNew
              strings={strings}
              key={sides.part}
              name={strings.changes.playlistParts[sides.part]}
              sides={sides}
            />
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
  strings,
  org,
  address,
  changes,
  codeMode,
  base,
}: {
  readonly strings: CloudStrings;
  capabilities: Capabilities<CloudInertiaCapability>;
  org: string;
  address: string;
  changes: Changes | null | undefined;
  codeMode: boolean;
  base: Base;
}) {
  if (changes == null) {
    return (
      <section aria-label={strings.changes.changes} className="flex flex-col gap-2">
        <Text variant="heading" as="h2">
          {strings.changes.changes}
        </Text>
        <Text variant="secondary">{strings.changes.whenReady}</Text>
      </section>
    );
  }
  const same = changes.videos.filter((video) => video.state === "same");
  return (
    <section aria-label={strings.changes.changes} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Text variant="heading" as="h2">
          {changesHeading(strings, base)}
          {codeMode && base.kind === "version" && (
            <>
              {" "}
              <CommitRef capabilities={capabilities} org={org} address={address} branch="main" commit={base.commit} />
            </>
          )}
        </Text>
        <p>{changesLine(strings, base, changes)}</p>
      </div>
      {(["added", "removed", "changed"] as const).map((state) => {
        const videos = changes.videos.filter((video) => video.state === state);
        return (
          videos.length > 0 && (
            <RowsPart
              key={state}
              level={3}
              title={strings.changes.groups[state]}
              count={countText(videos.length, strings)}
            >
              <ul>
                {videos.map((video) => (
                  <VideoRow
                    key={video.linkId}
                    capabilities={capabilities}
                    strings={strings}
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
        <ClosedRowsPart level={3} title={strings.changes.groups.same} count={countText(same.length, strings)}>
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
        <RowsPart level={3} title={strings.changes.project}>
          <ProjectRows strings={strings} project={changes.project} />
        </RowsPart>
      )}
    </section>
  );
}
