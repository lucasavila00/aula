// The real player, stopped at a fixed moment: a page of a site that `aula build` wrote
// (build-player-site.ts), in a frame. The frame is of the same origin, so the story does what a
// viewer does: it moves the seek bar and clicks the buttons of the player. The player has no code
// for the stories.

import { type AfterVideo, MODE_FRAME, type NextVideo, type PlayerMessage, readStart, START_ID } from "aula-contract";

import { sendAfter, sendTakes } from "aula-cloud-client/player-messages";
import { SETTINGS } from "@beff/aula-player/settings";
import { playerFile } from "./data.ts";
import type { Mode } from "./overview.tsx";
import { NARRATOR } from "./paragraphs.ts";

/** The root of the site of the player, as aula-cloud gives it, and of the site of a static host, which has
 * the pages of the lists. */
const SITE = playerFile("site/");
const LISTS = playerFile("lists/");
/** The folder of the video that the stories show. */
const VIDEO = "bank-funding-and-solvency/";

/** Waits until `test` is true of the document `page`. Each change of an attribute or an element
 * asks again. */
function until(page: Document, test: () => boolean): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  const observer = new MutationObserver(() => {
    if (!test()) return;
    observer.disconnect();
    resolve();
  });
  observer.observe(page, { attributes: true, childList: true, subtree: true });
  if (test()) {
    observer.disconnect();
    resolve();
  }
  return promise;
}

/** Waits until the page has an element for `selector`. */
const shows = (page: Document, selector: string): Promise<void> =>
  until(page, () => page.querySelector(selector) != null);

/** Waits until the player works, or does not (`data-working` of its `main`). */
const works = (page: Document, working: boolean): Promise<void> =>
  until(page, () => page.querySelector("main")?.dataset["working"] === String(working));

/** Moves the seek bar to video second `seconds`, as a viewer does. */
function seek(page: Document, seconds: number): void {
  const bar = page.querySelector<HTMLInputElement>(".seek");
  if (bar == null) throw new Error("the player has no seek bar");
  bar.value = String(seconds);
  bar.dispatchEvent(new Event("change", { bubbles: true }));
}

function click(page: Document, selector: string): void {
  const button = page.querySelector<HTMLElement>(selector);
  if (button == null) throw new Error(`the player has no ${selector}`);
  button.click();
}

/** Seeks to a chapter that is not loaded yet, and waits until the player has it. */
async function seekFar(page: Document, seconds: number): Promise<void> {
  seek(page, seconds);
  await works(page, true);
  await works(page, false);
}

/** A second in the middle of the third chapter, with a full picture and a caption. */
const MIDDLE = 225;

/** Opens the settings menu in the middle of the video, and clicks its rows `rows`, one after the other. */
async function openRows(page: Document, rows: readonly string[]): Promise<void> {
  await seekFar(page, MIDDLE);
  click(page, ".settings-button");
  for (const row of rows) {
    await shows(page, `[data-item=${row}]`);
    click(page, `[data-item=${row}]`);
  }
}

/** The second video of the playlist as the next one: its page has what the player reads of it. */
async function nextVideo(): Promise<NextVideo> {
  const link = new URL("bank-reserves/index.html", SITE).href;
  // A frame that runs no script: it only gives the document of the page.
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.hidden = true;
  const { promise: loaded, resolve } = Promise.withResolvers<void>();
  frame.addEventListener("load", () => resolve(), { once: true });
  frame.src = link;
  document.body.append(frame);
  await loaded;
  const start = readStart(frame.contentDocument?.getElementById(START_ID)?.textContent ?? "");
  frame.remove();
  if ("refused" in start) throw new Error(start.refused);
  const { files, player } = start.value;
  return { title: player.title, link, files, player };
}

/** Seeks to the end and plays it. */
async function playEnd(page: Document): Promise<void> {
  await seekFar(page, Number.MAX_SAFE_INTEGER);
  click(page, ".controls .play");
}

/** A moment: the folder of its page, its site when it is not `SITE`, and what it does there. */
interface MomentPage {
  readonly folder: string;
  readonly site?: string | null | undefined;
  /** What comes after the video: the web app sends it when the frame loads. */
  readonly after?: (() => Promise<AfterVideo<NextVideo>>) | null | undefined;
  readonly show?: ((page: Document) => Promise<void>) | null | undefined;
}

/** A moment of the page of the video: `show` runs after the player has loaded the start of the video,
 * paused at 0:00. */
const inVideo = (show: (page: Document) => Promise<void>): MomentPage => ({
  folder: VIDEO,
  show: async (page) => {
    await works(page, false);
    await show(page);
  },
});

const MOMENTS = {
  allVideos: { folder: "", site: LISTS },
  playlist: { folder: "how-banks-work/", site: LISTS },
  // The title card fades in from an empty picture: at this second it is complete.
  ready: inVideo(async (page) => seek(page, 1.5)),
  playing: inVideo((page) => seekFar(page, MIDDLE)),
  transcript: inVideo(async (page) => {
    await seekFar(page, MIDDLE);
    click(page, "[data-tab=transcript]");
  }),
  settings: inVideo(async (page) => {
    await seekFar(page, MIDDLE);
    click(page, ".settings-button");
  }),
  voices: inVideo((page) => openRows(page, ["narrator"])),
  info: inVideo((page) => openRows(page, ["advanced", "info"])),
  article: { folder: `${VIDEO}article/` },
  slides: { folder: `${VIDEO}slides/` },
  end: {
    ...inVideo(playEnd),
    after: async () => ({ type: "video", number: 2, next: await nextVideo() }),
  },
  endOfPlaylist: {
    ...inVideo(playEnd),
    after: () => Promise.resolve({ type: "end", playlist: "How banks work" }),
  },
} satisfies Record<string, MomentPage>;

export type Moment = keyof typeof MOMENTS;

/** The player at `moment`, in the mode of the toolbar. */
export function PlayerAt({ moment, mode }: { readonly moment: Moment; readonly mode: Mode }) {
  // A plain ref callback (#1554): it opens the page of the player in the new frame.
  const open = (frame: HTMLIFrameElement | null | undefined): void => {
    if (frame == null) return;
    localStorage.setItem(SETTINGS.mode.key, JSON.stringify(SETTINGS.mode.keep(mode)));
    const { folder, site, after, show }: MomentPage = MOMENTS[moment];
    const start = async (): Promise<void> => {
      // The page of the video shows this story in its frame: it gets the voice, as from the player of aula-cloud.
      const voice: PlayerMessage = { type: "aula-narrator", narrator: NARRATOR };
      parent.postMessage(voice, "*");
      // As the web app does for a published video: the player shows the button **New issue**.
      sendTakes(frame, "issue");
      if (after != null) sendAfter(frame, await after());
      const page = frame.contentDocument;
      if (page != null) await show?.(page);
    };
    frame.addEventListener("load", () => void start(), { once: true });
    // The URL names `index.html`: the server of `pnpm storybook` does not find it for a folder.
    frame.src = new URL(`${folder}index.html`, site ?? SITE).href;
  };
  // The name of the frame gives the mode, as in aula-cloud. A page of a static host reads the kept setting.
  return (
    <iframe
      key={`${moment} ${mode}`}
      ref={open}
      name={MODE_FRAME + mode}
      title="The player"
      className="block h-dvh w-full border-0"
    />
  );
}
