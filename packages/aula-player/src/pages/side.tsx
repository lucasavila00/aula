// The side column of the page (#1202, #1260, #1281, #1393): one set of components for each view. It has
// the link "All videos" (back to the root of the site), the playlist box (the videos of the
// series of the video), then the title block of the video (its title, its notice when it has one (`theme.picture.notice`),
// then the view switch with its MD segment), the errors, then the parts of the video: in the player, the tabs
// (Chapters, Transcript) and the panel of the selected tab; in the article, the list of its
// chapters, each a link to its section. The island (view.ts) keeps what it shows in the store
// `side` of the page's capabilities, and the UI state (src/ui/state.ts) has the tab and the playlist box: each
// component selects the fields that it shows (`useSelector`).
//
// In the player, the panel is the one box with its own scroll. It scrolls itself (never the page)
// to keep the current chapter, block or video in view (`useReveal` of dom-effects.ts). The list of
// the article is a part of the page, but in the two columns of the wide layout (`ArticleChapters`).
// Each element has its look in Tailwind classes, from the tokens of the page (`@theme` of
// app.css); the class names without a utility (`side`, `row`, `playlist`…) name the parts for the
// tests.

import { Link, useMatches } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { Fragment, type KeyboardEvent, type ReactNode, type Ref, useRef } from "react";

import type { Capabilities } from "@beff/diy";

import {
  chapterLabel,
  chapterNumber,
  plural,
  shownAt,
  titleOf,
  fill,
  type UiStrings,
  type Video,
  type ViewName,
  viewLabel,
  viewOf,
  VIEWS,
} from "aula-site";

import type { PlaybackCapability, SideCapability, StringsCapability, UiCapability } from "../shell.ts";
import type { Transcribed } from "../player.ts";
import { clock } from "../timeline.ts";
import { diagnosticText } from "../build/protocol.ts";
import { isTabKey, type ListPanel, TABS } from "../ui/state.ts";
import { useReveal } from "./dom-effects.ts";
import { AllVideos, useSiteRoot } from "./library.tsx";
import type { ViewData } from "./router.tsx";

/** The view of the URL, its video and its data: the route that matches last has them (router.tsx). */
function shownView(leaf: { params: object; loaderData?: ViewData | undefined | null } | undefined | null): {
  video: string | null | undefined;
  data: ViewData;
} {
  const data = leaf?.loaderData;
  if (leaf == null || data == null) throw new Error("the side column shows before the data of its view");
  const params: Partial<Record<string, string>> = leaf.params;
  return { video: params["video"], data };
}

/** The route path of the view `view` of a video. */
const routeOf = (view: ViewName) => `/$video/${viewOf(view).path}` as const;

/** A link of a view is current (`aria-current="page"`, the router's own) on the URL of its view,
 * at any section. */
const EXACT = { exact: true, includeHash: false };

/** A link to a section of the article is current on the URL of that section. */
const SECTION = { exact: true, includeHash: true };

/** The look of each row of a list (a video or a chapter): a lead (a number), a title on one line,
 * a second line, and a trail (the length of a chapter). The chosen row (`aria-current`) is in the
 * accent on the soft accent. */
const ROW =
  "row group grid min-h-12 w-full cursor-pointer grid-cols-(--aula-row-columns) items-center gap-x-aula-3 rounded-m px-aula-3 py-aula-1 text-left text-row leading-tight no-underline hover:not-aria-[current]:bg-page-hover aria-[current]:bg-accent-soft aria-[current]:font-semibold aria-[current]:text-accent";

/** The inside of a row: the lead `lead`, the title, the line `sub` under it (none: no line), and
 * the trail `trail` (none: none). */
