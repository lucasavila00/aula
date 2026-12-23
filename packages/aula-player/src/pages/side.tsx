// The side column of the page (#1202, #1281, #1393): one panel for each view, beside the player or
// the view, and under it on a narrow screen (the article has the panel first). It has the link up to the
// page of the playlist, the title of the video, its notice when it has one (`BuildState.theme.notice`), the view
// switch and the errors, then the parts of the video: in the player, the tabs (Chapters, Transcript)
// and the panel of the selected tab; in another view, the list of the chapters, each a button to its
// section or its slide. The other videos of the playlist are on its page (library.tsx), not here. The
// island (view.ts) keeps what it shows in the store `side` of the page's shell, and the UI state
// (src/ui/state.ts) has the tab: each component selects the fields that it shows (`useSelector`).
//
// The controls are Kumo's (ADR 37): `Tabs` moves the focus between the tabs, and the UI state or the
// path of the URL has the tab that is open. In the player, the panel is the one box with its own scroll. It
// scrolls itself (never the page) to keep the current chapter or block in view (`useReveal` of
// dom-effects.ts). The class names without a utility (`side`, `chapters`, `cue`…) name the parts for
// the tests.

import { Banner, Button, TableOfContents, Tabs } from "@cloudflare/kumo";
import { Link, useMatches, useNavigate } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-store";
import { shallow } from "@tanstack/store";
import { Fragment, type ReactElement, type Ref, type RefCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { type Video, type ViewName, VIEWS } from "aula-engine";
import { Icon } from "aula-ui/icon";
import { shownAt } from "../library.ts";
import { chapterLabel, viewOf } from "../views.ts";
import { fill, type UiStrings } from "../ui-catalog/index.ts";

import type { Shell } from "../shell.ts";
import type { Transcribed } from "../player.ts";
import { clock } from "../timeline.ts";
import { diagnosticText } from "../build/protocol.ts";
import { type ListPanel, TABS, type UiState } from "../ui/state.ts";
import { slideRefs } from "../slide-text.ts";
import { PAGE_PART } from "../focus.ts";
import { useReveal } from "./dom-effects.ts";
import type { ViewData } from "./router.tsx";
import { UpLink } from "./up-link.tsx";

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

/** The look of a tab of the view switch: with touch, 44 px high in a row of 48 px. The space at its sides (8 px) shrinks to
 * 4 px before the names of the views get a scroll: in Spanish they fill the panel with a wide font. */
const VIEW_TAB =
  "min-w-0 justify-center px-1 before:w-1 before:min-w-0 before:content-[''] after:w-1 after:min-w-0 after:content-['']";

/** Shows `article` in the open article of `document`, then scrolls the page to it: to the heading of
 * its chapter, or to the top. React commits the text first (`flushSync`), as the Markdown has no
 * headings to scroll to. The focus stays on the control. */
function showInArticle(shell: Pick<Shell, "ui">, document: Document, article: NonNullable<UiState["article"]>): void {
  flushSync(() => {
    shell.ui.send({ type: "article click", article });
  });
  if (article.chapter < 0) document.documentElement.scrollTo({ top: 0 });
  else document.getElementById(`c${String(article.chapter)}`)?.scrollIntoView();
}

/** The view switch of `video` (#1260): a link for each of its views, then a button for the Markdown of
 * its article (#1263: made in the browser), which has no page of its own. None for a video with one
 * view. The arrow keys move the focus. The path of the URL has the open view, and the UI state has the
 * Markdown. */
function ViewSwitch({ shell, video, view }: { shell: Pick<Shell, "strings" | "ui">; video: Video; view: ViewName }) {
  const navigate = useNavigate();
  const asMarkdown = useSelector(shell.ui.state, ({ article }) => article?.video === video.id && article.markdown);
  const markdown = view === "article" && asMarkdown;
  if (video.views.length < 2) return null;
  const names = shell.strings.views;
  const params = { video: video.id };
  const tabs = VIEWS.filter(({ name }) => video.views.includes(name)).map(({ name }) => ({
    value: name as string,
    label: names[name],
    className: VIEW_TAB,
    nativeButton: false,
    render: (
      <Link
        to={routeOf(name)}
        params={params}
        activeOptions={{ exact: true }}
        onClick={(event) => {
          // With a modifier key the article opens in a new tab or window, and this page stays as it is.
          if (name !== "article" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          const article = { video: video.id, markdown: false, chapter: -1 };
          if (view === "article") {
            event.preventDefault();
            showInArticle(shell, event.currentTarget.ownerDocument, article);
          } else shell.ui.send({ type: "article click", article });
        }}
      />
    ),
  }));
  if (video.views.includes("article"))
    tabs.push({
      value: "markdown",
      label: names.markdown,
      className: `markdown ${VIEW_TAB}`,
      nativeButton: true,
      render: (
        <button
          type="button"
          onClick={(event) => {
            const article = { video: video.id, markdown: true, chapter: -1 };
            if (view === "article") showInArticle(shell, event.currentTarget.ownerDocument, article);
            else {
              shell.ui.send({ type: "article click", article });
              void navigate({ to: routeOf("article"), params });
            }
          }}
        />
      ),
    });
  return (
    <Tabs
      aria-label={shell.strings.side.views}
      value={markdown ? "markdown" : view}
      className="views max-w-full self-start max-wide:h-12 max-wide:[&>[data-kumo-part=track]]:h-12"
      listClassName="max-wide:h-12"
      tabs={tabs}
    />
  );
}

/** The look of a panel: the one box with its own scroll, the height that is left, 240 px or more.
 * The basis is a length (`0px`), not the `0%` of Tailwind's `flex-1`: in the narrow and medium
 * layouts `main` has only a min-height, so a percentage basis against that indefinite height
 * takes the size of the content, and the panel grows with the page instead of scrolling. */
const PANEL =
  "panel min-h-60 flex-[1_1_0px] overflow-y-auto overscroll-contain p-4 pb-end-6 focus-visible:-outline-offset-2 wide:pb-4";

/** A row of a list of chapters. */
interface ChapterRow {
  readonly title: string;
  /** The start of the chapter, or null in a list with no times. */
  readonly start?: string | null | undefined;
  /** The player waits for the chapter: a ring shows in place of its start. */
  readonly busy?: boolean | null | undefined;
  /** The control of the row: a button or a link. */
  readonly control: ReactElement;
}

/** The list of the chapters: the number of each (the number of its card: the title card is 0), its
 * title and its start. The row at `current` is the current one, and `currentRef` gets it. */
function ChapterList({
  label,
  rows,
  current,
  currentRef,
}: {
  label: string;
  rows: readonly ChapterRow[];
  current: number;
  currentRef?: RefCallback<HTMLElement> | null | undefined;
}) {
  return (
    <TableOfContents aria-label={label}>
      <TableOfContents.List className="chapters m-0 list-none gap-0 p-0">
        {rows.map(({ title, start, busy, control }, at) => (
          <TableOfContents.Item
            key={at}
            {...(at === current && currentRef != null ? { ref: currentRef } : {})}
            active={at === current}
            render={control}
            aria-label={chapterLabel(at, title, start)}
            {...(busy === true ? { "aria-busy": true } : {})}
            className={`row cursor-pointer overflow-visible border-y-0 border-r-0 bg-transparent py-2 pr-2 pl-3 text-[14px] whitespace-normal hover:bg-kumo-tint hover:font-normal focus-visible:-outline-offset-2 max-wide:py-3 ${
              at === current ? "bg-kumo-tint font-semibold hover:font-semibold" : ""
            }`}
          >
            <span className="flex items-baseline gap-2">
              <span className="number w-4 flex-none tabular-nums">{at}</span>
              <span className="title min-w-0 flex-1 wrap-anywhere text-kumo-default">{title}</span>
              {busy === true ? (
                <span className="size-ring flex-none animate-ring self-center rounded-full border-2 border-accent border-b-page-line border-l-page-line motion-reduce:animate-none" />
              ) : start == null ? null : (
                <span className="at flex-none font-normal text-kumo-subtle tabular-nums">{start}</span>
              )}
            </span>
          </TableOfContents.Item>
        ))}
      </TableOfContents.List>
    </TableOfContents>
  );
}

/** The Chapters panel of the player: a click on a chapter plays from its start. The chapter at the
 * position is the current one. */
function Chapters({ shell, hidden }: { shell: Pick<Shell, "side" | "strings" | "playback">; hidden: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLElement>(null);
  const {
    chapters,
    chapter: current,
    busy,
  } = useSelector(shell.side, (side) => ({ chapters: side.chapters, chapter: side.current.chapter, busy: side.busy }), {
    compare: shallow,
  });
  // The panel follows the chapter at the position, and shows it at once when its tab is selected.
  useReveal(panel, row, hidden || current < 0 ? null : current);
  return (
    <div
      ref={panel}
      className={PANEL}
      role="tabpanel"
      id="panel-chapters"
      aria-labelledby="tab-chapters"
      tabIndex={0}
      hidden={hidden}
    >
      <ChapterList
        label={shell.strings.side.chapters}
        current={current}
        currentRef={(element) => {
          row.current = element;
        }}
        rows={chapters.map((chapter, at) => ({
          title: chapter.title,
          start: clock(chapter.start),
          busy: at === busy,
          control: (
            <button
              type="button"
              onClick={() => {
                shell.playback.seek(chapter.start);
              }}
            />
          ),
        }))}
      />
    </div>
  );
}

/** A chapter of the transcript: its title as a heading, then a paragraph for each of its caption
 * blocks, which starts with the start of the block as a button (a click plays from there), then
 * the text of the block, a span for each word. A chapter with no times (not drawn) has grey rows
 * (`untimed`) with no time (#1252). `block` is the block at the position in this chapter (-1:
 * none; `cueRef` gets its paragraph), and `word` its word at the position. */
function TranscriptChapter({
  shell,
  chapter,
  block: at,
  word: spoken,
  cueRef,
}: {
  shell: Pick<Shell, "strings" | "playback">;
  chapter: Transcribed;
  block: number;
  word: number;
  cueRef: Ref<HTMLParagraphElement>;
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="m-0 px-2 pb-1 text-[14px] leading-5 font-semibold">{chapter.title}</h2>
      {chapter.blocks.map((one, j) => {
        const block = chapter.timed ? one : null;
        const here = j === at;
        return (
          <p
            key={j}
            ref={here ? cueRef : undefined}
            className={`cue m-0 grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 rounded-md px-2 py-1 leading-[22px] aria-[current]:bg-kumo-tint ${block ? "" : "untimed text-kumo-subtle"}`}
            aria-current={here ? "true" : undefined}
          >
            <button
              type="button"
              className="at cursor-pointer self-start rounded-s border-0 bg-transparent p-0 text-left text-[13px] leading-[22px] text-kumo-subtle tabular-nums hover:text-kumo-default hover:underline"
              hidden={!block}
              aria-label={block ? fill(shell.strings.side.playFrom, { clock: clock(block.start.seconds) }) : undefined}
              onClick={() => {
                if (block) shell.playback.seek(block.start.seconds);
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
function Transcript({ shell, hidden }: { shell: Pick<Shell, "side" | "strings" | "playback">; hidden: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLParagraphElement>(null);
  const { transcript, block, word } = useSelector(
    shell.side,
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
      className={`${PANEL} transcript`}
      role="tabpanel"
      id="panel-transcript"
      aria-labelledby="tab-transcript"
      tabIndex={0}
      hidden={hidden}
    >
      <div className="flex flex-col gap-5">
        {transcript.map((chapter, index) => {
          const start = starts[index] ?? 0;
          const inside = block >= start && block < start + chapter.blocks.length;
          return (
            <TranscriptChapter
              key={keys[index]}
              shell={shell}
              chapter={chapter}
              block={inside ? block - start : -1}
              word={inside ? word : -1}
              cueRef={cue}
            />
          );
        })}
      </div>
    </div>
  );
}

/** The names of the tabs, in the language of `strings` (#1459). */
const tabNames = (strings: UiStrings): Record<ListPanel, string> => ({
  chapters: strings.side.chapters,
  transcript: strings.side.transcript,
});

/** The tabs of the video and the panel of each: Chapters and Transcript. The two panels stay in the
 * page, and the one of the other tab is hidden. */
function Lists({ shell }: { shell: Pick<Shell, "side" | "ui" | "strings" | "playback"> }) {
  const tab = useSelector(shell.ui.state, (ui) => ui.tab);
  const names = tabNames(shell.strings);
  return (
    <>
      <Tabs
        variant="underline"
        aria-label={shell.strings.side.lists}
        activateOnFocus
        value={tab}
        onValueChange={(value) => {
          const picked = TABS.find((id) => id === value);
          if (picked != null) shell.ui.send({ type: "tab click", tab: picked });
        }}
        className="tabs flex-none"
        // The line of the open tab is over the background of its hover.
        indicatorClassName="z-3"
        listClassName="h-[41px] gap-1 border-kumo-line px-2 pb-0 max-wide:h-[45px]"
        tabs={TABS.map((id) => ({
          value: id,
          label: names[id],
          className: "px-2 py-0 text-[14px] leading-5 font-medium text-kumo-subtle aria-selected:text-kumo-strong",
          render: <button type="button" id={`tab-${id}`} aria-controls={`panel-${id}`} data-tab={id} />,
        }))}
      />
      <Chapters shell={shell} hidden={tab !== "chapters"} />
      <Transcript shell={shell} hidden={tab !== "transcript"} />
    </>
  );
}

/** The list of the chapters of the article: a click scrolls the page to the heading of the chapter,
 * which is then the current one. */
function ArticleChapters({ shell, video }: { shell: Pick<Shell, "side" | "strings" | "ui">; video: string }) {
  const current = useSelector(shell.ui.state, ({ article }) => (article?.video === video ? article.chapter : -1));
  return (
    <ViewChapters
      shell={shell}
      view="article"
      current={current}
      onChapter={(chapter, document) => {
        showInArticle(shell, document, { video, markdown: false, chapter });
      }}
    />
  );
}

/** The list of the chapters of the slides: a click goes to the slide of the chapter. The chapter of the
 * open slide is the current one. */
function SlideChapters({ shell }: { shell: Pick<Shell, "side" | "slides" | "strings"> }) {
  const show = shell.slides();
  const at = useSelector(show.state, (now) => now.at);
  const paragraphs = useSelector(shell.side, (side) => side.paragraphs);
  const slides = slideRefs(paragraphs.map((paragraph) => paragraph.length));
  return (
    <ViewChapters
      shell={shell}
      view="slides"
      current={slides[at]?.chapter ?? -1}
      onChapter={(chapter) => {
        show.go(slides.findIndex((slide) => slide.chapter === chapter));
      }}
    />
  );
}

/** The list of the chapters of the article or of the slides (the titles of the timeline: the title
 * card first, #1283), with no times, each a button (`onChapter`, with the document of the page). The
 * chapter `current` is the current one (-1: none). On a narrow screen the text of the
 * article is under the panel, so its list opens with a button; it is then a part of the page. */
function ViewChapters({
  shell,
  view,
  current,
  onChapter,
}: {
  shell: Pick<Shell, "side" | "strings">;
  view: "article" | "slides";
  current: number;
  onChapter: (chapter: number, document: Document) => void;
}) {
  const chapters = useSelector(shell.side, (side) => side.chapters);
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLElement>(null);
  useReveal(panel, row, current < 0 ? null : current);
  const name = shell.strings.side.chapters;
  const article = view === "article";
  return (
    <>
      {article ? (
        <Button
          variant="ghost"
          aria-expanded={open}
          aria-controls="panel-chapters"
          onClick={() => {
            setOpen(!open);
          }}
          className="chapters-button h-11 w-full flex-none justify-between rounded-none border-t border-kumo-line px-4 wide:hidden"
        >
          {name}
          <Icon name="caret-down" className={`size-4 ${open ? "rotate-180" : ""}`} />
        </Button>
      ) : null}
      <h2
        className={`m-0 flex h-10 flex-none items-center border-b border-kumo-line px-4 text-[14px] leading-5 font-medium max-wide:h-11 ${article ? "max-wide:hidden" : ""}`}
      >
        {name}
      </h2>
      <div
        ref={panel}
        id="panel-chapters"
        className={
          article
            ? `article-chapters p-4 columns:min-h-60 columns:flex-[1_1_0px] columns:overflow-y-auto columns:overscroll-contain ${open ? "" : "max-wide:hidden"}`
            : `slide-chapters ${PANEL}`
        }
      >
        <ChapterList
          label={name}
          current={current}
          currentRef={(element) => {
            row.current = element;
          }}
          rows={chapters.map((chapter, at) => ({
            title: chapter.title,
            control: (
              <button
                type="button"
                onClick={(event) => {
                  onChapter(at, event.currentTarget.ownerDocument);
                }}
              />
            ),
          }))}
        />
      </div>
    </>
  );
}

/** The errors under the title: the message, and the text of each diagnostic. */
function Errors({ shell }: { shell: Pick<Shell, "side"> }) {
  const error = useSelector(shell.side, (side) => side.error);
  return (
    <div className="error" role="alert" hidden={error == null}>
      {error == null ? null : (
        <Banner
          variant="error"
          size="sm"
          title={error.message}
          {...(error.diagnostics.length > 0
            ? {
                description: (
                  <span className="diagnostics block font-code text-[12px] wrap-anywhere whitespace-pre-wrap">
                    {error.diagnostics.map((d) => diagnosticText(d)).join("\n")}
                  </span>
                ),
              }
            : {})}
        />
      )}
    </div>
  );
}

/** The playlist of the video `id`, as a link to its page: to the root of the site when that is the
 * page of the playlist. The video of a root has none. On aula-cloud the way up is in the top bar, so
 * the link has the word "Playlist" and no "‹". */
function Up({ shell, id }: { shell: Pick<Shell, "side" | "strings" | "cloud">; id: string | null | undefined }) {
  const listing = useSelector(shell.side, (side) => side.listing);
  const shown = listing == null ? null : shownAt(listing, id);
  if (listing == null || listing.root === "video" || shown?.kind !== "video") return null;
  const kind = shell.cloud ? shell.strings.library.playlist : null;
  return listing.root === "library" ? (
    <UpLink to="/$video/" params={{ video: shown.series.id }} kind={kind}>
      {shown.series.title}
    </UpLink>
  ) : (
    <UpLink to="/" kind={kind}>
      {shown.series.title}
    </UpLink>
  );
}

/** The panel is as wide as the player over it, and in the wide layout as its column. */
const COLUMN = "medium:mx-auto medium:w-(--aula-column) short:mx-auto short:w-(--aula-column)";

/** What the side column uses. */
export type SideColumnShell = "side" | "slides" | "ui" | "strings" | "cloud" | "playback";

/** The side column of the view of the URL. */
export function Side({ shell }: { shell: Pick<Shell, SideColumnShell> }) {
  const { listing, chosen, notice } = useSelector(
    shell.side,
    (side) => ({ listing: side.listing, chosen: side.chosen, notice: side.notice }),
    { compare: shallow },
  );
  const shown = shownView(useMatches({ select: (matches) => matches.at(-1) }));
  const { view } = shown.data;
  const at = listing == null || chosen == null ? null : shownAt(listing, chosen);
  const video = at?.kind === "video" ? at.video : null;
  // The article has its own `h1`.
  const Title = view === "article" ? "p" : "h1";
  // The layouts of main: narrow, medium (`medium`), wide (`wide`: the panel at the right, as high as
  // the viewport) and short (`short`: a landscape phone, over the others). A print of another view than
  // the player has the view only.
  const place =
    view === "video"
      ? COLUMN
      : view === "article"
        ? "max-wide:order-first max-wide:flex-none short:order-first short:h-auto print:hidden!"
        : `${COLUMN} short:h-auto print:hidden!`;
  return (
    <aside
      className={`side flex shrink-0 grow flex-col wide:sticky wide:top-0 wide:col-start-2 wide:row-start-1 wide:m-0 wide:h-dvh wide:w-auto wide:py-3 wide:pr-panel-right short:static short:p-0 ${place} ${PAGE_PART}`}
    >
      <div className="flex min-h-0 flex-1 flex-col bg-kumo-base pr-inset-right pl-inset-left wide:overflow-hidden wide:px-0 wide:rounded-xl wide:border wide:border-page-fg-2/40 short:rounded-none short:border-0 short:px-0">
        <header className="title-block flex flex-none flex-col gap-3 px-4 pt-2 pb-4">
          <div className="flex min-w-0 flex-col gap-1">
            <Up shell={shell} id={chosen} />
            <Title className="video-title m-0 text-[20px] leading-7 font-bold tracking-tight wrap-anywhere">
              {video?.title ?? ""}
            </Title>
            {notice == null ? null : <p className="notice m-0 text-[13px] text-kumo-subtle">{notice}</p>}
          </div>
          {video == null ? null : <ViewSwitch shell={shell} video={video} view={view} />}
          <Errors shell={shell} />
        </header>
        {view === "video" ? (
          <Lists shell={shell} />
        ) : view === "article" ? (
          <ArticleChapters key={shown.video} shell={shell} video={shown.video ?? ""} />
        ) : (
          <SlideChapters key={shown.video} shell={shell} />
        )}
      </div>
    </aside>
  );
}
