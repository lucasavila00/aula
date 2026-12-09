import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The keyboard alone turns the captions off in the settings menu (#987). The narrator is a fake so
// CI downloads no model. The captions of a frame, the captions button, and the caption line that
// they hide are tested with no browser: src/ui/ and player.test.ts of aula-app (#1049).

test.beforeEach(async ({ warmPage: page }) => {
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
});

test("the keyboard alone opens the settings menu, turns the captions off there and closes it", async ({
  warmPage: page,
}) => {
  const settings = page.getByRole("button", { name: "Settings" });
  const menu = page.locator("#settings-menu");
  await settings.focus();
  // Enter opens the menu, with the focus on its first row.
  await page.keyboard.press("Enter");
  await expect(settings).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("menu", { name: "Settings" })).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  // End moves to the last row, Captions; Enter opens its submenu on the checked item.
  const row = page.getByRole("menuitem", { name: /^Captions/ });
  await page.keyboard.press("End");
  await expect(row).toBeFocused();
  await expect(row).toHaveAttribute("aria-haspopup", "menu");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Captions" })).toBeVisible();
  const show = page.getByRole("group", { name: "Show" });
  const on = show.getByRole("menuitemradio", { name: "On", exact: true });
  const off = show.getByRole("menuitemradio", { name: "Off", exact: true });
  await expect(on).toBeFocused();
  await expect(on).toHaveAttribute("aria-checked", "true");
  // Up moves to "Off"; Enter picks it.
  await page.keyboard.press("ArrowUp");
  await expect(off).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(off).toHaveAttribute("aria-checked", "true");
  await expect(on).toHaveAttribute("aria-checked", "false");
  // Escape closes the menu, and the focus is back on the settings button.
  await page.keyboard.press("Escape");
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();
  await expect(settings).toBeFocused();
  // The captions button and "Show" are one setting.
  await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "false");
});