function RowInside(props: {
  lead: string;
  title: string;
  sub?: ReactNode | null | undefined;
  trail?: string | null | undefined;
}) {
  return (
    <>
      <span className="lead text-page-fg-2 tabular-nums group-aria-[current]:text-inherit">
        {props.lead === "" ? null : <span className="number">{props.lead}</span>}
      </span>
      <span className="text flex min-w-0 flex-col">
        <span className="title truncate">{props.title}</span>
        {props.sub}
      </span>
      {props.trail == null ? null : (
        <span className="trail text-meta text-page-fg-2 tabular-nums group-aria-[current]:text-inherit">
          {props.trail}
        </span>
      )}
    </>
  );
}

/** The look of the line under the title of a row, but its colour; in the chosen row it has the
 * colour of the row. */
const SUB = "sub truncate text-note group-aria-[current]:text-inherit";

/** The rows of the videos `videos` of a series, with the chosen video marked; `currentRef` gets
 * the row of the chosen video. Each row has the number of the video in its series, its title and
 * its count of chapters. A row is a button in the player (a click plays the video there), and a
 * link in another view: to the same view of the video, else to its player. */
function VideoItems({
  capabilities,
  videos,
  chosen: picked,
  view,
  currentRef,
}: {
  capabilities: Capabilities<StringsCapability | PlaybackCapability>;
  videos: readonly Video[];
  chosen: string | null | undefined;
  view: ViewName;
  currentRef: { current: HTMLElement | null | undefined };
}) {
  /** Keeps the row of the chosen video. */
  const keep = (element: HTMLElement | null | undefined): void => {
    currentRef.current = element;
  };
  return videos.map((video, index) => {
    const lead = `${String(index + 1)}.`;
    const label = `${lead} ${video.title}`;
    const described = `video-chapters-${String(index)}`;
    const chosen = video.id === picked;
    const inside = (
      <RowInside
        lead={lead}
        title={video.title}
        sub={
          <span className={`${SUB} chapters-count text-page-fg-2`} aria-hidden="true" id={described}>
            {fill(plural(capabilities.strings.library.chaptersCount, video.chapters, capabilities.strings.language), {
              count: video.chapters,
            })}
          </span>
        }
      />
    );
    return (
      <li key={video.id}>
        {view === "video" ? (
          <button
            type="button"
            ref={chosen ? keep : undefined}
            className={ROW}
            data-id={video.id}
            aria-label={label}
            aria-describedby={described}
            aria-current={chosen ? "true" : undefined}
            onClick={() => {
              capabilities.playback.choose(video.id);
            }}
          >
            {inside}
          </button>
        ) : (
          <Link
            to={routeOf(video.views.includes(view) ? view : "video")}
            params={{ video: video.id }}
            activeOptions={EXACT}
            ref={chosen ? keep : undefined}
            className={ROW}
            data-id={video.id}
            aria-label={label}
            aria-describedby={described}
          >
            {inside}
          </Link>
        )}
      </li>
    );
  });
}

/** The look of a link of the view switch: the open view is filled in the accent. */
const SEGMENT =
  "flex min-h-control items-center justify-center border-page-line text-switch font-bold text-page-fg no-underline not-first:border-l focus-visible:-outline-offset-2 hover:not-aria-[current]:bg-page-hover aria-[current=page]:bg-accent aria-[current=page]:text-page-bg";

/** The view switch of `video` (#1260): a link for each of its views, then the MD segment (#1263),
 * a plain link to its Markdown file (when the site's paths have one), which is not a view. None
 * for a video with one view. The link of the open view is the router's active link. */
