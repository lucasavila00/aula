import { chaptersTab, videosTab } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// While a video plays, the page writes its DOM only on a frame where something that shows changes
// (#837). A write of the same value costs work too: the browser does the style, the layout and the
// paint again, and its compositor draws the window again. Firefox used about 60% of one CPU core
// that way while a video played.
//
// The test plays a chapter of a fixture video of the pages site, with captions on. On each animation
// frame it reads the markup of the player and takes the DOM changes (a MutationObserver) since the
// frame before. A frame where the markup is the same must have no DOM change, and a frame with a
// change must be one where something that shows changed in that frame: the time or caption text,
// the current word of the transcript (or chapter), the seek bar by a pixel, or its ready parts when
// the build makes more. The seek bar moves
// with a transform only: its input gets no style. In Chromium, the layouts and the style
// recalculations of the page are counted too (the DevTools protocol): about one layout for each
// change of the time text or of the caption, and no layout on the other frames.
//
// The narrator is a fake in place of the narrator workers (fast-narrator.ts), so CI downloads no
// model.

/** The long fixture video of `fixtures/pages/`, with captions. */
const VIDEO = "A Long Music Video";

/** Milliseconds that the fake narrator takes for each cue. */
const SPEAK_MS = 50;

/** Milliseconds of playback that the test counts. */
const WINDOW_MS = 5_000;

/** What the page did in the counted frames. */
interface Frames {
  /** The animation frames. */
  frames: number;
  /** The frames with a DOM change. */
  changed: number;
  /** The frames with a DOM change but the same markup: writes that change nothing that shows. */
  idleWrites: string[];
  /** The frames with a DOM change where no text, current word, seek bar pixel or ready part changed. */
  unexplainedWrites: string[];
  /** The changes of the time text and of the caption. */
  texts: number;
  /** The style writes of the seek bar's input, by the style before each. */
  seekWrites: string[];
}

