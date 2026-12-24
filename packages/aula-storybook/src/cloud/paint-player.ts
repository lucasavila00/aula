import { markup } from "../../../aula-player/src/markup.ts";
import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

/** Paints the player of the page in the frame, so the bar can be checked against it. */
export const paintPlayer = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const frame = canvasElement.querySelector("iframe");
  const doc = frame?.contentDocument;
  if (doc == null) return;
  const owner = canvasElement.ownerDocument;
  const styles = [...owner.querySelectorAll("link[rel=stylesheet], style")].map((node) => node.outerHTML).join("");
  doc.open();
  doc.write(
    `<!doctype html><html lang="en" data-mode="${owner.documentElement.dataset["mode"] ?? ""}"><head>${styles}<style>body{margin:0}</style></head><body class="min-h-dvh bg-page-canvas font-ui text-page-fg">${markup(uiStrings("en"))}</body></html>`,
  );
  doc.close();
  // The panel of the wide player: its right edge is 12 px from the edge of the page.
  const side = doc.createElement("div");
  side.className = "side wide:col-start-2 wide:row-start-1 wide:h-dvh wide:py-3 wide:pr-panel-right";
  side.innerHTML =
    '<div class="h-full bg-kumo-base p-4 wide:rounded-xl wide:border wide:border-page-fg-2/40">Chapters</div>';
  doc.querySelector("main")?.append(side);
};
