import { expect, test } from "@playwright/test";

import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// A kit ships its files (#922): examples/kit-logo/talk uses the kit logo-kit, whose card draws the
// kit's logo on the title card. The page reads the file of the kit at its path in the bundle,
// `node_modules/logo-kit/brand/logo.svg`: from `aula web examples` (`/files/…`) and from the site of
// the examples (`media/…`). The narrator is a fake, so CI downloads no model.

const LOGO = "node_modules/logo-kit/brand/logo.svg";

test("the title card of a video draws the logo file of its kit", async ({ page }) => {
  await fakeNarrator(page, clickBrowser);
  const read: { path: string; status: number }[] = [];
  page.on("response", (response) => {
    read.push({ path: new URL(response.url()).pathname, status: response.status() });
  });
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
  const section = page.getByRole("list", { name: "Kit logo" });
  await section.getByRole("button", { name: /A Kit Logo/ }).click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect
    .poll(() => read.filter((r) => r.path.endsWith(`/${LOGO}`)).map((r) => r.status), { timeout: 60_000 })
    .toContain(200);
  await expect(page.getByRole("alert")).toBeHidden();
});