function ViewSwitch({
  capabilities,
  video,
}: {
  capabilities: Capabilities<SideCapability | StringsCapability>;
  video: Video;
}) {
  // The site root, captured when the router was made (router.tsx): the MD href is from it (the
  // site bundle's `paths`), as the links of the views are, so it resolves from every route, under
  // every base path, and against a page's `<base>` or none (the root page has none; after a move
  // in the app, a page with none has the URL of its route as its base).
  const root = useSiteRoot();
  const markdown = useSelector(
    capabilities.side,
    (side) => side.paths?.videos.find((paths) => paths.id === video.id)?.markdown?.href,
  );
  if (video.views.length < 2) return null;
  return (
    <nav
      className="views mt-aula-3 flex overflow-hidden rounded-round border border-page-line"
      aria-label={capabilities.strings.side.views}
    >
      {VIEWS.filter((view) => video.views.includes(view.name)).map(({ name }) => (
        <Link
          key={name}
          to={routeOf(name)}
          params={{ video: video.id }}
          activeOptions={EXACT}
          className={`${SEGMENT} flex-1 px-aula-4`}
        >
          {viewLabel(name, capabilities.strings.views[name])}
        </Link>
      ))}
      {markdown == null ? null : (
        <a className={`markdown ${SEGMENT} w-12 flex-none`} href={`${root}${markdown}`}>
          MD
        </a>
      )}
    </nav>
  );
}

/** The playlist box (#1260): the series of the chosen video. Its header (the title of the
 * series and the place of the video in it) opens and closes the list of its videos, in the box,
 * under it, with its own scroll. A series of one video has no box. */
function Playlist({
  capabilities,
  view,
  series,
  meta,
}: {
  capabilities: Capabilities<SideCapability | UiCapability | StringsCapability | PlaybackCapability>;
  view: ViewName;
  series: string;
  meta: string;
}) {
  const { listing, chosen } = useSelector(
    capabilities.side,
    (side) => ({ listing: side.listing, chosen: side.chosen }),
    {
      compare: shallow,
    },
  );
  const { playlist, manyVideos } = useSelector(
    capabilities.ui.state,
    (ui) => ({ playlist: ui.playlist, manyVideos: ui.manyVideos }),
    { compare: shallow },
  );
  const listRef = useRef<HTMLElement>(null);
  const currentRef = useRef<HTMLElement>(null);
  const shown = listing == null ? null : shownAt(listing, chosen);
  const listed = shown?.kind === "video" ? shown.series.videos : [];
  // The open list shows the current video: when it opens, and when the video or its list changes.
  useReveal(listRef, currentRef, playlist ? JSON.stringify([chosen, listed.length]) : null);
  return (
    <div
      className="playlist mt-aula-3 flex-none overflow-hidden rounded-lg border border-page-line bg-page-bg"
      hidden={!manyVideos}
    >
      <button
        type="button"
        className="series group flex min-h-control w-full cursor-pointer items-center gap-aula-2 bg-page-hover px-aula-3 text-left text-page-fg focus-visible:-outline-offset-2"
        aria-expanded={playlist}
        aria-controls="panel-videos"
        onClick={() => {
          capabilities.ui.send({ type: "playlist click" });
        }}
      >
        <span className="series-name min-w-0 truncate font-bold empty:hidden">{series}</span>
        <span className="video-meta flex-none text-meta text-page-fg-2 empty:hidden">{meta}</span>
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="ml-auto size-[18px] flex-none fill-none stroke-current stroke-2 group-aria-expanded:rotate-180"
        >
          <path d="M7 10l5 5 5-5" />
        </svg>
      </button>
      <section
        ref={listRef}
        className="playlist-list max-h-(--aula-playlist-height) overflow-y-auto overscroll-contain border-t border-page-line py-aula-1 focus-visible:-outline-offset-2"
        id="panel-videos"
        aria-label={capabilities.strings.side.videos}
        tabIndex={-1}
        hidden={!playlist}
      >
        <nav aria-label={capabilities.strings.side.videos}>
          <output className="loading muted m-aula-4 block text-page-fg-2" aria-live="polite" hidden={listing != null}>
            {capabilities.strings.side.loadingVideos}
          </output>
          <p className="empty muted m-aula-4 text-page-fg-2" hidden={listing == null || listed.length > 0}>
            {capabilities.strings.side.noVideosYet}
          </p>
          <ol aria-label={capabilities.strings.side.videos}>
            <VideoItems
              capabilities={capabilities}
              videos={listed}
              chosen={chosen}
              view={view}
              currentRef={currentRef}
            />
          </ol>
        </nav>
      </section>
    </div>
  );
}

