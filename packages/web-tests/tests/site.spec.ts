import { expect, test } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// A site that `aula site` made of examples/ (see sites.ts), served as static files, with the real
// narrator: the weight file comes from its host. shared.spec.ts tests what the site shares with
// `aula web examples`.

/** The name of a video's button: its number, then its title. */
const numbered = (name: string): RegExp => new RegExp(`^\\d+\\. ${name}$`);

test.describe.configure({ mode: "serial" });

test("one click plays a video to its end with the real narrator, and Next chooses the next video", async ({ page }) => {
  await page.goto("/");
  const section = page.getByRole("list", { name: "Series" });
  // The first video is chosen and paused; one click plays another to its end, and Next follows.
  await section.getByRole("button", { name: /Start Here/ }).click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 3 * 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  const next = page.getByRole("button", { name: /^Next: \d+\. Next Steps$/ });
  await expect(next).toBeVisible();
  await next.click();
  await expect(page.locator("nav ol button[aria-current=true]")).toHaveAccessibleName(numbered("Next Steps"));
});

test("a video with m.MathTex loads MathJax and plays to its end", async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 20);
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(new URL(request.url()).pathname);
  });
  await page.goto("/equity-formula/");
  await expect(page.locator("nav ol button[aria-current=true]")).toHaveAccessibleName(numbered("Equity Formula"));
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 120_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".stage > canvas[data-index]")).toBeAttached();
  expect(requests.some((p) => /tex-mathjax/i.test(p))).toBe(true);
});
