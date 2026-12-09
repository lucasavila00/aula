import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The settings menu of the player keeps each row on one line (#1026), on the isolated page of
// `aula web examples`, which runs every voice. The narrator is a fake that answers at once, so CI
// downloads no model. The page opens on its first video, whose project recommends aula-voice.

/** The narrowest width of the page where the control bar of the player fits next to the list of
 * videos (its buttons need about 370 px, and the list is 21rem wide), and a desktop width. */
const WIDTHS = [
  { name: "the narrowest width", viewport: { width: 800, height: 600 } },
  { name: "a desktop width", viewport: { width: 1280, height: 800 } },
];

/** The Narrator row of the open settings menu `menu`. */
const narrator = (menu: Locator): Locator => menu.getByRole("menuitem", { name: /^Narrator/ });

/** Opens the page, and waits for the splash to go: the player is ready. */
const open = async (page: Page): Promise<void> => {
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
};

/** Opens the settings menu with a click. */
const openMenu = async (page: Page): Promise<Locator> => {
  await page.getByRole("button", { name: "Settings" }).click();
  const menu = page.getByRole("menu", { name: "Settings" });
  await expect(menu).toBeVisible();
  return menu;
};

/** Picks the voice `name` (its row in the dialog of the voices), from the Narrator row. */
const pick = async (page: Page, name: string): Promise<void> => {
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: /^Narrator/ }).click();
  await page.getByRole("dialog", { name: "Narrator" }).getByRole("button", { name, exact: true }).click();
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

/** Puts the voice setting back to "Use recommended", from the Narrator row. */
const recommended = async (page: Page): Promise<void> => {
  await pick(page, "Use recommended (aula-voice)");
  const menu = await openMenu(page);
  await expect(narrator(menu)).toHaveAccessibleName("Narrator: Auto · aula-voice", { timeout: 60_000 });
  await page.keyboard.press("Escape");
};

// One page for each width and for the ellipsis (#1035): `setViewportSize` between the widths, and
// the style of a narrow menu last, as it stays on the page.
test("each row of the settings menu is one line at each width, and a value too long for its row ends with an ellipsis", async ({
  warmPage: page,
}) => {
  const [narrowest] = WIDTHS;
  if (!narrowest) throw new Error("no width");
  await page.setViewportSize(narrowest.viewport);
  await open(page);
  for (const [index, { name, viewport }] of WIDTHS.entries()) {
    await test.step(`at ${name}, each row of the settings menu is one line, with each value of the Narrator row`, async () => {
      await page.setViewportSize(viewport);
      // The step before forced a voice: back to "Use recommended".
      if (index > 0) await recommended(page);
      // "Use recommended": "Auto · <name>".
      let menu = await openMenu(page);
      await expect(narrator(menu)).toHaveAccessibleName("Narrator: Auto · aula-voice");
      await expect(narrator(menu).locator(".value")).toHaveText("Auto · aula-voice");
      await oneLine(page, menu);
      await page.keyboard.press("Escape");
      // A picked voice: its name. Then the voice with the longest name.
      for (const [row, value] of [
        ["Hugh (male)", "Hugh"],
        ["Elodie-Rose (female)", "Elodie-Rose"],
      ] as const) {
        await pick(page, row);
        menu = await openMenu(page);
        await expect(narrator(menu)).toHaveAccessibleName(`Narrator: ${value}`, { timeout: 60_000 });
        await expect(narrator(menu).locator(".value")).toHaveText(value);
        await oneLine(page, menu);
        await page.keyboard.press("Escape");
      }
      // The dialog of the voices: the name of each voice is one line; its description can wrap.
      menu = await openMenu(page);
      await narrator(menu).click();
      await expect(page.getByRole("dialog", { name: "Narrator" })).toBeVisible();
      for (const [text, single] of await lines(page, ".voices .voice-name"))
        expect(single, `"${text}" is one line`).toBe(true);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Narrator" })).toBeHidden();
    });
  }
  await test.step("a value too long for its row ends with an ellipsis, and the name of the row has its full text", async () => {
    await recommended(page);
    // A menu narrower than its rows: the value of the Narrator row does not fit.
    await page.addStyleTag({ content: ".settings-menu { max-width: 150px !important; min-width: 0 !important; }" });
    const menu = await openMenu(page);
    const row = menu.getByRole("menuitem", { name: /^Narrator/ });
    const value = row.locator(".value");
    await expect(value).toHaveText("Auto · aula-voice");
    expect(
      await value.evaluate((element) => ({
        cut: element.scrollWidth > element.clientWidth,
        overflow: getComputedStyle(element).textOverflow,
      })),
    ).toEqual({ cut: true, overflow: "ellipsis" });
    await expect(row).toHaveAccessibleName("Narrator: Auto · aula-voice");
    await expect(row).toHaveAttribute("title", "Narrator: Auto · aula-voice");
    await oneLine(page, menu);
  });
});