/** The look of a panel: the one box with its own scroll, the height that is left, 240 px or more.
 * The basis is a length (`0px`), not the `0%` of Tailwind's `flex-1`: in the narrow and medium
 * layouts `main` has only a min-height, so a percentage basis against that indefinite height
 * takes the size of the content, and the panel grows with the page instead of scrolling. */
const PANEL = "panel min-h-60 flex-[1_1_0px] overflow-y-auto overscroll-contain focus-visible:-outline-offset-2";

/** The rows of the chapters of the player: the number of each (the number of its card: the title
 * card is 0), its title, its start under the title and its length. A click plays from its start.
 * The chapter at the position is the current one (`currentRef` gets its row), and the chapter that
 * the player waits for has a ring in place of its length. */
function ChapterRows({
  capabilities,
  currentRef,
}: {
  capabilities: Capabilities<SideCapability | PlaybackCapability>;
  currentRef: Ref<HTMLButtonElement>;
}) {
  const {
    chapters,
    duration,
    chapter: at,
    busy,
  } = useSelector(
    capabilities.side,
    (side) => ({ chapters: side.chapters, duration: side.duration, chapter: side.current.chapter, busy: side.busy }),
    { compare: shallow },
  );
  return chapters.map((chapter, index) => {
    const end = chapters[index + 1]?.start ?? duration;
    return (
      <li key={index}>
        <button
          type="button"
          ref={index === at ? currentRef : undefined}
          className={`${ROW} aria-busy:after:size-ring aria-busy:after:animate-ring aria-busy:after:rounded-full aria-busy:after:border-2 aria-busy:after:border-t-accent aria-busy:after:border-r-accent aria-busy:after:border-b-page-line aria-busy:after:border-l-page-line motion-reduce:aria-busy:after:animate-none`}
          aria-label={chapterLabel(index, chapter.title, clock(chapter.start))}
          aria-current={index === at ? "true" : undefined}
          aria-busy={index === busy ? "true" : undefined}
          onClick={() => {
            capabilities.playback.seek(chapter.start);
          }}
        >
          <RowInside
            lead={chapterNumber(index)}
            title={chapter.title}
            sub={<span className={`${SUB} at text-accent`}>{clock(chapter.start)}</span>}
            // The chapter that loads: a small ring in place of its length.
            {...(index === busy ? {} : { trail: clock(end - chapter.start) })}
          />
        </button>
      </li>
    );
  });
}

/** A chapter of the transcript: its title as a heading, then a paragraph for each of its caption
 * blocks, which starts with the start of the block as a button (a click plays from there), then
 * the text of the block, a span for each word. A chapter with no times (not drawn) has grey rows
 * (`untimed`) with no time (#1252). `block` is the block at the position in this chapter (-1:
 * none; `cueRef` gets its paragraph), and `word` its word at the position. */
