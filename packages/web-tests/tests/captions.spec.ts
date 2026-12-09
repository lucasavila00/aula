import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// Captions under the picture while the narration plays (#738). The narrator is a fake so CI
// downloads no model. Captions are on by default; the captions button, or "Show" of the settings
// menu, hides them.

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
});

// One page and one video for both ways to turn the captions off (#1035): the button, then the
// keyboard in the settings menu.
test("captions show the spoken words while audio plays; the toggle hides them, and the keyboard alone turns them off in the settings menu", async ({
  page,
}) => {
  const video = page.getByRole("list", { name: "Series" }).getByRole("button", { name: /Start Here/ });
  await video.click();
  const caption = page.locator(".stage .caption");
  await test.step("captions show the spoken words while audio plays, and the toggle hides them", async () => {
    await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await expect(caption).toBeVisible({ timeout: 60_000 });
    await expect(caption).toContainText(/A dot appears|Start Here/i);
    await press(page.getByRole("button", { name: "Captions" }));
    await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "false");
    await expect(caption).toBeHidden();
    // The toggle shows them again.
    await press(page.getByRole("button", { name: "Captions" }));
    await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "true");
    await expect(caption).toBeVisible({ timeout: 60_000 });
  });
  await test.step("the keyboard alone opens the settings menu, turns the captions off there and closes it (#987)", async () => {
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
    await expect(caption).toBeHidden();
    // Escape closes the menu, and the focus is back on the settings button.
    await page.keyboard.press("Escape");
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeHidden();
    await expect(settings).toBeFocused();
    // The captions button and "Show" are one setting.
    await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "false");
  });
});
