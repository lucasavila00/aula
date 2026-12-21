// The real player, stopped at a fixed moment: the page of a fixture video that `aula build` wrote
// (build-player-site.ts), in a frame. The frame is of the same origin, so the story does what a
// viewer does: it moves the seek bar and clicks the buttons of the player. The player has no code
// for the stories.

import { SETTINGS, siteStore } from "../../../aula-player/src/settings.ts";
import { playerFile } from "./data.ts";
import type { Mode } from "./overview.tsx";

/** The root of the site of the player, and the page of the video that the stories show. The URL names
 * `index.html`: the server of `pnpm storybook` does not find it for a folder. */
const SITE = playerFile("site/");
const PAGE = new URL("bank-funding-and-solvency/index.html", SITE).href;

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

/** The build of the player is `state` (`data-build` of its `main`). */
const build = (page: Document, state: "running" | "done"): Promise<void> =>
  until(page, () => page.querySelector("main")?.dataset["build"] === state);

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

/** Seeks to a chapter that is not drawn yet, and waits until the build made it: the times of the
 * chapters are exact then. */
async function seekFar(page: Document, seconds: number): Promise<void> {
  seek(page, seconds);
  await build(page, "running");
  await build(page, "done");
  seek(page, seconds);
}

/** A second in the middle of the third chapter, with a full picture and a caption. */
const MIDDLE = 225;

/** What each moment does after the player has built the start of the video, paused at 0:00. */
const MOMENTS = {
  // The title card fades in from an empty picture: at this second it is complete.
  ready: async (page: Document) => seek(page, 1.5),
  playing: (page: Document) => seekFar(page, MIDDLE),
  chapters: async (page: Document) => {
    await seekFar(page, MIDDLE);
    // The list of the videos of the series is closed, so the chapters have the side column.
    const list = page.querySelector(".playlist > button");
    if (list?.getAttribute("aria-expanded") === "true") click(page, ".playlist > button");
  },
  settings: async (page: Document) => {
    await seekFar(page, MIDDLE);
    click(page, ".settings-button");
  },
  info: async (page: Document) => {
    await seekFar(page, MIDDLE);
    click(page, ".settings-button");
    await until(page, () => page.querySelector("[data-item=info]") != null);
    click(page, "[data-item=info]");
  },
  end: async (page: Document) => {
    await seekFar(page, Number.MAX_SAFE_INTEGER);
    click(page, ".controls .play");
  },
} satisfies Record<string, (page: Document) => Promise<void>>;

export type Moment = keyof typeof MOMENTS;

/** The player at `moment`, in the mode of the toolbar: the viewer's Appearance setting. */
export function PlayerAt({ moment, mode }: { readonly moment: Moment; readonly mode: Mode }) {
  // A plain ref callback (#1554): it opens the page of the player in the new frame.
  const open = (frame: HTMLIFrameElement | null | undefined): void => {
    if (frame == null) return;
    siteStore(localStorage, SITE).setItem(SETTINGS.mode.key, JSON.stringify(SETTINGS.mode.keep(mode)));
    const show = async (): Promise<void> => {
      const page = frame.contentDocument;
      if (page == null) return;
      await build(page, "done");
      await MOMENTS[moment](page);
    };
    frame.addEventListener("load", () => void show(), { once: true });
    frame.src = PAGE;
  };
  return <iframe key={`${moment} ${mode}`} ref={open} title="The player" className="block h-dvh w-full border-0" />;
}
