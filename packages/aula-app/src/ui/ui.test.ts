// @vitest-environment happy-dom
import { beforeEach, expect, test } from "vitest";

import { MARKUP } from "../markup.ts";
import { readSetting, SETTINGS, type SettingStore } from "../settings.ts";
import { Page } from "../view.ts";
import type { UiEdge } from "./edge.ts";
import { listen, uiDom } from "./render.ts";
import { start } from "./state.ts";
import { createUi, type Ui } from "./ui.ts";

// The DOM of the happy-dom environment (#1049).
// oxlint-disable-next-line no-restricted-globals -- the test environment is the browser
const doc = document;

/** A store in memory, as `localStorage`. */
const memory = (): SettingStore & { entries: Map<string, string> } => {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
};

beforeEach(() => {
  doc.body.innerHTML = MARKUP;
});

/** A UI on a new page with the store `settings`, as the app makes it: it reads the kept captions
 * one time. */
const open = (settings: SettingStore): Ui => {
  doc.body.innerHTML = MARKUP;
  const dom = uiDom(doc.body);
  const edge: UiEdge = { settings };
  const ui = createUi(dom, edge, start());
  listen(dom, (event) => {
    ui.send(event);
  });
  ui.send({ type: "kept", captions: readSetting(settings, SETTINGS.captions) });
  return ui;
};

const button = (): HTMLElement => doc.body.querySelector<HTMLElement>(".controls .captions") ?? doc.body;
const menuItem = (id: string): HTMLElement => doc.body.querySelector<HTMLElement>(`[data-item="${id}"]`) ?? doc.body;
const rowValue = (): string | null | undefined => doc.body.querySelector("[data-open=captions] .value")?.textContent;

test("a click on the captions button keeps the setting; a click back to the default removes its key", () => {
  const store = memory();
  const ui = open(store);
  button().click();
  expect(ui.state.captions).toEqual({ on: false, size: "medium" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
  expect(store.entries.get(SETTINGS.captions.key)).toBe('{"on":false,"size":"medium"}');
  button().click();
  expect(store.entries.has(SETTINGS.captions.key)).toBe(false);
});

test("a new page on the same store shows the kept captions: off, and their size", () => {
  const store = memory();
  open(store);
  menuItem("size:large").click();
  button().click();
  const ui = open(store);
  expect(ui.state.captions).toEqual({ on: false, size: "large" });
  expect(button().getAttribute("aria-pressed")).toBe("false");
  expect(rowValue()).toBe("Off");
  button().click();
  expect(rowValue()).toBe("On · Large");
  expect(doc.body.querySelector(".stage .caption")?.getAttribute("data-size")).toBe("large");
});

test("the page hides the caption line while the captions are off, and shows the text of the frame when they are on", () => {
  const store = memory();
  const page = new Page(doc, { settings: store });
  page.send({ type: "kept", captions: readSetting(store, SETTINGS.captions) });
  const line = page.captionLine;
  page.caption("A dot appears.");
  expect(line.hidden).toBe(false);
  expect(line.textContent).toBe("A dot appears.");
  button().click();
  expect(line.hidden).toBe(true);
  // A frame while they are off shows nothing.
  page.caption("Then a line.");
  expect(line.hidden).toBe(true);
  // "On" of the menu shows the text of the last frame.
  menuItem("show:on").click();
  expect(line.hidden).toBe(false);
  expect(line.textContent).toBe("Then a line.");
  // No caption at this frame: the line hides.
  page.caption(null);
  expect(line.hidden).toBe(true);
});
