// The panel beside the video, the article and the slides. From the top: the way back, the place in
// the playlist, the title, and the views. Then one list at a time, in tabs: Chapters, Transcript (only
// of the video) and Playlist.
import { Banner, Button, Tabs } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import { useState } from "react";

import { chapterLabel } from "../../../../aula-player/src/views.ts";
import { AllVideosButton } from "./all-videos-button.tsx";
import { clock } from "../../../../aula-player/src/timeline.ts";
import { fill } from "../../../../aula-player/src/ui-catalog/index.ts";
import { chapterCount, isMain, type MockPlaylist, type MockVideo, STRINGS, WORDS } from "./data.ts";
import { SideList } from "./side-list.tsx";
import { Transcript } from "./transcript.tsx";

export type View = "video" | "article" | "slides";
export type List = "chapters" | "transcript" | "playlist";

const VIEWS: readonly View[] = ["video", "article", "slides"];

/** What the panel shows, and what a click in it does. */
export interface PanelProps {
  readonly playlist: MockPlaylist;
  readonly video: MockVideo;
  readonly view: View;
  /** The article shows its text as Markdown. */
  readonly markdown: boolean;
  readonly list: List;
  readonly chapter: number;
  /** The block of the transcript that the voice says now. */
  readonly cue: number;
  /** The error of the video, with its diagnostics. */
  readonly error?: { readonly message: string; readonly diagnostics: string } | null | undefined;
  /** The line that the theme of the video puts below its title. */
  readonly notice?: string | null | undefined;
  readonly onAllVideos: () => void;
  readonly onVideo: (at: number) => void;
  readonly onView: (view: View) => void;
  readonly onMarkdown: () => void;
  readonly onList: (list: List) => void;
  readonly onChapter: (at: number) => void;
  readonly onCue: (chapter: number, cue: number) => void;
}

/** The value of a tab as its type. */
const pick = <T extends string>(values: readonly T[], value: string): T | null | undefined =>
  values.find((one) => one === value);

const TAB = "px-2 py-0 text-[14px] leading-5 font-medium text-kumo-subtle aria-selected:text-kumo-strong";

/** Scrolls the list to its current row, and never the page. A ref callback: it runs when the row
 * becomes the current one. */
const reveal = (row: HTMLElement | null | undefined): void => {
  const box = row?.closest<HTMLElement>("[data-list]");
  if (row == null || box == null || box.scrollHeight <= box.clientHeight) return;
  const place = row.getBoundingClientRect();
  const frame = box.getBoundingClientRect();
  if (place.top >= frame.top && place.bottom <= frame.bottom) return;
  box.scrollTop += place.top - frame.top - (frame.height - place.height) / 2;
};

function Head({ playlist, video, view, markdown, error, notice, onAllVideos, onView, onMarkdown }: PanelProps) {
  const place = playlist.videos.indexOf(video) + 1;
  // The article has its own `h1`.
  const Title = view === "article" ? "p" : "h1";
  return (
    <header className="flex flex-none flex-col gap-3 px-4 pt-2 pb-4">
      <AllVideosButton onClick={onAllVideos} />
      <div className="flex flex-col gap-1">
        <p className="m-0 text-kumo-subtle">
          {playlist.title}
          {playlist.videos.length > 1 && (
            <> · {fill(STRINGS.title.place, { place: String(place), total: String(playlist.videos.length) })}</>
          )}
        </p>
        <Title className="m-0 text-[20px] leading-7 font-bold tracking-tight wrap-anywhere">{video.title}</Title>
        {notice != null && <p className="m-0 text-[13px] text-kumo-subtle">{notice}</p>}
      </div>
      {isMain(video) && (
        <div className="flex items-center justify-between gap-2">
          <Tabs
            aria-label={STRINGS.side.views}
            value={view}
            onValueChange={(value) => onView(pick(VIEWS, value) ?? "video")}
            className="max-wide:h-10 max-wide:[&>[data-kumo-part=track]]:h-10"
            listClassName="max-wide:h-10"
            tabs={VIEWS.map((value) => ({ value, label: STRINGS.views[value] }))}
          />
          <Button
            variant="secondary"
            aria-pressed={markdown}
            onClick={onMarkdown}
            className="h-8 aria-pressed:bg-kumo-tint aria-pressed:ring-kumo-brand max-wide:h-10"
          >
            {WORDS.markdown}
          </Button>
        </div>
      )}
      {error != null && (
        <div role="alert">
          <Banner
            variant="error"
            size="sm"
            title={error.message}
            description={
              <span className="font-code text-[12px] wrap-anywhere whitespace-pre-wrap">{error.diagnostics}</span>
            }
          />
        </div>
      )}
    </header>
  );
}

export function SidePanel(props: PanelProps) {
  const { playlist, video, view, chapter, cue, onVideo, onList, onChapter, onCue } = props;
  // On a narrow screen, the article comes first: its lists open with a click.
  const [open, setOpen] = useState(false);
  const lists: readonly List[] = [
    "chapters",
    ...(view === "video" ? (["transcript"] as const) : []),
    ...(playlist.videos.length > 1 ? (["playlist"] as const) : []),
  ];
  const list = pick(lists, props.list) ?? "chapters";
  const names: Readonly<Record<List, string>> = {
    chapters: STRINGS.side.chapters,
    transcript: STRINGS.side.transcript,
    playlist: WORDS.playlist,
  };
  const folded = view === "article" && !open ? "max-wide:hidden" : "";
  return (
    <aside className="flex min-h-0 flex-1 flex-col overflow-hidden bg-kumo-base wide:rounded-xl wide:border wide:border-page-fg-2/40">
      <Head {...props} />
      {view === "article" && (
        <Button
          variant="ghost"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="h-11 w-full flex-none justify-between rounded-none border-t border-kumo-line px-4 wide:hidden"
        >
          {WORDS.chaptersAndPlaylist}
          <Icon name="caret-down" className={open ? "rotate-180" : ""} />
        </Button>
      )}
      <Tabs
        variant="underline"
        aria-label={STRINGS.side.lists}
        activateOnFocus
        value={list}
        onValueChange={(value) => onList(pick(lists, value) ?? "chapters")}
        className={`flex-none ${folded}`}
        listClassName="h-10 max-wide:h-11 gap-1 border-kumo-line px-2 pb-0"
        tabs={lists.map((value) => ({ value, label: names[value], className: TAB }))}
      />
      <div
        key={list}
        data-list
        role="tabpanel"
        aria-label={names[list]}
        className={`min-h-60 flex-[1_1_0px] overflow-y-auto overscroll-contain p-4 ${folded}`}
      >
        {list === "chapters" && (
          <SideList
            label={names.chapters}
            rows={video.chapters.map(({ title, start }, at) => ({
              number: String(at),
              title,
              label: chapterLabel(at, title, view === "video" ? clock(start) : null),
              end: view === "video" ? clock(start) : null,
            }))}
            current={chapter}
            currentRef={reveal}
            onPick={onChapter}
          />
        )}
        {list === "transcript" && <Transcript video={video} current={cue} currentRef={reveal} onPlay={onCue} />}
        {list === "playlist" && (
          <SideList
            label={names.playlist}
            rows={playlist.videos.map((one, at) => ({
              number: String(at + 1),
              title: one.title,
              label: `${String(at + 1)}. ${one.title}`,
              below: chapterCount(one),
            }))}
            current={playlist.videos.indexOf(video)}
            currentRef={reveal}
            onPick={onVideo}
          />
        )}
      </div>
    </aside>
  );
}
