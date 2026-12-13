// The side column of the page (#1202, #1260, #1281, #1393): one set of components for each view. It has
// the playlist box (the level of the series), then the title block of the video (its title, its notice when it has one (`theme.picture.notice`),
// then the view switch with its MD segment), the errors, then the parts of the video: in the player, the tabs
// (Chapters, Transcript) and the panel of the selected tab; in the article, the list of its
// chapters, each a link to its section. The island (view.ts) keeps what it shows in the store
// `side` of `Shell`, and the UI state (src/ui/state.ts) has the tab and the playlist box: each
// component selects the fields that it shows (`useSelector`).
//
// In the player, the panel is the one box with its own scroll. It scrolls itself (never the page)
// to keep the current chapter, block or video in view. The list of the article is a part of the
// page, but in the two columns of the wide layout (`ArticleChapters`). Each element has its look in Tailwind classes, from the
// tokens of the page (`@theme` of app.css); the class names without a utility (`side`, `row`,
// `playlist`…) name the parts for the tests.

import { Link, useMatches, useRouter, useRouterState } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { Fragment, type KeyboardEvent, type ReactNode, type Ref, useLayoutEffect, useRef } from "react";

import {
  chapterLabel,
  chapterNumber,
  markdownHref,
  titleOf,
  fill,
  type Video,
  type ViewName,
  viewLabel,
  viewOf,
  VIEWS,
} from "@beff/aula-video";

import type { Shell, SideFocus } from "../shell.ts";
import type { Transcribed } from "../player.ts";
import { clock } from "../timeline.ts";
import { diagnosticText } from "../build/protocol.ts";
import { isTabKey, type ListPanel, TABS } from "../ui/state.ts";
import { useShell } from "./context.ts";
import type { ViewData } from "./router.ts";

/** Scrolls `box` (a panel or the list of the playlist box: a box with its own scroll) to show
 * `row`. The page never scrolls for it. A box that does not show does not scroll. */
function reveal(box: HTMLElement | null | undefined, row: HTMLElement | null | undefined): void {
  if (!row || !box || box.scrollHeight <= box.clientHeight) return;
  const shown = box.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  if (at.top < shown.top) box.scrollTop -= shown.top - at.top;
  else if (at.bottom > shown.bottom) box.scrollTop += at.bottom - shown.bottom;
}

