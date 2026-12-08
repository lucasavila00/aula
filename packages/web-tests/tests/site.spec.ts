import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { idleNarrators } from "../idle-narrator.ts";
import { EXAMPLES_SITE, EXAMPLES_TITLE } from "../sites.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// A site that `aula site` made of examples/ (see sites.ts), served as static files, with the real
// narrator: the weight file comes from the site, beside its page. The page opens the prebuilt
// `bundle.json` that the command wrote (without loading `esbuild-wasm`), lists the projects with
// the order and the sections of the layout (as `aula web examples` does: node.spec.ts), and plays one.

/** The name of a video's button: its number, then its title. */
const numbered = (name: string): RegExp => new RegExp(`^\\d+\\. ${name}$`);

test.describe.configure({ mode: "serial" });

test("the site has the title that the command was given, and a prebuilt bundle.json without tree/", async ({
  page,
  request,
}) => {
  expect(readFileSync(join(EXAMPLES_SITE, "index.html"), "utf8")).toContain(`<title>${EXAMPLES_TITLE}</title>`);
  // This test asks for no speech, and a page that closes while it downloads the weight file must
  // not leave a half download for the next test.
  await fakeNarrator(page, idleNarrators);
  await page.goto("/");
  await expect(page).toHaveTitle(EXAMPLES_TITLE);
  const bundle: {
    name: string;
    projects: { name: string; module: string; section?: string }[];
    code: string;
    map: string;
    videos?: { name: string; title: string; section?: string }[];
    media?: string[];
  } = await (await request.get("/bundle.json")).json();
  expect(bundle.name).toBe("examples");
  expect(bundle.projects).toContainEqual({
    name: "start-here",
    module: "playlist/01-start-here/index.ts",
    section: "Playlist",
  });
  expect(bundle.code.length).toBeGreaterThan(0);
  expect(bundle.map.length).toBeGreaterThan(0);
  expect(bundle.videos).toContainEqual({ name: "start-here", title: "Start Here", section: "Playlist" });
  expect(bundle.videos).toContainEqual({ name: "next-steps", title: "Next Steps", section: "Playlist" });
  expect(bundle.videos?.some((video) => video.name === "wip")).toBe(false);
  expect(bundle.projects.some((project) => project.name === "wip")).toBe(false);
  expect(bundle.media).toContain("embed-clip/clips/demo.mp4");
  expect((await request.get("/media/embed-clip/clips/demo.mp4")).status()).toBe(200);
  expect(existsSync(join(EXAMPLES_SITE, "tree.json"))).toBe(false);
  expect(existsSync(join(EXAMPLES_SITE, "tree"))).toBe(false);
});

test("the page lists the videos in the order and the sections of the layout, plays one, and never loads esbuild", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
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
  expect(requests.filter((p) => /esbuild/i.test(p))).toEqual([]);
  expect(requests.filter((p) => p.endsWith(".ts"))).toEqual([]);
});

test("the page of a video opens that video: with no base path, its files come from the site root", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 50);
  await page.goto("/next-steps/");
  await expect(page).toHaveTitle("Next Steps");
  await expect(page.locator("nav ol button.on")).toHaveText(numbered("Next Steps"));
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 120_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a video with m.MathTex loads MathJax and plays to its end", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 20);
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  await page.goto("/equity-formula/");
  await expect(page.locator("nav ol button.on")).toHaveText(numbered("Equity Formula"));
  await page.locator("main button.play").click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".stage > canvas[data-index]")).toBeAttached();
  expect(requests.some((p) => /tex-mathjax/i.test(p))).toBe(true);
});
