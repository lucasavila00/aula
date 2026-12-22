// The panel beside the video, the article, the slides and the Markdown. From the top: the way up to
// the playlist, the title, and the views. Then the chapters. Only the video has a transcript, so only
// it has the tabs Chapters and Transcript.
import { Banner, Button, Tabs } from "@cloudflare/kumo";
import { Icon } from "aula-ui/icon";
import { useState } from "react";

import { ChapterList } from "./chapter-list.tsx";
import { type MockPlaylist, type MockVideo, STRINGS, type View, WORDS } from "./data.ts";
import { Transcript } from "./transcript.tsx";
import { UpButton } from "./up-button.tsx";

export type List = "chapters" | "transcript";

const LISTS: readonly List[] = ["chapters", "transcript"];
/** The name of each view. */
const VIEW_NAMES: Readonly<Record<View, string>> = { ...STRINGS.views, markdown: WORDS.markdown };

/** What the panel shows, and what a click in it does. */
export interface PanelProps {
  /** The playlist of the video, or null: the way up then goes to all videos. */
  readonly playlist: MockPlaylist | null | undefined;
  readonly video: MockVideo;
  readonly view: View;
  readonly list: List;
  readonly chapter: number;
  /** The block of the transcript that the voice says now. */
  readonly cue: number;
  /** The error of the video, with its diagnostics. */
  readonly error?: { readonly message: string; readonly diagnostics: string } | null | undefined;
  /** The line that the theme of the video puts below its title. */
  readonly notice?: string | null | undefined;
  readonly onUp: () => void;
  readonly onView: (view: View) => void;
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

function Head({ playlist, video, view, error, notice, onUp, onView }: PanelProps) {
  // The article has its own `h1`.
  const Title = view === "article" ? "p" : "h1";
  return (
    <header className="flex flex-none flex-col gap-3 px-4 pt-2 pb-4">
      <div className="flex min-w-0 flex-col gap-1">
        <UpButton to={playlist?.title ?? STRINGS.library.allVideos} onClick={onUp} />
        <Title className="m-0 text-[20px] leading-7 font-bold tracking-tight wrap-anywhere">{video.title}</Title>
        {notice != null && <p className="m-0 text-[13px] text-kumo-subtle">{notice}</p>}
      </div>
      {video.views.length > 1 && (
        // `px-2`: with Kumo's own space, the four names in Spanish are wider than the panel.
        <Tabs
          aria-label={STRINGS.side.views}
          value={view}
          onValueChange={(value) => onView(pick(video.views, value) ?? "video")}
          className="self-start max-wide:h-10 max-wide:[&>[data-kumo-part=track]]:h-10"
          listClassName="max-wide:h-10"
          tabs={video.views.map((value) => ({ value, label: VIEW_NAMES[value], className: "px-2" }))}
        />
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
  const { video, view, chapter, cue, onList, onChapter, onCue } = props;
  // On a narrow screen, the text of the article comes first: its chapters open with a click.
  const [open, setOpen] = useState(false);
  const text = view === "article" || view === "markdown";
  const list = view === "video" ? props.list : "chapters";
  const names: Readonly<Record<List, string>> = {
    chapters: STRINGS.side.chapters,
    transcript: STRINGS.side.transcript,
  };
  return (
    <aside className="flex min-h-0 flex-1 flex-col overflow-hidden bg-kumo-base wide:rounded-xl wide:border wide:border-page-fg-2/40">
      <Head {...props} />
      {text && (
        <Button
          variant="ghost"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="h-11 w-full flex-none justify-between rounded-none border-t border-kumo-line px-4 wide:hidden"
        >
          {names.chapters}
          <Icon name="caret-down" className={open ? "rotate-180" : ""} />
        </Button>
      )}
      {view === "video" ? (
        <Tabs
          variant="underline"
          aria-label={STRINGS.side.lists}
          activateOnFocus
          value={list}
          onValueChange={(value) => onList(pick(LISTS, value) ?? "chapters")}
          className="flex-none"
          listClassName="h-10 gap-1 border-kumo-line px-2 pb-0 max-wide:h-11"
          tabs={LISTS.map((value) => ({ value, label: names[value], className: TAB }))}
        />
      ) : (
        <h2
          className={`m-0 flex h-10 flex-none items-center border-b border-kumo-line px-4 text-[14px] leading-5 font-medium max-wide:h-11 ${
            text ? "max-wide:hidden" : ""
          }`}
        >
          {names.chapters}
        </h2>
      )}
      <div
        key={list}
        data-list
        {...(view === "video" ? { role: "tabpanel", "aria-label": names[list] } : {})}
        className={`min-h-60 flex-[1_1_0px] overflow-y-auto overscroll-contain p-4 ${text && !open ? "max-wide:hidden" : ""}`}
      >
        {list === "chapters" ? (
          <ChapterList
            video={video}
            times={view === "video"}
            current={chapter}
            currentRef={reveal}
            onPick={onChapter}
          />
        ) : (
          <Transcript video={video} current={cue} currentRef={reveal} onPlay={onCue} />
        )}
      </div>
    </aside>
  );
}
