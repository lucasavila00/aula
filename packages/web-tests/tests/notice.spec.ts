import type { Page } from "@playwright/test";

import { expect, test } from "@playwright/test";
import { catalogVoice } from "aula-engine";
import { expectPlayingVoice, press } from "../controls.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { CATALOG } from "../hosts.ts";
import { SPANISH_PORT } from "../sites.ts";

// The notice of a non-commercial voice in the player, on the site of the Spanish fixture:
// picking a Phonon 40M voice shows its notice on the picture (the reserved band at the bottom)
// and in the side column; picking the default aula voice removes both. The video has no notice of its own.
// A fake narrator answers each speech at once, so the model never runs. A pick still prepares
// the voice's files and rebuilds the video: the waits allow a minute.

const SITE = `http://127.0.0.1:${SPANISH_PORT}/`;
const VOICE = "phonon/noa";

/** Waits until the canvas has the backing size of the stage and no texture is being made. */
async function settled(page: Page): Promise<void> {
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>(".stage > canvas.frame");
        const stage = document.querySelector<HTMLElement>("main .stage");
        if (!canvas || !stage || canvas.getAttribute("data-textures-ready") !== "true") return false;
        const rect = stage.getBoundingClientRect();
        return (
          canvas.width === Math.round(rect.width * window.devicePixelRatio) &&
          canvas.height === Math.round(rect.height * window.devicePixelRatio)
        );
      }),
    )
    .toBe(true);
}

/** The distinct colours of the bottom 5 % of the canvas screenshot: one colour is the empty
 * notice band; more is the notice text drawn in it. The control bar, the center buttons and the
 * other overlays are siblings over the stage, and the player's rounded corners clip the stage:
 * hide the overlays and square the corners while the picture is read. */
async function bandColours(page: Page): Promise<number> {
  const selectors = ".player > :not(.stage), .stage > :not(canvas.frame)";
  const saved = await page.evaluate((selector) => {
    const overlays = [...document.querySelectorAll<HTMLElement>(selector)];
    const visibility = overlays.map((element) => element.style.visibility);
    for (const element of overlays) element.style.visibility = "hidden";
    const player = document.querySelector<HTMLElement>(".player");
    const radius = player == null ? null : player.style.borderRadius;
    if (player != null) player.style.borderRadius = "0px";
    return { visibility, radius };
  }, selectors);
  let shot: Buffer;
  try {
    shot = await page.locator(".stage > canvas.frame").screenshot();
  } finally {
    await page.evaluate(
      ({ selector, visibility, radius }) => {
        const overlays = [...document.querySelectorAll<HTMLElement>(selector)];
        for (const [index, element] of overlays.entries()) {
          element.style.visibility = visibility[index] ?? "";
        }
        const player = document.querySelector<HTMLElement>(".player");
        if (player != null && radius != null) player.style.borderRadius = radius;
      },
      { selector: selectors, ...saved },
    );
  }
  return page.evaluate(async (base64) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.addEventListener("load", () => resolve(true), { once: true });
      img.addEventListener("error", () => reject(new Error("the screenshot did not decode")), { once: true });
      img.src = `data:image/png;base64,${base64}`;
    });
    const copy = document.createElement("canvas");
    copy.width = img.naturalWidth;
    copy.height = img.naturalHeight;
    const context = copy.getContext("2d");
    if (!context) return -1;
    context.drawImage(img, 0, 0);
    const top = Math.floor(copy.height * 0.95);
    const data = context.getImageData(0, top, copy.width, copy.height - top).data;
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      seen.add(((data[i] ?? 0) << 16) | ((data[i + 1] ?? 0) << 8) | (data[i + 2] ?? 0));
    }
    return seen.size;
  }, shot.toString("base64"));
}

/** Opens the settings menu and picks the voice `id` in its Narrator dialog. */
async function pick(page: Page, id: string): Promise<void> {
  await press(page.locator("main .player .controls .settings-button"));
  await page.locator('#settings-menu [data-item="narrator"]').click();
  const dialog = page.getByRole("dialog", { name: "Narrador" });
  await expect(dialog).toBeVisible();
  await dialog.locator(`[data-voice="${id}"]`).click();
  await expect(dialog).toBeHidden();
}

test("the notice of a non-commercial voice shows in the picture and in the side column, and a pick of the default aula voice removes both", async ({
  page,
}) => {
  test.setTimeout(2 * 60_000);
  await fakeNarrator(page, fastNarrators, 0);
  await page.goto(SITE);
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await settled(page);
  const side = main.locator(".title-block .notice");
  await expect(side).toHaveCount(0);
  expect(await bandColours(page)).toBe(1);

  const notice = catalogVoice(CATALOG, VOICE).notice;
  if (notice == null) throw new Error(`${VOICE} has no notice`);
  await pick(page, VOICE);
  await expect(side).toHaveText(notice, { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await settled(page);
  await expect.poll(() => bandColours(page), { timeout: 60_000 }).toBeGreaterThan(1);

  await pick(page, "aula/dora-es");
  await expect(side).toHaveCount(0, { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await settled(page);
  await expect.poll(() => bandColours(page), { timeout: 60_000 }).toBe(1);
});

// The sites of the languages can have one origin, and then they share the kept settings (#2794).
test("a page in Spanish ignores a kept English voice: its own narrator speaks and shows, and the pick stays kept", async ({
  page,
}) => {
  const kept = '{"_tag":"picked","narrator":"phonon/maeve"}';
  await fakeNarrator(page, fastNarrators, 0);
  await page.addInitScript((value) => {
    localStorage.setItem("aula.narrator", value);
  }, kept);
  await page.goto(SITE);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  const { name } = catalogVoice(CATALOG, "aula/dora-es");
  await expectPlayingVoice(page, `voz ${name}`);
  await press(page.locator("main .settings-button"));
  await expect(page.locator('#settings-menu [data-item="narrator"]')).toContainText(name);
  expect(await page.evaluate(() => localStorage.getItem("aula.narrator"))).toBe(kept);
});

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