test("while a chapter plays, the page writes its DOM only when something that shows changes", async ({
  page,
  browserName,
}) => {
  test.setTimeout(4 * 60_000);
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
  await page.goto("/a-long-music-video/");
  await videosTab(page);
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.locator(".controls .captions")).toHaveAttribute("aria-pressed", "true");
  // Chapter 1, with its words: a caption shows.
  await chaptersTab(page);
  await main.locator(".chapters button").nth(1).click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.locator("main .caption-text")).toHaveText(/\S/u, { timeout: 60_000 });
  // The build is done with the chapters at the position: the window counts steady playback. A
  // chapter that the build draws again in the window (its measured length) changes the chapter
  // list, the picture and the time line: real changes, with their layouts.
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  // The controls hide 3 s after the click on the chapter, with a fade of their opacity (a CSS
  // transition of 150 ms). The headless browser has no GPU compositor, so it runs the fade on the
  // main thread: a style recalculation on each frame of the fade, with no DOM change. The time
  // from the click to the window changes with the speed of the machine, so a fade at the start of
  // the window gave 0 to 6 more style recalculations. The window starts when the controls are
  // hidden and their fade is done.
  await expect(page.locator(".player")).toHaveAttribute("data-controls", "hidden", { timeout: 10_000 });
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map(async (animation) => animation.finished),
    );
  });

  const cdp = browserName === "chromium" ? await page.context().newCDPSession(page) : null;
  await cdp?.send("Performance.enable");
  const metrics = async (): Promise<Record<string, number>> =>
    Object.fromEntries(
      ((await cdp?.send("Performance.getMetrics"))?.metrics ?? []).map(({ name, value }) => [name, value]),
    );
  // The test watches the DOM changes from before the first count of the style recalculations to
  // after the last one. A frame where the page writes in the time between a count and the frames
  // of the test then has its DOM change in the count, as it has its style recalculation.
  const stop = await page.evaluateHandle(() => {
    const root = document.querySelector("main");
    const seek = document.querySelector(".seek");
    if (!root || !seek) throw new Error("no player");
    // The changes since the last frame of the test.
    let pending: MutationRecord[] = [];
    const observer = new MutationObserver((records) => {
      pending.push(...records);
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      characterData: true,
    });
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
    const shown = (selector: string): string => document.querySelector(selector)?.textContent ?? "";
    const result: Frames = { frames: 0, changed: 0, idleWrites: [], unexplainedWrites: [], texts: 0, seekWrites: [] };
    let markup = root.outerHTML;
    let texts = `${shown(".time")}\n${shown(".caption-text")}`;
    // The seek bar shows the playhead to the nearest device pixel (view.ts paintBar): the played
    // part's scaleX is that pixel step over the bar's pixels. A frame explains a bar write only
    // when the step changes, not when any transform changes.
    const played = root.querySelector<HTMLElement>(".played");
    const bar = root.querySelector(".bar");
    const pixels = Math.round((bar?.clientWidth ?? seek.clientWidth) * (window.devicePixelRatio || 1));
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
    const barStep = (): number => {
      const scale = Number.parseFloat(/scaleX\(([\d.]+)\)/.exec(played?.style.transform ?? "")?.[1] ?? "0");
      return pixels > 0 ? Math.round(scale * pixels) : scale;
    };
    const ready = root.querySelector<HTMLElement>(".ready");
    const making = root.querySelector<HTMLElement>(".making");
    // What the seek bar shows besides the playhead: the ready parts and the part being made
    // (view.ts paintReady), which change when the build makes more while the window counts.
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
    const barShown = (): string =>
      `${String(barStep())}|${ready?.style.backgroundImage ?? ""}|${ready?.getAttribute("data-span") ?? ""}|${making?.style.clipPath ?? ""}|${making?.getAttribute("data-span") ?? ""}`;
    // What shows as current: the chapter button, the transcript block and its word (view.ts).
    // By the element's place in the list of the page's aria-current elements, so two equal words
    // in a row still differ.
    const currentAll = [...root.querySelectorAll("[aria-current]")];
    const currentIds = new Map(currentAll.map((element, index) => [element, index] as const));
    let currentNext = currentAll.length;
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
    const current = (): string =>
      [...root.querySelectorAll('[aria-current="true"]')]
        .map((element) => {
          // A word span has no aria-current until it is current: it joins the map when it first is.
          if (!currentIds.has(element)) currentIds.set(element, currentNext++);
          return currentIds.get(element);
        })
        .join(",");
    let shownBar = barShown();
    let markers = current();
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
    const describe = (records: MutationRecord[]): string =>
      records
        .map(
          (r) =>
            `${r.type} ${r.attributeName ?? ""} on ${r.target instanceof Element ? r.target.className : r.target.nodeName}`,
        )
        .join(", ");
    // Takes the changes since the last call.
    const take = (): void => {
      const records = [...pending, ...observer.takeRecords()];
      pending = [];
      const now = root.outerHTML;
      const nowTexts = `${shown(".time")}\n${shown(".caption-text")}`;
      const nowShownBar = barShown();
      const nowMarkers = current();
      if (records.length > 0) result.changed++;
      if (records.length > 0 && now === markup) result.idleWrites.push(describe(records));
      if (
        records.length > 0 &&
        nowTexts === texts &&
        nowShownBar === shownBar &&
        nowMarkers === markers &&
        now !== markup
      )
        result.unexplainedWrites.push(describe(records));
      for (const record of records) {
        if (record.target === seek && record.attributeName === "style") result.seekWrites.push(record.oldValue ?? "");
      }
      if (nowTexts !== texts) result.texts++;
      markup = now;
      texts = nowTexts;
      shownBar = nowShownBar;
      markers = nowMarkers;
    };
    let request = 0;
    const frame = (): void => {
      result.frames++;
      take();
      request = requestAnimationFrame(frame);
    };
    request = requestAnimationFrame(frame);
    return (): Frames => {
      cancelAnimationFrame(request);
      take();
      observer.disconnect();
      return result;
    };
  });
  const before = await metrics();
  await page.waitForTimeout(WINDOW_MS);
  const after = await metrics();
  const frames = await stop.evaluate((stopFrames) => stopFrames());
  await expect(main).toHaveAttribute("data-playback", "playing");
  const count = (name: string): number => (after[name] ?? 0) - (before[name] ?? 0);
  const layouts = count("LayoutCount");
  const styles = count("RecalcStyleCount");
  const line = `${String(frames.frames)} frames, ${String(frames.changed)} with a DOM change, ${String(frames.unexplainedWrites.length)} with no change that shows, ${String(frames.texts)} changes of the time or the caption${cdp ? `, ${String(layouts)} layouts, ${String(styles)} style recalculations` : ""}.`;
  console.log(line);
  test.info().annotations.push({ type: "DOM writes", description: line });

  // The page ran: frames came, and the time changed.
  expect(frames.frames).toBeGreaterThan(WINDOW_MS / 100);
  expect(frames.texts).toBeGreaterThanOrEqual(3);
  // No write on a frame where nothing that shows changes.
  expect(frames.idleWrites).toEqual([]);
  // The seek bar's input gets no style while it plays (before #837 the page wrote a gradient as
  // its background on each frame): the bar moves with a transform on its own elements.
  expect(frames.seekWrites).toEqual([]);
  // No write on a frame where nothing that shows changed in that frame. The old form of this
  // check, changed frames under a quarter of all frames, counted writes per second against
  // frames per second: the time text changes once a second and the bar by a pixel whenever the
  // playhead crosses one, in video time, so the same page wrote about 40 changed frames in the
  // window on a fast machine (188 frames) and on a slow one (133 frames in CI, 76 on one shared
  // CPU), and the ratio failed only where the browser was slow. Whether a frame's change is
  // explained does not depend on how many frames the browser drew.
  expect(frames.unexplainedWrites).toEqual([]);
  if (cdp) {
    // About one layout for each change of a text: no layout on the other frames. Before #837 the
    // page did a layout on each frame.
    expect(layouts).toBeLessThanOrEqual(frames.texts + 3);
    // A style recalculation only on a frame with a change.
    expect(styles).toBeLessThanOrEqual(frames.changed + 3);
  }
});
