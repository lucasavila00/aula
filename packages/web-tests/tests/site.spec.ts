import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

import { idleNarrators } from "../idle-narrator.ts";
import { EXAMPLES_SITE, EXAMPLES_TITLE } from "../sites.ts";

// A site that `aula site` made of examples/ (see sites.ts), served as static files, with the real
// narrator: the weight file comes from the site, beside its page. The page opens the tree of
// files that the command wrote, lists the projects with the order and the sections of the layout
// (as `aula web examples` does: node.spec.ts), and plays one.

/** The name of a video's button: its number, then its title. */
const numbered = (name: string): RegExp => new RegExp(`^\\d+\\. ${name}$`);

test.describe.configure({ mode: "serial" });

test("the site has the title that the command was given, and a tree of files", async ({ page, request }) => {
  expect(readFileSync(join(EXAMPLES_SITE, "index.html"), "utf8")).toContain(`<title>${EXAMPLES_TITLE}</title>`);
  // This test asks for no speech, and a page that closes while it downloads the weight file must
  // not leave a half download for the next test.
  await page.addInitScript(idleNarrators);
  await page.goto("/");
  await expect(page).toHaveTitle(EXAMPLES_TITLE);
  const tree: { name: string; files: string[]; videos?: { name: string; title: string; section?: string }[] } = await (
    await request.get("/tree.json")
  ).json();
  expect(tree.name).toBe("examples");
  expect(tree.files).toContain("playlist/01-start-here/index.ts");
  expect(tree.files).toContain("node_modules/example-kit/package.json");
  expect(tree.videos).toContainEqual({ name: "start-here", title: "Start Here", section: "Playlist" });
  expect(tree.videos).toContainEqual({ name: "next-steps", title: "Next Steps", section: "Playlist" });
  expect((await request.get("/tree/playlist/01-start-here/index.ts")).status()).toBe(200);
});

test("the page lists the videos in the order and the sections of the layout, and plays one", async ({ page }) => {
  await page.goto("/");
  const section = page.getByRole("list", { name: "Playlist" });
  await expect(page.getByRole("heading", { name: "Playlist" })).toBeVisible();
  await expect(section.getByRole("button")).toHaveText([numbered("Start Here"), numbered("Next Steps")]);
  await expect(
    page.getByRole("list", { name: "Videos" }).getByRole("button", { name: numbered("Two Columns") }),
  ).toHaveCount(1);
  // The first video is chosen and paused; one click plays another to its end, and Next follows.
  await section.getByRole("button", { name: /Start Here/ }).click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  const next = page.getByRole("button", { name: /^Next: \d+\. Next Steps$/ });
  await expect(next).toBeVisible();
  await next.click();
  await expect(page.locator("nav ol button.on")).toHaveText(numbered("Next Steps"));
});