function TranscriptChapter({
  capabilities,
  chapter,
  block: at,
  word: spoken,
  cueRef,
}: {
  capabilities: Capabilities<StringsCapability | PlaybackCapability>;
  chapter: Transcribed;
  block: number;
  word: number;
  cueRef: Ref<HTMLParagraphElement>;
}) {
  return (
    <section>
      <h3 className="mt-aula-4 mb-1.5 text-body leading-heading font-semibold text-page-fg">{chapter.title}</h3>
      {chapter.blocks.map((one, j) => {
        const block = chapter.timed ? one : null;
        const here = j === at;
        return (
          <p
            key={j}
            ref={here ? cueRef : undefined}
            className={`cue mt-0 mb-2.5 grid grid-cols-(--aula-cue-columns) gap-x-1.5 rounded-s text-row leading-reading aria-[current]:bg-accent-soft ${block ? "" : "untimed text-page-fg-2"}`}
            aria-current={here ? "true" : undefined}
          >
            <button
              type="button"
              className="at -mt-px min-h-7 cursor-pointer self-start rounded-s px-aula-1 text-left text-small text-accent tabular-nums hover:bg-accent-soft"
              hidden={!block}
              aria-label={
                block ? fill(capabilities.strings.side.playFrom, { clock: clock(block.start.seconds) }) : undefined
              }
              onClick={() => {
                if (block) capabilities.playback.seek(block.start.seconds);
              }}
            >
              {block ? clock(block.start.seconds) : ""}
            </button>
            <span className="text col-start-2">
              {one.words.map((word, k) => (
                <Fragment key={k}>
                  {k > 0 ? " " : null}
                  <span
                    className="word inline-block rounded-mark aria-[current]:bg-accent aria-[current]:text-page-bg"
                    aria-current={here && k === spoken ? "true" : undefined}
                  >
                    {word.text}
                  </span>
                </Fragment>
              ))}
            </span>
          </p>
        );
      })}
    </section>
  );
}

/** A key for each chapter of `transcript`, from its title and its text: a chapter whose text does
 * not change keeps its elements when the times change or a chapter comes before it, so the focus
 * in it stays (#1231). Two chapters with the same text get the number of each. */
function chapterKeys(transcript: readonly Transcribed[]): string[] {
  const seen = new Map<string, number>();
  return transcript.map((chapter) => {
    const text = [chapter.title, ...chapter.blocks.flatMap((one) => one.lines)].join("\n");
    const count = seen.get(text) ?? 0;
    seen.set(text, count + 1);
    return `${String(count)}\n${text}`;
  });
}

/** The index of the first caption block of each chapter of `transcript`, in all its blocks. */
function blockStarts(transcript: readonly Transcribed[]): number[] {
  const starts: number[] = [];
  let at = 0;
  for (const chapter of transcript) {
    starts.push(at);
    at += chapter.blocks.length;
  }
  return starts;
}

/** The Transcript panel (#1202): the text of every chapter, the block at the position marked. */
function Transcript({
  capabilities,
  hidden,
}: {
  capabilities: Capabilities<SideCapability | StringsCapability | PlaybackCapability>;
  hidden: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLParagraphElement>(null);
  const { transcript, block, word } = useSelector(
    capabilities.side,
    (side) => ({ transcript: side.transcript, block: side.current.block, word: side.current.word }),
    { compare: shallow },
  );
  // The panel follows the block at the position, and shows it at once when its tab is selected.
  useReveal(panel, cue, hidden || block < 0 ? null : block);
  const keys = chapterKeys(transcript);
  const starts = blockStarts(transcript);
  return (
    <div
      ref={panel}
      className={`${PANEL} transcript px-aula-2 pt-0 pb-end-12`}
      role="tabpanel"
      id="panel-transcript"
      aria-labelledby="tab-transcript"
      tabIndex={0}
      hidden={hidden}
    >
      {transcript.map((chapter, index) => {
        const start = starts[index] ?? 0;
        const inside = block >= start && block < start + chapter.blocks.length;
        return (
          <TranscriptChapter
            key={keys[index]}
            capabilities={capabilities}
            chapter={chapter}
            block={inside ? block - start : -1}
            word={inside ? word : -1}
            cueRef={cue}
          />
        );
      })}
    </div>
  );
}

/** The names of the tabs, in the language of `strings` (#1459). */
const tabNames = (strings: UiStrings): Record<ListPanel, string> => ({
  chapters: strings.side.chapters,
  transcript: strings.side.transcript,
});

/** The tab list of the video (the WAI-ARIA tabs pattern, with automatic activation) and the panel
 * of each tab: Chapters and Transcript. */
function Tabs({
  capabilities,
}: {
  capabilities: Capabilities<SideCapability | UiCapability | StringsCapability | PlaybackCapability>;
}) {
  const tab = useSelector(capabilities.ui.state, (ui) => ui.tab);
  const chapter = useSelector(capabilities.side, (side) => side.current.chapter);
  const chapters = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  // The panel follows the chapter at the position, and shows it at once when its tab is selected.
  useReveal(chapters, row, tab !== "chapters" || chapter < 0 ? null : chapter);
  const key = (event: KeyboardEvent, at: ListPanel): void => {
    const { key: pressed } = event;
    if (!isTabKey(pressed)) return;
    // A tab is a button: the shortcut keys of the player do not see the key.
    event.preventDefault();
    capabilities.ui.send({ type: "tab key", key: pressed, at });
  };
  return (
    <>
      <div
        className="tabs mt-aula-3 flex border-b border-page-line"
        role="tablist"
        aria-label={capabilities.strings.side.lists}
      >
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            data-tab={id}
            aria-controls={`panel-${id}`}
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            className="min-h-control min-w-0 flex-1 cursor-pointer rounded-t-m px-aula-2 text-small font-semibold tracking-caps text-page-fg-2 uppercase hover:bg-page-hover focus-visible:-outline-offset-2 aria-selected:text-accent aria-selected:shadow-tab"
            onClick={() => {
              capabilities.ui.send({ type: "tab click", tab: id });
            }}
            onKeyDown={(event) => {
              key(event, id);
            }}
          >
            {tabNames(capabilities.strings)[id]}
          </button>
        ))}
      </div>
      <div
        ref={chapters}
        className={`${PANEL} pb-end-2`}
        role="tabpanel"
        id="panel-chapters"
        aria-labelledby="tab-chapters"
        tabIndex={0}
        hidden={tab !== "chapters"}
      >
        <ol className="chapters" aria-label={capabilities.strings.side.chapters}>
          <ChapterRows capabilities={capabilities} currentRef={row} />
        </ol>
      </div>
      <Transcript capabilities={capabilities} hidden={tab !== "transcript"} />
    </>
  );
}

