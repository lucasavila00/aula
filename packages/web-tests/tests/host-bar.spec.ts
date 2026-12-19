import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ServerResponse } from "node:http";

import { expect, test } from "@playwright/test";

import { plays } from "../host-page.ts";
import { fileHeaders, siteServer } from "../site-server.ts";
import { FIXTURES_SITE } from "../sites.ts";

// The top bar of the player, alone: a host marks an HTML page with
// `<meta name="aula-host" content="/aula-host.json">` and serves the description there. The player
// downloads it once, draws the bar, and adds the title of the video as the last breadcrumb. A
// page with no meta element has no bar and makes no request for the description.

/** What the fixed host bar says. */
const HOST_BAR = {
  name: "aula-cloud",
  home: "https://app.example/",
  trail: [
    { label: "finance", href: "https://app.example/repositories/finance" },
    { label: "two-columns", href: "https://app.example/repositories/finance/branches/two-columns" },
  ],
  user: "alice@example.com",
  email: "alice@example.com",
  developerMode: false,
  signIn: null,
};

/** A server of the site of the fixtures: with `withMeta`, each HTML page has the meta element and
 * the server answers the description; `asked` gets each path that it answered. */
async function hostSite(withMeta: boolean) {
  const asked: string[] = [];
  const answer = (path: string, response: ServerResponse): boolean => {
    if (withMeta && path === "/aula-host.json") {
      asked.push(path);
      response.writeHead(200, { ...fileHeaders("aula-host.json"), "Cache-Control": "no-store" });
      response.end(JSON.stringify(HOST_BAR));
      return true;
    }
    if (!path.endsWith("/") && !path.endsWith(".html")) return false;
    asked.push(path);
    const file = join(FIXTURES_SITE, path.endsWith("/") ? `${path}index.html` : path);
    let html = readFileSync(file, "utf8");
    if (withMeta) {
      html = html.replace("<head>", '<head><meta name="aula-host" content="/aula-host.json">');
    }
    response.writeHead(200, fileHeaders("index.html"));
    response.end(html);
    return true;
  };
  const site = await siteServer(FIXTURES_SITE, answer);
  return Object.assign(site, { asked });
}

test("a site with the aula-host element shows the bar, with the video title as the current breadcrumb", async ({
  page,
}) => {
  await using site = await hostSite(true);
  await page.goto(`${site.url}two-columns/`);
  await plays(page);

  const bar = page.locator(".aula-top-bar");
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("link", { name: "aula-cloud" })).toHaveAttribute("href", HOST_BAR.home);
  for (const crumb of HOST_BAR.trail) {
    await expect(bar.getByRole("link", { name: crumb.label })).toHaveAttribute("href", crumb.href);
  }
  await expect(bar.getByText(HOST_BAR.user)).toBeVisible();
  await expect(bar.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(bar.locator('[aria-current="page"]')).toHaveText("Two Columns");
  expect(site.asked).toContain("/aula-host.json");
});

test("a site without the aula-host element shows no bar and requests no description", async ({ page }) => {
  await using site = await hostSite(false);
  await page.goto(`${site.url}two-columns/`);
  await plays(page);

  await expect(page.locator(".aula-top-bar")).toHaveCount(0);
  expect(site.asked).not.toContain("/aula-host.json");
});
