import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";
import { uiStrings } from "../../aula-player/src/ui-catalog/index.ts";
import { playerPage } from "../host-page.ts";

// The loading screen of the page with no script. prebuilt.spec.ts checks its place and its spinner.

// The page that a host writes (`player-page`) has the text of the loading screen in each language, and its CSS
// shows the text of the page's `lang` (#1943): with no script at all, a pt-BR page is in
// Portuguese.
test("a pt-BR page with JavaScript off shows its loading screen in Portuguese, and no English text", async ({
  browser,
}) => {
  const html = await playerPage(fileURLToPath(new URL("../../aula-cli/web/site/", import.meta.url)), {
    title: "Finanças",
    video: null,
    head: "",
    data: {
      list: "site.json",
      language: "pt-BR",
      saved: JSON.stringify({ videos: {}, mixFolder: "aula-mix/" }),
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
