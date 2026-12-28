import { expect, test } from "@playwright/test";
import { uiStrings } from "../../aula-player/src/ui-catalog/index.ts";
import { SPANISH_PORT } from "../sites.ts";

// The loading screen of the page with no script. prebuilt.spec.ts checks its place and its spinner.

// A page has the text of the loading screen in each language, and its CSS shows the text of the page's `lang`
// (#1943): with no script at all, a page in Spanish is in Spanish.
test("a Spanish page with JavaScript off shows its loading screen in Spanish, and no English text", async ({
  browser,
}) => {
  await using context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${SPANISH_PORT}/language-es/`);
  const spanish = uiStrings("es").splash;
  const english = uiStrings("en").splash;
  const shown = await page.locator("#splash").innerText();
  expect(shown).toContain(spanish.needsJavaScript);
  for (const text of Object.values(english)) {
    if (typeof text === "string") expect(shown).not.toContain(text);
  }
});
