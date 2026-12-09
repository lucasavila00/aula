// @vitest-environment happy-dom
import { beforeEach, expect, test } from "vitest";

import { MARKUP } from "../markup.ts";
import { Writes } from "../writes.ts";
import { listen, render, type UiDom, uiDom } from "./render.ts";
import { type ItemId, ITEMS, type UiEvent } from "./state.ts";

// The DOM of the happy-dom environment (#1049).
// oxlint-disable-next-line no-restricted-globals -- the test environment is the browser
const doc = document;

let dom: UiDom;
beforeEach(() => {
  doc.body.innerHTML = MARKUP;
  dom = uiDom(doc.body);
});

/** The item `item` of the menu. */
const item = (id: ItemId): HTMLElement => dom.items.get(id) ?? doc.body;

/** The ids of the checked items of the menu. */
const checked = (): ItemId[] => ITEMS.filter((id) => item(id).getAttribute("aria-checked") === "true");

test("the captions off, small: the button is not pressed, 'Off' and 'Small' are checked, and the row says 'Off'", () => {
  render(dom, { captions: { on: false, size: "small" } }, new Writes());
  expect(dom.captions.getAttribute("aria-pressed")).toBe("false");
  expect(checked()).toEqual(["show:off", "size:small"]);
  expect(dom.captionRow.querySelector(".value")?.textContent).toBe("Off");
  expect(dom.captionRow.getAttribute("aria-label")).toBe("Captions: Off");
  expect(dom.captionRow.getAttribute("title")).toBe("Captions: Off");
  expect(dom.captionLine.getAttribute("data-size")).toBe("small");
});

test("the captions on, large: the button is pressed, 'On' and 'Large' are checked, and the row says 'On · Large'", () => {
  const writes = new Writes();
  render(dom, { captions: { on: false, size: "small" } }, writes);
  render(dom, { captions: { on: true, size: "large" } }, writes);
  expect(dom.captions.getAttribute("aria-pressed")).toBe("true");
  expect(checked()).toEqual(["show:on", "size:large"]);
  expect(dom.captionRow.querySelector(".value")?.textContent).toBe("On · Large");
  expect(dom.captionRow.getAttribute("aria-label")).toBe("Captions: On · Large");
  expect(dom.captionLine.getAttribute("data-size")).toBe("large");
});

test("a click on the captions button or on an item of the Captions submenu is an event; a click on 'Back' is none", () => {
  const events: UiEvent[] = [];
  listen(dom, (event) => events.push(event));
  dom.captions.click();
  item("size:large").click();
  item("show:off").click();
  dom.menu.querySelector<HTMLElement>(".back")?.click();
  expect(events).toEqual([
    { type: "captions click" },
    { type: "menu click", item: "size:large" },
    { type: "menu click", item: "show:off" },
  ]);
});

test("a missing element of the UI is an error", () => {
  item("size:large").remove();
  expect(() => uiDom(doc.body)).toThrow('the page has no [data-item="size:large"]');
});