/** The view of the URL, its video and its data: the route that matches last has them (router.ts). */
function shownView(leaf: { params: object; loaderData?: ViewData | undefined | null } | undefined | null): {
  video: string | null | undefined;
  data: ViewData;
} {
  const data = leaf?.loaderData;
  if (leaf == null || data == null) throw new Error("the side column shows before the data of its view");
  const params: Partial<Record<string, string>> = leaf.params;
  return { video: params["video"] ?? null, data };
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

/** A video of the list, or a section with its heading and its videos. */
type Item =
  | { kind: "video"; video: Video; index: number }
  | { kind: "section"; id: string; title: string; items: Item[]; key: string; depth: number };

/** The videos of `videos` in their sections, from the root down: the videos of a section come
 * under its heading, and a section in a section is a list in its list. */
function sectionsOf(videos: readonly Video[]): Item[] {
  const top: Item[] = [];
  const open: Extract<Item, { kind: "section" }>[] = [];
  for (const [index, video] of videos.entries()) {
    let kept = 0;
    while (kept < open.length && kept < video.sections.length && open[kept]?.id === video.sections[kept]?.id) kept += 1;
    open.splice(kept);
    for (const [depth, section] of video.sections.entries()) {
      if (depth < kept) continue;
      const made: Extract<Item, { kind: "section" }> = {
        kind: "section",
        id: section.id,
        title: section.title,
        items: [],
        key: `section-${String(index)}-${String(depth)}`,
        depth,
      };
      (open.at(-1)?.items ?? top).push(made);
      open.push(made);
    }
    (open.at(-1)?.items ?? top).push({ kind: "video", video, index });
  }
  return top;
}

/** The rows of the list of videos `items`, with the chosen video marked; `currentRef` gets the row
 * of the chosen video. A row is a button in the player (a click plays the video there), and a link
 * in another view: to the same view of the video, else to its player. */
function VideoItems({
  items,
  videos,
  chosen: picked,
  view,
  currentRef,
}: {
  items: readonly Item[];
  videos: readonly Video[];
  chosen: string | null | undefined;
  view: ViewName;
  currentRef: { current: HTMLElement | null | undefined };
}) {
  const shell = useShell();
  const many = videos.length > 1;
  /** Keeps the row of the chosen video. */
  const keep = (element: HTMLElement | null | undefined): void => {
    currentRef.current = element;
  };
  return items.map((item) => {
    if (item.kind === "section") {
      const Heading = item.depth === 0 ? "h3" : item.depth === 1 ? "h4" : "h5";
      return (
        <li key={item.key} className="section">
          <Heading
            id={item.key}
            className="mx-aula-3 mt-aula-3 mb-aula-1 text-note font-semibold tracking-caps text-page-fg-2 uppercase"
          >
            {item.title}
          </Heading>
          <ol aria-labelledby={item.key}>
            <VideoItems items={item.items} videos={videos} chosen={picked} view={view} currentRef={currentRef} />
          </ol>
        </li>
      );
    }
    const { video, index } = item;
    const lead = many ? `${String(index + 1)}.` : "";
    const label = many ? `${lead} ${video.title}` : video.title;
    const described = `video-id-${String(index)}`;
    const chosen = video.id === picked;
    const inside = (
      <RowInside
        lead={lead}
        title={video.title}
        sub={
          <span className={`${SUB} id text-page-fg-2`} aria-hidden="true" id={described}>
            {video.id}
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
              shell.choose(video.id);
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
  "flex min-h-control items-center justify-center border-page-line text-switch font-semibold text-page-fg no-underline not-first:border-l focus-visible:-outline-offset-2 hover:not-aria-[current]:bg-page-hover aria-[current=page]:bg-accent aria-[current=page]:text-page-bg";

/** The view switch of `video` (#1260): a link for each of its views, then the MD segment (#1263),
 * a plain link to its Markdown file, which is not a view. None for a video with one view. The link
 * of the open view is the router's active link. The site root shows the player of the first video:
 * there, its Video link is the site root, so it is the active link too. */
function ViewSwitch(props: { video: Video }) {
  const { video } = props;
  const shell = useShell();
  const strings = shell.strings;
  const atRoot = useRouterState({ select: (state) => state.location.pathname === "/" });
  // The site root, captured when the router was made (router.ts): the MD href is absolute from
  // it, as the links of the views are, so it resolves from every route, under every base path,
  // and against a page's `<base>` or none (the root page has none; after a move in the app, a
  // page with none has the URL of its route as its base).
  const basepath = useRouter().basepath;
  const root = basepath.endsWith("/") ? basepath : `${basepath}/`;
  if (video.views.length < 2) return null;
  return (
    <nav
      className="views mt-aula-2 flex overflow-hidden rounded-round border border-page-line"
      aria-label={strings.side.views}
    >
      {VIEWS.filter((view) => video.views.includes(view.name)).map(({ name }) => (
        <Link
          key={name}
          to={atRoot && name === "video" ? "/" : routeOf(name)}
          params={{ video: video.id }}
          activeOptions={EXACT}
          className={`${SEGMENT} flex-1 px-aula-4`}
        >
          {viewLabel(name, strings.views[name])}
        </Link>
      ))}
      {video.views.includes("article") ? (
        <a className={`markdown ${SEGMENT} flex-none px-aula-3`} href={`${root}${markdownHref(video.id)}`}>
          MD
        </a>
      ) : null}
    </nav>
  );
}

/** The playlist box (#1260): its header opens and closes the list of videos, in the box, under it,
 * with its own scroll. A list of one video has no box. */
function Playlist({
  view,
  meta,
  headerRef,
  listRef,
  currentRef,
}: {
  view: ViewName;
  meta: string;
  headerRef: Ref<HTMLButtonElement>;
  listRef: { current: HTMLElement | null | undefined };
  currentRef: { current: HTMLElement | null | undefined };
}) {
  const shell = useShell();
  const { site, videos, chosen } = useSelector(
    shell.side,
    (side) => {
      const { site: selectedSite, videos: selectedVideos, chosen: selectedChosen } = side;
      return { site: selectedSite, videos: selectedVideos, chosen: selectedChosen };
    },
    { compare: shallow },
  );
  const { playlist, manyVideos } = useSelector(
    shell.ui,
    (ui) => {
      const { playlist: selectedPlaylist, manyVideos: selectedManyVideos } = ui;
      return { playlist: selectedPlaylist, manyVideos: selectedManyVideos };
    },
    { compare: shallow },
  );
  // The list opens on the current video.
  useLayoutEffect(() => {
    if (playlist) reveal(listRef.current, currentRef.current);
  }, [playlist, listRef, currentRef]);
  const listed = videos ?? [];
  return (
    <div
      className="playlist mt-aula-3 flex-none overflow-hidden rounded-l border border-page-line bg-page-bg"
      hidden={!manyVideos}
    >
      <button
        type="button"
        ref={headerRef}
        className="series group flex min-h-control w-full cursor-pointer items-center gap-aula-2 px-aula-3 py-aula-2 text-left text-page-fg focus-visible:-outline-offset-2 hover:bg-page-hover"
        aria-expanded={playlist}
        aria-controls="panel-videos"
        onClick={() => {
          shell.send({ type: "playlist click" });
        }}
      >
        <span className="series-name min-w-0 truncate font-semibold empty:hidden">{site}</span>
        <span className="video-meta flex-none text-meta text-page-fg-2 empty:hidden">{meta}</span>
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="ml-auto size-5 flex-none fill-none stroke-current stroke-2 group-aria-expanded:rotate-180"
        >
          <path d="M7 10l5 5 5-5" />
        </svg>
      </button>
      <section
        ref={(element) => {
          listRef.current = element;
        }}
        className="playlist-list max-h-(--aula-playlist-height) overflow-y-auto overscroll-contain border-t border-page-line py-aula-1 focus-visible:-outline-offset-2"
        id="panel-videos"
        aria-label={shell.strings.side.videos}
        tabIndex={-1}
        hidden={!playlist}
      >
        <nav aria-label={shell.strings.side.videos}>
          <output className="loading muted m-aula-4 block text-page-fg-2" aria-live="polite" hidden={videos != null}>
            {shell.strings.side.loadingVideos}
          </output>
          <p className="empty muted m-aula-4 text-page-fg-2" hidden={videos == null || listed.length > 0}>
            {shell.strings.side.noVideosYet}
          </p>
          <ol aria-label={shell.strings.side.videos}>
            <VideoItems
              items={sectionsOf(listed)}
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
function ChapterRows({ currentRef }: { currentRef: Ref<HTMLButtonElement> }) {
  const shell = useShell();
  const {
    chapters,
    duration,
    chapter: at,
    busy,
  } = useSelector(
    shell.side,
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
            shell.seek(chapter.start);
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
  chapter,
  block: at,
  word: spoken,
  cueRef,
}: {
  chapter: Transcribed;
  block: number;
  word: number;
  cueRef: Ref<HTMLParagraphElement>;
}) {
  const shell = useShell();
  return (
    <section>
      <h3 className="mt-aula-4 mb-1.5 text-body leading-heading font-semibold text-page-fg">{chapter.title}</h3>
      {chapter.texts.map((text, j) => {
        const block = chapter.blocks?.[j];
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
              aria-label={block ? fill(shell.strings.side.playFrom, { clock: clock(block.start) }) : undefined}
              onClick={() => {
                if (block) shell.seek(block.start);
              }}
            >
              {block ? clock(block.start) : ""}
            </button>
            <span className="text col-start-2">
              {text.words.map((word, k) => (
                <Fragment key={k}>
                  {k > 0 ? " " : null}
                  <span
                    className="word inline-block rounded-mark aria-[current]:bg-accent aria-[current]:text-page-bg"
                    aria-current={here && k === spoken ? "true" : undefined}
                  >
                    {word}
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
    const text = [chapter.title, ...chapter.texts.map((one) => one.text)].join("\n");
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
    at += chapter.texts.length;
  }
  return starts;
}

/** The Transcript panel (#1202): the text of every chapter, the block at the position marked. */
function Transcript(props: { hidden: boolean }) {
  const shell = useShell();
  const panel = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLParagraphElement>(null);
  const { transcript, block, word } = useSelector(
    shell.side,
    (side) => ({ transcript: side.transcript, block: side.current.block, word: side.current.word }),
    { compare: shallow },
  );
  // The panel follows the block at the position, and shows it at once when its tab is selected.
  const { hidden } = props;
  useLayoutEffect(() => {
    if (!hidden && block >= 0) reveal(panel.current, cue.current);
  }, [block, hidden]);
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
        const inside = block >= start && block < start + chapter.texts.length;
        return (
          <TranscriptChapter
            key={keys[index]}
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
const tabNames = (strings: Shell["strings"]): Record<ListPanel, string> => ({
  chapters: strings.side.chapters,
  transcript: strings.side.transcript,
});

/** The tab list of the video (the WAI-ARIA tabs pattern, with automatic activation) and the panel
 * of each tab: Chapters and Transcript. `tabRefs` gets the button of each tab. */
function Tabs({ tabRefs }: { tabRefs: Record<ListPanel, Ref<HTMLButtonElement>> }) {
  const shell = useShell();
  const tab = useSelector(shell.ui, (ui) => ui.tab);
  const chapter = useSelector(shell.side, (side) => side.current.chapter);
  const chapters = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  // The panel follows the chapter at the position, and shows it at once when its tab is selected.
  useLayoutEffect(() => {
    if (tab === "chapters" && chapter >= 0) reveal(chapters.current, row.current);
  }, [chapter, tab]);
  const key = (event: KeyboardEvent, at: ListPanel): void => {
    const { key: pressed } = event;
    if (!isTabKey(pressed)) return;
    // A tab is a button: the shortcut keys of the player do not see the key.
    event.preventDefault();
    shell.send({ type: "tab key", key: pressed, at });
  };
  return (
    <>
      <div
        className="tabs mt-aula-2 flex border-b border-page-line"
        role="tablist"
        aria-label={shell.strings.side.lists}
      >
        {TABS.map((id) => (
          <button
            key={id}
            ref={tabRefs[id]}
            type="button"
            role="tab"
            id={`tab-${id}`}
            data-tab={id}
            aria-controls={`panel-${id}`}
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            className="min-h-control min-w-0 flex-1 cursor-pointer rounded-t-m px-aula-2 text-small font-semibold tracking-caps text-page-fg-2 uppercase hover:bg-page-hover focus-visible:-outline-offset-2 aria-selected:text-accent aria-selected:shadow-tab"
            onClick={() => {
              shell.send({ type: "tab click", tab: id });
            }}
            onKeyDown={(event) => {
              key(event, id);
            }}
          >
            {tabNames(shell.strings)[id]}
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
        <ol className="chapters" aria-label={shell.strings.side.chapters}>
          <ChapterRows currentRef={row} />
        </ol>
      </div>
      <Transcript hidden={tab !== "transcript"} />
    </>
  );
}

/** The list of the chapters of the article: the rows of the player (the titles of its timeline:
 * the title card first, then each heading, #1283), with no times, each a link to
 * its section. It is a part of the page: a wheel or a swipe over it scrolls the page. Only in the
 * two columns of the wide layout (`columns`), where the side column is as high as the viewport, is
 * it a panel with its own scroll. */
function ArticleChapters(props: { video: string; titles: readonly string[] }) {
  const { titles, video } = props;
  const shell = useShell();
  return (
    <div
      className="article-chapters mt-aula-3 pb-end-2 columns:min-h-60 columns:flex-1 columns:overflow-y-auto columns:overscroll-contain"
      id="panel-chapters"
    >
      <ol className="chapters" aria-label={shell.strings.side.chapters}>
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
function SlideChapters(props: { video: string; titles: readonly string[] }) {
  const { titles, video } = props;
  const shell = useShell();
  return (
    <div
      className="slide-chapters mt-aula-3 pb-end-2 columns:min-h-60 columns:flex-1 columns:overflow-y-auto columns:overscroll-contain"
      id="panel-chapters"
    >
      <ol className="chapters" aria-label={shell.strings.side.chapters}>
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
function Errors() {
  const shell = useShell();
  const error = useSelector(shell.side, (side) => side.error);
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

/** The side column of the view of the URL. */
export function Side() {
  const shell = useShell();
  const { videos, chosen, focus, chapters, notice } = useSelector(
    shell.side,
    (side) => {
      const {
        videos: selectedVideos,
        chosen: selectedChosen,
        focus: selectedFocus,
        chapters: selectedChapters,
        notice: selectedNotice,
      } = side;
      return {
        videos: selectedVideos,
        chosen: selectedChosen,
        focus: selectedFocus,
        chapters: selectedChapters,
        notice: selectedNotice,
      };
    },
    { compare: shallow },
  );
  const shown = shownView(useMatches({ select: (matches) => matches.at(-1) }));
  const { view } = shown.data;
  // The elements that the focus can go to (`SideFocus`).
  const headerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const currentRef = useRef<HTMLElement>(null);
  const chaptersTabRef = useRef<HTMLButtonElement>(null);
  const transcriptTabRef = useRef<HTMLButtonElement>(null);
  const listed = videos ?? [];
  const index = listed.findIndex((video) => video.id === chosen);
  const video = listed[index];
  const { title, meta } = titleOf(listed, index, (place, total) => fill(shell.strings.title.place, { place, total }));
  // The focus goes where the UI state asks, after the new state shows: the header of the playlist
  // box, its current video (else its list), or a tab.
  useLayoutEffect(() => {
    if (focus == null) return;
    const targets: Record<SideFocus, HTMLElement | null | undefined> = {
      playlist: headerRef.current,
      "current video": currentRef.current ?? listRef.current,
      "tab:chapters": chaptersTabRef.current,
      "tab:transcript": transcriptTabRef.current,
    };
    const element = targets[focus.target];
    if (!element) throw new Error(`the page has no element for the focus target ${focus.target}`);
    element.focus();
  }, [focus]);
  const Title = view === "video" ? "h1" : "p";
  // The layouts of main (app.css): narrow, medium (`medium`), wide (`wide`: the side column at the
  // right, as high as the viewport) and short (`short`: a landscape phone, over the others). In
  // another view than the player, the side column is above the view, but in the wide layout, and a
  // print has the view only.
  return (
    <aside
      className={`side mt-aula-2 flex shrink-0 grow flex-col pr-gutter-right pl-gutter-left medium:mx-auto medium:w-(--aula-column) medium:px-0 wide:sticky wide:top-0 wide:col-start-2 wide:row-start-1 wide:m-0 wide:h-dvh wide:w-auto wide:overflow-hidden wide:border-l wide:border-page-line wide:pt-aula-2 wide:pr-wide-right wide:pb-aula-4 wide:pl-aula-2 short:static short:mx-auto short:mt-aula-2 short:mb-0 short:max-h-none short:w-(--aula-column) short:border-0 short:p-0 ${view === "video" ? "" : "max-wide:order-first max-wide:flex-none short:h-auto short:overflow-visible print:hidden!"}`}
    >
      <Playlist view={view} meta={meta} headerRef={headerRef} listRef={listRef} currentRef={currentRef} />
      <div className="title-block wide:px-aula-3">
        <Title className="video-title mt-aula-3 text-title leading-title font-semibold">{title}</Title>
        {notice == null ? null : <p className="notice m-0 text-note text-page-fg-2">{notice}</p>}
        {video == null ? null : <ViewSwitch video={video} />}
      </div>
      <Errors />
      {shown.data.view === "video" ? (
        <Tabs tabRefs={{ chapters: chaptersTabRef, transcript: transcriptTabRef }} />
      ) : shown.data.view === "slides" ? (
        <SlideChapters video={shown.video ?? ""} titles={chapters.map((chapter) => chapter.title)} />
      ) : (
        <ArticleChapters video={shown.video ?? ""} titles={chapters.map((chapter) => chapter.title)} />
      )}
    </aside>
  );
}