/** The list of the chapters of the article: the rows of the player (the titles of its timeline:
 * the title card first, then each heading, #1283), with no times, each a link to
 * its section. It is a part of the page: a wheel or a swipe over it scrolls the page. Only in the
 * two columns of the wide layout (`columns`), where the side column is as high as the viewport, is
 * it a panel with its own scroll. */
function ArticleChapters({
  capabilities,
  video,
  titles,
}: {
  capabilities: Capabilities<StringsCapability>;
  video: string;
  titles: readonly string[];
}) {
  return (
    <div
      className="article-chapters mt-aula-3 pb-end-2 columns:min-h-60 columns:flex-1 columns:overflow-y-auto columns:overscroll-contain"
      id="panel-chapters"
    >
      <ol className="chapters" aria-label={capabilities.strings.side.chapters}>
        {titles.map((title, at) => (
          <li key={at}>
            <Link
              to={routeOf("article")}
              params={{ video }}
              hash={`c${String(at)}`}
              activeOptions={SECTION}
              className={ROW}
              aria-label={chapterLabel(at, title, null)}
            >
              <RowInside lead={chapterNumber(at)} title={title} />
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The list of the chapters of the slides (#1262): the rows of the article (the titles of
 * its timeline, the title card first), each a link to its chapter slide (`#c<n>` of the
 * slides page), which the fragment follows by replace as the carousel moves. */
function SlideChapters({
  capabilities,
  video,
  titles,
}: {
  capabilities: Capabilities<StringsCapability>;
  video: string;
  titles: readonly string[];
}) {
  return (
    <div
      className="slide-chapters mt-aula-3 pb-end-2 columns:min-h-60 columns:flex-1 columns:overflow-y-auto columns:overscroll-contain"
      id="panel-chapters"
    >
      <ol className="chapters" aria-label={capabilities.strings.side.chapters}>
        {titles.map((title, at) => (
          <li key={at}>
            <Link
              to={routeOf("slides")}
              params={{ video }}
              hash={`c${String(at)}`}
              activeOptions={SECTION}
              className={ROW}
              aria-label={chapterLabel(at, title, null)}
            >
              <RowInside lead={chapterNumber(at)} title={title} />
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The errors under the title block: the message, and the text of each diagnostic. */
function Errors({ capabilities }: { capabilities: Capabilities<SideCapability> }) {
  const error = useSelector(capabilities.side, (side) => side.error);
  return (
    <div className="error mt-aula-4 text-error" role="alert" hidden={error == null}>
      {error == null ? null : (
        <>
          <p>{error.message}</p>
          {error.diagnostics.length > 0 ? (
            <pre className="rounded-m bg-page-hover p-aula-3 text-small whitespace-pre-wrap text-error">
              {error.diagnostics.map((d) => diagnosticText(d)).join("\n")}
            </pre>
          ) : null}
        </>
      )}
    </div>
  );
}

/** What the side column uses. */
export type SideColumnCapability = SideCapability | UiCapability | StringsCapability | PlaybackCapability;

/** The side column of the view of the URL. */
export function Side({ capabilities }: { capabilities: Capabilities<SideColumnCapability> }) {
  const { listing, chosen, chapters, notice } = useSelector(
    capabilities.side,
    (side) => ({
      listing: side.listing,
      chosen: side.chosen,
      chapters: side.chapters,
      notice: side.notice,
    }),
    { compare: shallow },
  );
  const shown = shownView(useMatches({ select: (matches) => matches.at(-1) }));
  const { view } = shown.data;
  const at = listing == null ? null : shownAt(listing, chosen);
  const video = at?.kind === "video" ? at.video : null;
  const { title, series, meta } =
    listing == null
      ? { title: "", series: "", meta: "" }
      : titleOf(listing, chosen, (place, total) => fill(capabilities.strings.title.place, { place, total }));
  const Title = view === "video" ? "h1" : "p";
  // The layouts of main (app.css): narrow, medium (`medium`), wide (`wide`: the side column at the
  // right, as high as the viewport) and short (`short`: a landscape phone, over the others). In
  // another view than the player, the side column is above the view, but in the wide layout, and a
  // print has the view only.
  return (
    <aside
      className={`side mt-aula-2 flex shrink-0 grow flex-col pr-gutter-right pl-gutter-left medium:mx-auto medium:w-(--aula-column) medium:px-0 wide:sticky wide:top-0 wide:col-start-2 wide:row-start-1 wide:m-0 wide:h-dvh wide:w-auto wide:overflow-hidden wide:border-l wide:border-page-line wide:pt-aula-3 wide:pr-wide-right wide:pb-aula-6 wide:pl-aula-2 short:static short:mx-auto short:mt-aula-2 short:mb-0 short:max-h-none short:w-(--aula-column) short:border-0 short:p-0 ${view === "video" ? "" : "max-wide:order-first max-wide:flex-none short:h-auto short:overflow-visible print:hidden!"}`}
    >
      <AllVideos capabilities={capabilities} />
      <Playlist capabilities={capabilities} view={view} series={series} meta={meta} />
      <div className="title-block wide:px-aula-3">
        <Title className="video-title mt-aula-4 text-title leading-title font-bold">{title}</Title>
        {notice == null ? null : <p className="notice m-0 text-note text-page-fg-2">{notice}</p>}
        {video == null ? null : <ViewSwitch capabilities={capabilities} video={video} />}
      </div>
      <Errors capabilities={capabilities} />
      {shown.data.view === "video" ? (
        <Tabs capabilities={capabilities} />
      ) : shown.data.view === "slides" ? (
        <SlideChapters
          capabilities={capabilities}
          video={shown.video ?? ""}
          titles={chapters.map((chapter) => chapter.title)}
        />
      ) : (
        <ArticleChapters
          capabilities={capabilities}
          video={shown.video ?? ""}
          titles={chapters.map((chapter) => chapter.title)}
        />
      )}
    </aside>
  );
}
