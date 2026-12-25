import { expect, test } from "@playwright/test";
import { fakeNarrator } from "../narrator-swap.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { SPANISH_PORT } from "../sites.ts";

// The page of a video in Spanish, on the site of the Spanish fixture. A fake narrator answers each speech at once,
// so the model never runs.

const SITE = `http://127.0.0.1:${SPANISH_PORT}/`;

// Spanish has the longest names of the views. The page uses the font of the system, and DejaVu Sans, a
// common one on Linux, is wider than most.
test("the views in Spanish fit on one line of the panel, with a wide font of the system too", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 0);
  await page.goto(SITE);
  const views = page.getByRole("tablist", { name: "Vistas" });
  await expect(views.getByRole("tab")).toHaveText(["Video", "Artículo", "Diapositivas", "Markdown"]);
  for (const font of [null, "DejaVu Sans"]) {
    if (font != null) await page.addStyleTag({ content: `.side * { font-family: "${font}" !important; }` });
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      const found = await views.evaluate((list) => {
        const bar = list.getBoundingClientRect();
        const panel = list.closest(".title-block")?.getBoundingClientRect();
        const names = [...list.querySelectorAll("[role=tab]")].map((tab) => ({
          top: tab.getBoundingClientRect().top,
          whole: tab.scrollWidth <= tab.clientWidth,
          inside: tab.getBoundingClientRect().right <= bar.right + 0.5,
        }));
        return {
          lines: new Set(names.map(({ top }) => top)).size,
          whole: names.every(({ whole, inside }) => whole && inside),
          fits: panel != null && bar.right <= panel.right - 15.5,
          scrolls: list.scrollWidth > list.clientWidth,
        };
      });
      expect(found, `${String(font)} at ${String(width)} px`).toEqual({
        lines: 1,
        whole: true,
        fits: true,
        scrolls: false,
      });
    }
  }
});
