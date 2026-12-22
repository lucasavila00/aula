import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";
import { SPLASH_STYLE } from "../../aula-player/src/splash/markup.ts";
import { fill, uiStrings } from "../../aula-player/src/ui-catalog/index.ts";
import { megabytes } from "../../aula-player/src/splash/model.ts";
import { playerPage } from "../host-page.ts";
import { ENGLISH_WEIGHTS } from "../hosts.ts";

// The rows of the loading splash in each language (#1527): the label column is as wide as the
// longest label of the language, every detail starts at the same x, and no label or detail is cut,
// at a phone width and at a desktop width. The splash is the HTML and CSS of the build alone, so
// the page here is that markup and nothing else (no server, no script). The HTML comes from the
// built page: Node of this suite does not load the `.tsx` of `Icon` (#2285).

const LANGUAGES = ["en", "pt-BR", "es"];
const WIDTHS = [360, 1280];

/** The inside of `#splash` of the player build. */
function splashMarkup(): string {
  const page = readFileSync(fileURLToPath(new URL("../../aula-cli/web/site/index.html", import.meta.url)), "utf8");
  const open = '<div id="splash">';
  const start = page.indexOf(open);
  if (start < 0) throw new Error("the built page has no splash");
  let at = start + open.length;
  let depth = 1;
  while (at < page.length && depth > 0) {
    const nextOpen = page.indexOf("<div", at);
    const nextClose = page.indexOf("</div>", at);
    if (nextClose < 0) throw new Error("the splash of the built page does not close");
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth += 1;
      at = nextOpen + 4;
    } else {
      depth -= 1;
      if (depth === 0) return page.slice(start + open.length, nextClose);
      at = nextClose + 6;
    }
  }
  throw new Error("the splash of the built page does not close");
}

for (const language of LANGUAGES) {
  for (const width of WIDTHS) {
    test(`splash rows of ${language} at ${width}px: labels fit their column, details line up and are not cut`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.setContent(
        `<!doctype html><html lang="${language}"><head><style>body{margin:0}${SPLASH_STYLE}</style></head><body><div id="splash">${splashMarkup()}</div></body></html>`,
      );
      // The longest detail that the rows show, in every row: the download of the voice's real
      // weight file, with three digits of each number (as `src/splash/model.ts` writes it).
      const total = ENGLISH_WEIGHTS.bytes;
      const longest = fill(uiStrings(language).splash.downloadingOf, {
        received: megabytes(total - 0.1 * 1024 * 1024),
        total: megabytes(total),
      });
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

// A script of the page that did not load: the line says so in full, at a phone width, with the Reload
// button. The bar hides, and the row of the app says that it did not load.
for (const language of LANGUAGES) {
  test(`failed splash of ${language} at 360px: the whole line and Reload show, with no bar, and the row of the app says it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 700 });
    await page.setContent(
      `<!doctype html><html lang="${language}"><head><style>body{margin:0}${SPLASH_STYLE}</style></head><body><div id="splash" data-failed>${splashMarkup()}</div></body></html>`,
    );
    const { splash, crash } = uiStrings(language);
    const line = page.locator("#splash .splash-error");
    await expect(line).toHaveText(splash.appDidNotLoad, { useInnerText: true });
    const cut = await line.evaluate(
      (element) => element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight,
    );
    expect(cut, "the failed line is cut").toBe(false);
    await expect(page.locator("#splash .splash-bar")).toBeHidden();
    await expect(page.locator("#splash .splash-status")).toBeHidden();
    await expect(page.locator("#splash button")).toHaveText(crash.reload, { useInnerText: true });
    const failed = page.locator("#splash [data-stage=app] .splash-failed");
    await expect(failed).toHaveText(splash.didNotLoad, { useInnerText: true });
    expect(await failed.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

// The page that a host writes (`player-page`) has the splash text of each language, and its CSS
// shows the text of the page's `lang` (#1943): with no script at all, a pt-BR page is in
// Portuguese.
test("a pt-BR page with JavaScript off shows its splash in Portuguese, and no English text", async ({ browser }) => {
  const html = await playerPage(fileURLToPath(new URL("../../aula-cli/web/site/", import.meta.url)), {
    title: "Finanças",
    video: false,
    head: "",
    data: {
      list: "site.json",
      weightsUrl: ENGLISH_WEIGHTS.name,
      weights: {
        host: ENGLISH_WEIGHTS.host,
        name: ENGLISH_WEIGHTS.name,
        bytes: ENGLISH_WEIGHTS.bytes,
        sha256: ENGLISH_WEIGHTS.sha256,
      },
      language: "pt-br",
      host: { tag: "static-host" },
      voices: ["aula/george"],
    },
  });
  await using context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const url = "http://pt-br.test/";
  await page.route("**/*", (route) =>
    route.request().url() === url ? route.fulfill({ body: html, contentType: "text/html" }) : route.abort(),
  );
  await page.goto(url);
  const portuguese = uiStrings("pt-BR").splash;
  const english = uiStrings("en").splash;
  const shown = await page.locator("#splash").innerText();
  expect(shown).toContain(portuguese.needsJavaScript);
  for (const text of Object.values(english)) {
    if (typeof text === "string") expect(shown).not.toContain(text);
  }
});
