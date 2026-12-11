// The side column of the page (#1202, #1260, #1281): one set of components for each view. It has
// the title block of the video (its title, then the view switch with its MD segment), the errors,
// the playlist box (the level of the series), then the parts of the video: in the player, the tabs
// (Chapters, Transcript) and the panel of the selected tab; in the article, the list of its
// chapters, each a link to its section. The island (view.ts) keeps what it shows in the store of
// `Shell`; the UI state (src/ui/state.ts) has the tab and the playlist box.
//
// The panel is the one box with its own scroll. It scrolls itself (never the page) to keep the
// current chapter, block or video in view. Each element has its look in Tailwind classes, from the
// tokens of the page (`@theme` of app.css); the class names without a utility (`side`, `row`,
// `playlist`…) name the parts for the tests.

import { Link, useMatch } from "@tanstack/react-router";
import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";

import {
  type ArticleData,
  articleTitles,
  chapterLabel,
  chapterNumber,
  markdownHref,
  titleOf,
  type Video,
  type ViewName,
  VIEWS,
} from "@beff/aula-video";

import type { SideState } from "../shell.ts";
import type { Transcribed } from "../player.ts";
import { clock } from "../timeline.ts";
import { diagnosticText } from "../build/protocol.ts";
import { isTabKey, type ListPanel, TABS, type UiState } from "../ui/state.ts";
import { ARTICLE_ROUTE, useShell, useStore } from "./context.ts";

/** Scrolls the box of `row` with its own scroll (a panel or the list of the playlist box) to show
 * `row`. The page never scrolls for it. A box that does not show does not scroll. */
function reveal(row: Element | null | undefined): void {
  const box = row?.closest<HTMLElement>("[data-scroll]");
  if (!row || !box || box.scrollHeight <= box.clientHeight) return;
  const shown = box.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  if (at.top < shown.top) box.scrollTop -= shown.top - at.top;
  else if (at.bottom > shown.bottom) box.scrollTop += at.bottom - shown.bottom;
}

/** The view that the URL shows, and the video and the data of the article when it is the article. */
function useView(): { view: "video" } | { view: "article"; video: string; article: ArticleData } {
  const match = useMatch({ from: ARTICLE_ROUTE, shouldThrow: false });
  if (match === undefined) return { view: "video" };
  // The router renders a route after its loader (router.ts).
  if (match.loaderData === undefined) throw new Error("the article shows before its data");
  return { view: "article", video: match.params.video, article: match.loaderData };
}

/** A link of a view is current (`aria-current="page"`, the router's own) on the URL of its view,
 * at any section. */
const EXACT = { exact: true, includeHash: false };

/** A link to a section of the article is current on the URL of that section. */
const SECTION = { exact: true, includeHash: true };

/** The look of each row of a list (a video or a chapter): a lead (a number), a title on one line,
 * a second line, and a trail (the length of a chapter). The chosen row (`aria-current="true"`) is
 * in the accent on the soft accent. */
const ROW =
  "row group grid min-h-12 w-full cursor-pointer grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-aula-3 rounded-m px-aula-3 py-aula-1 text-left text-[0.95rem] leading-[1.25] no-underline hover:not-aria-[current]:bg-page-hover aria-[current]:bg-accent-soft aria-[current]:font-semibold aria-[current]:text-accent";

/** The inside of a row: the lead `lead`, the title, the line `sub` under it (none: no line), and
 * the trail `trail` (none: none). */
function RowInside(props: { lead: string; title: string; sub?: ReactNode; trail?: string }) {
  return (
    <>
      <span className="lead text-page-fg-2 tabular-nums group-aria-[current]:text-inherit">
        {props.lead === "" ? null : <span className="number">{props.lead}</span>}
      </span>
      <span className="text flex min-w-0 flex-col">
        <span className="title truncate">{props.title}</span>
        {props.sub}
      </span>
      {props.trail === undefined ? null : (
        <span className="trail text-[0.85rem] text-page-fg-2 tabular-nums group-aria-[current]:text-inherit">
          {props.trail}
        </span>
      )}
    </>
  );
}

