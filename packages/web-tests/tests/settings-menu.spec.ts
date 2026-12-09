import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The settings menu of the player keeps each row on one line (#1026), on the isolated page of
// `aula web examples`, which runs every voice. The narrator is a fake that answers at once, so CI
// downloads no model. The page opens on its first video, whose project recommends aula-voice. The
// values of the rows come from a kept setting: the values, their names and their tooltips are
// tested with no browser (src/ui/ of aula-app, #1049). Only the layout needs a browser.

/** The narrowest width of the page where the control bar of the player fits next to the list of
 * videos (its buttons need about 370 px, and the list is 21rem wide), and a desktop width. */
const WIDTHS = [
  { name: "the narrowest width", viewport: { width: 800, height: 600 } },
  { name: "a desktop width", viewport: { width: 1280, height: 800 } },
];

/** The Narrator row of the open settings menu `menu`. */
const narrator = (menu: Locator): Locator => menu.getByRole("menuitem", { name: /^Narrator/ });

/** Waits for the splash to go: the player is ready. */
const ready = async (page: Page): Promise<void> => {
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
};

/** Opens the settings menu with a click. */
const openMenu = async (page: Page): Promise<Locator> => {
  await page.getByRole("button", { name: "Settings" }).click();
  const menu = page.getByRole("menu", { name: "Settings" });
  await expect(menu).toBeVisible();
  return menu;
};

/** For each element of `selector` that shows on the page: its text, and true when it is one line
 * (its height is less than one and a half of its line). */
const lines = (page: Page, selector: string): Promise<[string, boolean][]> =>
  page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element): [string, boolean] => {
        const style = getComputedStyle(element);
        const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
        return [element.textContent, element.getBoundingClientRect().height < line * 1.5];
      }),
  );

/** Checks that each row of the open settings menu is one line: its name and its value, with the
 * same height for each row. */
const oneLine = async (page: Page, menu: Locator): Promise<void> => {
  for (const [text, single] of await lines(
    page,
    "#settings-menu [data-panel=main] .name, #settings-menu [data-panel=main] .value",
  ))
    expect(single, `"${text}" is one line`).toBe(true);
  const heights = await menu
    .getByRole("menuitem")
    .evaluateAll((rows) =>
      rows.filter((row) => row.getClientRects().length > 0).map((row) => row.getBoundingClientRect().height),
    );
  expect(new Set(heights).size).toBe(1);
};

/** At each width, each row of the settings menu is one line, with the value `value` in the
 * Narrator row. */
const eachWidth = async (page: Page, value: string): Promise<void> => {
  for (const { name, viewport } of WIDTHS) {
    await test.step(`at ${name}, each row of the settings menu is one line, with "${value}" in the Narrator row`, async () => {
      await page.setViewportSize(viewport);
      const menu = await openMenu(page);
      await expect(narrator(menu).locator(".value")).toHaveText(value);
      await oneLine(page, menu);
      await page.keyboard.press("Escape");
    });
  }
};

// One page for each value of the Narrator row: "Use recommended", then a kept voice with the
// longest name, Elodie-Rose. The style of a narrow menu stays on the page: the ellipsis is last on
// the first page, and the reload takes the style away.
test("each row of the settings menu is one line at each width, and a value too long for its row ends with an ellipsis", async ({
  page,
}) => {
  const [narrowest] = WIDTHS;
  if (!narrowest) throw new Error("no width");
  await page.setViewportSize(narrowest.viewport);
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  await ready(page);
  // "Use recommended": "Auto · <name>".
  await eachWidth(page, "Auto · aula-voice");
  await test.step("the name of each voice in the dialog of the voices is one line; its description can wrap", async () => {
    const menu = await openMenu(page);
    await narrator(menu).click();
    await expect(page.getByRole("dialog", { name: "Narrator" })).toBeVisible();
    for (const [text, single] of await lines(page, ".voices .voice-name"))
      expect(single, `"${text}" is one line`).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Narrator" })).toBeHidden();
  });
  await test.step("a value too long for its row ends with an ellipsis, and the name of the row has its full text", async () => {
    // A menu narrower than its rows: the value of the Narrator row does not fit.
    await page.addStyleTag({ content: ".settings-menu { max-width: 150px !important; min-width: 0 !important; }" });
    const menu = await openMenu(page);
    const row = narrator(menu);
    const value = row.locator(".value");
    await expect(value).toHaveText("Auto · aula-voice");
    expect(
      await value.evaluate((element) => ({
        cut: element.scrollWidth > element.clientWidth,
        overflow: getComputedStyle(element).textOverflow,
      })),
    ).toEqual({ cut: true, overflow: "ellipsis" });
    await expect(row).toHaveAccessibleName("Narrator: Auto · aula-voice");
    await oneLine(page, menu);
  });
  // A kept voice: its name.
  await page.evaluate(() => localStorage.setItem("aula.narrator", '{"_tag":"picked","narrator":"phonon/elodie-rose"}'));
  await page.reload();
  await ready(page);
  await eachWidth(page, "Elodie-Rose");
});
