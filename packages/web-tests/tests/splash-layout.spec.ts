import { test } from "../test.ts";
import { expect } from "@playwright/test";
import { SPLASH_STYLE, splashMarkup } from "../../aula-app/src/splash/markup.ts";
import { uiStrings } from "../../aula-video/src/index.ts";

// The rows of the loading splash in each language (#1527): the label column is as wide as the
// longest label of the language, every detail starts at the same x, and no label or detail is cut,
// at a phone width and at a desktop width. The splash is the HTML and CSS of the build alone, so
// the page here is that markup and nothing else (no server, no script).

test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");

const LANGUAGES = ["en", "pt-BR", "es-419"];
const WIDTHS = [360, 1280];

for (const language of LANGUAGES) {
  for (const width of WIDTHS) {
    test(`splash rows of ${language} at ${width}px: labels fit their column, details line up and are not cut`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.setContent(
        `<!doctype html><html><head><style>body{margin:0}${SPLASH_STYLE}</style></head><body><div id="splash">${splashMarkup(language)}</div></body></html>`,
      );
      // The longest detail that the rows show: the download of the voice, in every row.
      const longest = uiStrings(language).splash.downloadingOf.replace("{received}", "120").replace("{total}", "310");
      await page.locator("#splash .splash-detail").evaluateAll((details, text) => {
        for (const detail of details) detail.textContent = text;
      }, longest);

      const rows = await page.locator("#splash li").evaluateAll((items) =>
        items.map((item) => {
          const label = item.querySelector(".splash-label")!;
          const detail = item.querySelector(".splash-detail")!;
          const l = label.getBoundingClientRect();
          const d = detail.getBoundingClientRect();
          return {
            label: label.textContent,
            labelCut: label.scrollWidth > label.clientWidth,
            detailCut: detail.scrollWidth > detail.clientWidth,
            labelRight: l.right,
            detailLeft: d.left,
          };
        }),
      );
      expect(rows).toHaveLength(4);
      for (const row of rows) {
        expect(row.labelCut, `label ${row.label} is cut`).toBe(false);
        expect(row.detailCut, `detail of ${row.label} is cut: "${longest}"`).toBe(false);
        expect(row.labelRight, `label ${row.label} runs into its detail`).toBeLessThanOrEqual(row.detailLeft);
      }
      expect(new Set(rows.map((row) => Math.round(row.detailLeft))).size, "details start at one x").toBe(1);
    });
  }
}