/** The look of the line under the title of a row, but its colour; in the chosen row it has the
 * colour of the row. */
const SUB = "sub truncate text-[0.75rem] group-aria-[current]:text-inherit";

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

/** The rows of the list of videos `items`, with the chosen video marked. A row is a button in the
 * player (a click plays the video there), and a link in another view: to the same view of the
 * video, else to its player. */
function VideoItems(props: {
  items: readonly Item[];
  videos: readonly Video[];
  chosen: string | null;
  view: ViewName;
}) {
  const shell = useShell();
  const many = props.videos.length > 1;
  return props.items.map((item) => {
    if (item.kind === "section") {
      const Heading = item.depth === 0 ? "h3" : item.depth === 1 ? "h4" : "h5";
      return (
        <li key={item.key} className="section">
          <Heading
            id={item.key}
            className="mx-aula-3 mt-aula-3 mb-aula-1 text-[0.75rem] font-semibold tracking-[0.06em] text-page-fg-2 uppercase"
          >
            {item.title}
          </Heading>
          <ol aria-labelledby={item.key}>
            <VideoItems items={item.items} videos={props.videos} chosen={props.chosen} view={props.view} />
          </ol>
        </li>
      );
    }
    const { video, index } = item;
    const lead = many ? `${String(index + 1)}.` : "";
    const label = many ? `${lead} ${video.title}` : video.title;
    const described = `video-id-${String(index)}`;
    const current = video.id === props.chosen ? "true" : undefined;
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
        {props.view === "video" ? (
          <button
            type="button"
            className={ROW}
            data-id={video.id}
            aria-label={label}
            aria-describedby={described}
            aria-current={current}
            onClick={() => {
              shell.choose(video.id);
            }}
          >
            {inside}
          </button>
        ) : (
          <Link
            to={video.views.includes(props.view) ? "/$video/article/" : "/$video/"}
            params={{ video: video.id }}
            activeOptions={EXACT}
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
  "flex min-h-control items-center justify-center border-page-line text-[0.9rem] font-semibold text-page-fg no-underline not-first:border-l focus-visible:-outline-offset-2 hover:not-aria-[current]:bg-page-hover aria-[current=page]:bg-accent aria-[current=page]:text-page-bg";

/** The view switch of `video` (#1260): a link for each of its views (the open one is the router's
 * active link), then the
 * MD segment (#1263), a plain link to its Markdown file, which is not a view. None for a video with
 * one view. */
function ViewSwitch(props: { video: Video }) {
  const { video } = props;
  if (video.views.length < 2) return null;
  return (
    <nav className="views mt-aula-2 flex overflow-hidden rounded-round border border-page-line" aria-label="Views">
      {VIEWS.filter((view) => video.views.includes(view.name)).map(({ name, label }) => (
        <Link
          key={name}
          to={name === "article" ? "/$video/article/" : "/$video/"}
          params={{ video: video.id }}
          activeOptions={EXACT}
          className={`${SEGMENT} flex-[1_1_0] px-aula-4`}
        >
          {label}
        </Link>
      ))}
      {video.views.includes("article") ? (
        <a className={`markdown ${SEGMENT} flex-none px-aula-3`} href={markdownHref(video.id)}>
          MD
        </a>
      ) : null}
    </nav>
  );
}

/** The playlist box (#1260): its header opens and closes the list of videos, in the box, under it,
 * with its own scroll. A list of one video has no box. */
function Playlist(props: { side: SideState; ui: UiState; view: ViewName; meta: string }) {
  const shell = useShell();
  const { side, ui } = props;
  const list = useRef<HTMLElement>(null);
  // The list opens on the current video.
  useLayoutEffect(() => {
    if (ui.playlist) reveal(list.current?.querySelector("[aria-current]"));
  }, [ui.playlist]);
  const videos = side.videos ?? [];
  return (
    <div
      className="playlist mt-aula-3 flex-none overflow-hidden rounded-l border border-page-line bg-page-bg"
      hidden={!ui.manyVideos}
    >
      <button
        type="button"
        className="series group flex min-h-control w-full cursor-pointer items-center gap-aula-2 px-aula-3 py-aula-2 text-left text-page-fg focus-visible:-outline-offset-2 hover:bg-page-hover"
        aria-expanded={ui.playlist}
        aria-controls="panel-videos"
        data-focus="playlist"
        onClick={() => {
          shell.send({ type: "playlist click" });
        }}
      >
        <span className="series-name min-w-0 truncate font-semibold empty:hidden">{side.site}</span>
        <span className="video-meta flex-none text-[0.85rem] text-page-fg-2 empty:hidden">{props.meta}</span>
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="ml-auto size-5 flex-none fill-none stroke-current stroke-2 group-aria-expanded:rotate-180"
        >
          <path d="M7 10l5 5 5-5" />
        </svg>
      </button>
      <section
        ref={list}
        className="playlist-list max-h-[min(40dvh,420px)] overflow-y-auto overscroll-contain border-t border-page-line py-aula-1 focus-visible:-outline-offset-2"
        id="panel-videos"
        aria-label="Videos"
        tabIndex={-1}
        hidden={!ui.playlist}
        data-scroll=""
        data-focus="current video"
      >
        <nav aria-label="Videos">
          <output
            className="loading muted m-aula-4 block text-page-fg-2"
            aria-live="polite"
            hidden={side.videos !== null}
          >
            Loading videos…
          </output>
          <p className="empty muted m-aula-4 text-page-fg-2" hidden={side.videos === null || videos.length > 0}>
            No videos yet.
          </p>
          <ol aria-label="Videos">
            <VideoItems items={sectionsOf(videos)} videos={videos} chosen={side.chosen} view={props.view} />
          </ol>
        </nav>
      </section>
    </div>
  );
}

/** The look of a panel: the one box with its own scroll, the height that is left, 240 px or more. */
const PANEL = "panel min-h-60 flex-[1_1_0] overflow-y-auto overscroll-contain focus-visible:-outline-offset-2";

/** The rows of the chapters of the player: the number of each (the number of its card: the title
 * card is 0), its title, its start under the title and its length. A click plays from its start.
 * The chapter at the position is the current one, and the chapter that the player waits for has a
 * ring in place of its length. */
function ChapterRows(props: { side: SideState }) {
  const shell = useShell();
  const { chapters, duration, current, busy } = props.side;
  return chapters.map((chapter, index) => {
    const end = chapters[index + 1]?.start ?? duration;
    return (
      <li key={index}>
        <button
          type="button"
          className={`${ROW} aria-busy:after:size-[0.8rem] aria-busy:after:animate-[spin_0.9s_linear_infinite] aria-busy:after:rounded-full aria-busy:after:border-2 aria-busy:after:border-t-accent aria-busy:after:border-r-accent aria-busy:after:border-b-page-line aria-busy:after:border-l-page-line aria-busy:after:content-[''] motion-reduce:aria-busy:after:animate-none`}
          aria-label={chapterLabel(index, chapter.title, clock(chapter.start))}
          aria-current={index === current.chapter ? "true" : undefined}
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
 * blocks, which starts with the start of the block as a button, then the text of the block, a span
 * for each word. A chapter with no times (not drawn) has grey rows (`untimed`) with no time
 * (#1252). `block` is the block at the position in this chapter (-1: none), and `word` its word at
 * the position. A click on a word plays from its start, and a click on a grey row from the start
 * of its chapter (`data-at`, the panel listens). */
function TranscriptChapter(props: { chapter: Transcribed; block: number; word: number }) {
  const shell = useShell();
  const { chapter } = props;
  return (
    <section>
      <h3 className="mt-aula-4 mb-[6px] text-[1rem] leading-[1.35] font-semibold text-page-fg">{chapter.title}</h3>
      {chapter.texts.map((text, j) => {
        const block = chapter.blocks?.[j];
        const here = j === props.block;
        return (
          <p
            key={j}
            className={`cue mt-0 mb-[10px] grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-[6px] rounded-s text-[0.95rem] leading-[1.6] aria-[current]:bg-accent-soft ${block ? "" : "untimed cursor-pointer text-page-fg-2"}`}
            aria-current={here ? "true" : undefined}
            data-at={block ? undefined : chapter.start}
          >
            <button
              type="button"
              className="at -mt-px min-h-7 cursor-pointer self-start rounded-s px-aula-1 text-left text-[0.8rem] text-accent tabular-nums hover:bg-accent-soft"
              hidden={!block}
              aria-label={block ? `Play from ${clock(block.start)}` : undefined}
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
                    className="word inline-block cursor-pointer rounded-[3px] hover:underline aria-[current]:bg-accent aria-[current]:text-page-bg"
                    aria-current={here && k === props.word ? "true" : undefined}
                    data-at={block?.words[k]?.start}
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
function Transcript(props: { side: SideState; hidden: boolean }) {
  const shell = useShell();
  const panel = useRef<HTMLDivElement>(null);
  const { transcript, current } = props.side;
  // A click on a word or on a grey row plays from its place: the words are a shortcut for a mouse
  // (the time button of each block is the control of the keyboard), so they are not controls.
  useEffect(() => {
    const box = panel.current;
    if (!box) return undefined;
    const click = (event: Event): void => {
      const at = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-at]") : null;
      const seconds = at?.dataset["at"];
      if (seconds !== undefined) shell.seek(Number(seconds));
    };
    box.addEventListener("click", click);
    return () => {
      box.removeEventListener("click", click);
    };
  }, [shell]);
  // The panel follows the block at the position, and shows it at once when its tab is selected.
  const { hidden } = props;
  useLayoutEffect(() => {
    if (!hidden) reveal(panel.current?.querySelectorAll(".cue")[current.block]);
  }, [current.block, hidden]);
  const keys = chapterKeys(transcript);
  const starts = blockStarts(transcript);
  return (
    <div
      ref={panel}
      className={`${PANEL} transcript px-aula-2 pt-0 pb-[calc(var(--aula-space-6)*2+var(--aula-inset-bottom))]`}
      role="tabpanel"
      id="panel-transcript"
      aria-labelledby="tab-transcript"
      tabIndex={0}
      hidden={props.hidden}
      data-scroll=""
    >
      {transcript.map((chapter, index) => {
        const start = starts[index] ?? 0;
        const inside = current.block >= start && current.block < start + chapter.texts.length;
        return (
          <TranscriptChapter
            key={keys[index]}
            chapter={chapter}
            block={inside ? current.block - start : -1}
            word={inside ? current.word : -1}
          />
        );
      })}
    </div>
  );
}

/** The tab list of the video (the WAI-ARIA tabs pattern, with automatic activation) and the panel
 * of each tab: Chapters and Transcript. */
function Tabs(props: { side: SideState; ui: UiState }) {
  const shell = useShell();
  const { side, ui } = props;
  const chapters = useRef<HTMLDivElement>(null);
  // The panel follows the chapter at the position, and shows it at once when its tab is selected.
  const { chapter } = side.current;
  const { tab } = ui;
  useLayoutEffect(() => {
    if (tab === "chapters") reveal(chapters.current?.querySelectorAll(".row")[chapter]);
  }, [chapter, tab]);
  const key = (event: KeyboardEvent, at: ListPanel): void => {
    const { key: pressed } = event;
    if (!isTabKey(pressed)) return;
    // A tab is a button: the shortcut keys of the player do not see the key.
    event.preventDefault();
    shell.send({ type: "tab key", key: pressed, at });
  };
  const NAMES: Record<ListPanel, string> = { chapters: "Chapters", transcript: "Transcript" };
  return (
    <>
      <div className="tabs mt-aula-2 flex border-b border-page-line" role="tablist" aria-label="Lists">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tab-${id}`}
            data-tab={id}
            data-focus={`tab:${id}`}
            aria-controls={`panel-${id}`}
            aria-selected={ui.tab === id}
            tabIndex={ui.tab === id ? 0 : -1}
            className="min-h-control min-w-0 flex-[1_1_0] cursor-pointer rounded-t-m px-aula-2 text-[0.8rem] font-semibold tracking-[0.06em] text-page-fg-2 uppercase hover:bg-page-hover focus-visible:-outline-offset-2 aria-selected:text-accent aria-selected:shadow-[inset_0_-2px_0_var(--aula-accent)]"
            onClick={() => {
              shell.send({ type: "tab click", tab: id });
            }}
            onKeyDown={(event) => {
              key(event, id);
            }}
          >
            {NAMES[id]}
          </button>
        ))}
      </div>
      <div
        ref={chapters}
        className={`${PANEL} pb-[calc(var(--aula-space-2)+var(--aula-inset-bottom))]`}
        role="tabpanel"
        id="panel-chapters"
        aria-labelledby="tab-chapters"
        tabIndex={0}
        hidden={ui.tab !== "chapters"}
        data-scroll=""
      >
        <ol className="chapters" aria-label="Chapters">
          <ChapterRows side={side} />
        </ol>
      </div>
      <Transcript side={side} hidden={ui.tab !== "transcript"} />
    </>
  );
}

/** The list of the chapters of the article: the rows of the player, with no times, each a link to
 * its section. */
function ArticleChapters(props: { video: string; article: ArticleData }) {
  const titles = articleTitles(props.article);
  return (
    <div
      className={`${PANEL} mt-aula-3 pb-[calc(var(--aula-space-2)+var(--aula-inset-bottom))]`}
      id="panel-chapters"
      data-scroll=""
    >
      <ol className="chapters" aria-label="Chapters">
        {titles.map((title, at) => (
          <li key={at}>
            <Link
              to="/$video/article/"
              params={{ video: props.video }}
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
function Errors(props: { error: SideState["error"] }) {
  const { error } = props;
  return (
    <div className="error mt-aula-4 text-error" role="alert" hidden={error === null}>
      {error === null ? null : (
        <>
          <p>{error.message}</p>
          {error.diagnostics.length > 0 ? (
            <pre className="rounded-m bg-page-hover p-aula-3 text-[0.8rem] whitespace-pre-wrap text-error">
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
  const side = useStore(shell.side);
  const ui = useStore(shell.ui);
  const shown = useView();
  const { view } = shown;
  const root = useRef<HTMLElement>(null);
  const videos = side.videos ?? [];
  const index = videos.findIndex((video) => video.id === side.chosen);
  const video = videos[index];
  const { title, meta } = titleOf(videos, index);
  // The focus goes where the UI state asks, after the new state shows: the header of the playlist
  // box, its current video (else its list), or a tab.
  const { focus } = side;
  useLayoutEffect(() => {
    if (focus === null) return;
    const box = root.current;
    const element =
      focus.target === "current video"
        ? (box?.querySelector<HTMLElement>("#panel-videos [aria-current]") ??
          box?.querySelector<HTMLElement>("#panel-videos"))
        : box?.querySelector<HTMLElement>(`[data-focus="${focus.target}"]`);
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
      ref={root}
      className={`side mt-aula-2 flex flex-[1_0_auto] flex-col pr-(--aula-gutter-right) pl-(--aula-gutter-left) medium:mx-auto medium:w-(--aula-column) medium:px-0 wide:sticky wide:top-0 wide:col-start-2 wide:row-start-1 wide:m-0 wide:h-dvh wide:w-auto wide:overflow-hidden wide:border-l wide:border-page-line wide:pt-aula-2 wide:pr-[calc(var(--aula-space-2)+var(--aula-inset-right))] wide:pb-aula-4 wide:pl-aula-2 short:static short:mx-auto short:mt-aula-2 short:mb-0 short:max-h-none short:w-(--aula-column) short:border-0 short:p-0 ${view === "video" ? "" : "below-wide:order-first below-wide:flex-none print:hidden!"}`}
    >
      <div className="title-block wide:px-aula-3">
        <Title className="video-title mt-aula-3 text-[1.25rem] leading-[1.3] font-semibold">{title}</Title>
        {video === undefined ? null : <ViewSwitch video={video} />}
      </div>
      <Errors error={side.error} />
      <Playlist side={side} ui={ui} view={view} meta={meta} />
      {shown.view === "video" ? (
        <Tabs side={side} ui={ui} />
      ) : (
        <ArticleChapters video={shown.video} article={shown.article} />
      )}
    </aside>
  );
}
