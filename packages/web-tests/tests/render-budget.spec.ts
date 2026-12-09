import { expect, test } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// While a video plays, the page writes its DOM only on a frame where something that shows changes
// (#837). A write of the same value costs work too: the browser does the style, the layout and the
// paint again, and its compositor draws the window again. Firefox used about 60% of one CPU core
// that way while a video played.
//
// The test plays a chapter of a real video of the Pages build, with captions on. On each animation
// frame it reads the markup of the player and takes the DOM changes (a MutationObserver) since the
// frame before. A frame where the markup is the same must have no DOM change. The seek bar moves
// with a transform only: its input gets no style. In Chromium, the layouts and the style
// recalculations of the page are counted too (the DevTools protocol): about one layout for each
// change of the time text or of the caption, and no layout on the other frames.
//
// The narrator is a fake in place of the narrator workers (fast-narrator.ts), so CI downloads no
// model.

/** A real video of projects/, with captions. */
const VIDEO = "From Request to Video";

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
  await page.goto("/");
  await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.locator(".controls .captions")).toHaveAttribute("aria-pressed", "true");
  // Chapter 1, with its words: a caption shows.
  await main.locator(".chapters button").nth(1).click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.locator("main .caption")).toBeVisible({ timeout: 60_000 });
  // The build is done with the chapters at the position: the window counts steady playback. A
  // chapter that the build draws again in the window (its measured length) changes the chapter
  // list, the picture and the time line: real changes, with their layouts.
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });

  const cdp = browserName === "chromium" ? await page.context().newCDPSession(page) : null;
  await cdp?.send("Performance.enable");
  const metrics = async (): Promise<Record<string, number>> =>
    Object.fromEntries(
      ((await cdp?.send("Performance.getMetrics"))?.metrics ?? []).map(({ name, value }) => [name, value]),
    );
  // PROBE (temporary, #render-budget): a trace of the window, to find the style recalculations
  // that come with no DOM change.
  await cdp?.send("Tracing.start", {
    categories: "devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack",
    transferMode: "ReturnAsStream",
  });
  const before = await metrics();
  const frames = await page.evaluate(async (ms): Promise<Frames> => {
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
    const result: Frames = { frames: 0, changed: 0, idleWrites: [], texts: 0, seekWrites: [] };
    let markup = root.outerHTML;
    let texts = `${shown(".time")}\n${shown(".caption")}`;
    let end = Number.POSITIVE_INFINITY;
    await new Promise<void>((resolve) => {
      const frame = (time: number): void => {
        if (end === Number.POSITIVE_INFINITY) end = time + ms;
        const records = [...pending, ...observer.takeRecords()];
        pending = [];
        const now = root.outerHTML;
        const nowTexts = `${shown(".time")}\n${shown(".caption")}`;
        result.frames++;
        if (records.length > 0) result.changed++;
        console.timeStamp(`F ${String(records.length)}`);
        if (records.length > 0 && now === markup)
          result.idleWrites.push(
            records
              .map(
                (r) =>
                  `${r.type} ${r.attributeName ?? ""} on ${r.target instanceof Element ? r.target.className : r.target.nodeName}`,
              )
              .join(", "),
          );
        for (const record of records) {
          if (record.target === seek && record.attributeName === "style") result.seekWrites.push(record.oldValue ?? "");
        }
        if (nowTexts !== texts) result.texts++;
        markup = now;
        texts = nowTexts;
        if (time < end) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    observer.disconnect();
    return result;
  }, WINDOW_MS);
  const after = await metrics();
  if (cdp) {
    /* oxlint-disable typescript/no-explicit-any, typescript/no-unsafe-type-assertion -- a temporary probe */
    const complete = new Promise<{ stream?: string }>((resolve) => {
      cdp.once("Tracing.tracingComplete", resolve);
    });
    await cdp.send("Tracing.end");
    const { stream } = await complete;
    let data = "";
    for (;;) {
      const chunk = await cdp.send("IO.read", { handle: stream ?? "" });
      data += chunk.data;
      if (chunk.eof) break;
    }
    type Event = { name: string; ts: number; tid: number; ph: string; dur?: number; args?: Record<string, any> };
    const parsed = JSON.parse(data) as { traceEvents: Event[] } | Event[];
    const events = (Array.isArray(parsed) ? parsed : parsed.traceEvents).toSorted((a, b) => a.ts - b.ts);
    const recalc = events.find((e) => e.name === "UpdateLayoutTree");
    const thread = events.filter((e) => e.tid === recalc?.tid);
    let frame = "none";
    let frameTs = 0;
    for (const e of thread) {
      const at = ((e.ts - (thread[0]?.ts ?? 0)) / 1000).toFixed(1);
      if (e.name === "TimeStamp") {
        frame = String(e.args?.data?.message);
        frameTs = e.ts;
      } else if (e.name === "UpdateLayoutTree" || e.name === "ScheduleStyleRecalculation" || e.name === "Layout") {
        const stack = (
          (e.args?.data?.stackTrace ?? e.args?.beginData?.stackTrace ?? []) as {
            functionName: string;
            url: string;
            lineNumber: number;
          }[]
        )
          .slice(0, 4)
          .map((f) => `${f.functionName}@${f.url.split("/").at(-1) ?? ""}:${String(f.lineNumber)}`)
          .join(" < ");
        const enclosing = thread
          .filter((o) => o.ph === "X" && o !== e && o.ts <= e.ts && e.ts <= o.ts + (o.dur ?? 0))
          .map((o) => o.name)
          .slice(-3)
          .join(">");
        console.log(
          `PROBE ${at} ms ${e.name} els=${String(e.args?.elementCount ?? "")} last frame "${frame}" ${((e.ts - frameTs) / 1000).toFixed(1)} ms ago; in ${enclosing}; ${stack}`,
        );
      }
    }
    /* oxlint-enable typescript/no-explicit-any, typescript/no-unsafe-type-assertion */
  }
  await expect(main).toHaveAttribute("data-playback", "playing");
  const count = (name: string): number => (after[name] ?? 0) - (before[name] ?? 0);
  const layouts = count("LayoutCount");
  const styles = count("RecalcStyleCount");
  const line = `${String(frames.frames)} frames, ${String(frames.changed)} with a DOM change, ${String(frames.texts)} changes of the time or the caption${cdp ? `, ${String(layouts)} layouts, ${String(styles)} style recalculations` : ""}.`;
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
  // Most frames touch nothing: the time changes once a second, the bar by a pixel now and then.
  expect(frames.changed).toBeLessThan(frames.frames / 4);
  if (cdp) {
    // About one layout for each change of a text: no layout on the other frames. Before #837 the
    // page did a layout on each frame.
    expect(layouts).toBeLessThanOrEqual(frames.texts + 3);
    // A style recalculation only on a frame with a change.
    expect(styles).toBeLessThanOrEqual(frames.changed + 3);
  }
});
