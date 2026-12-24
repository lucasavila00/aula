// What every story has: the one Tailwind build of the repository (preview-head.html), the page
// tokens (`PAGE_STYLE`) and splash style inline, as the apps put them in the page's head. The
// toolbar's mode is the `data-mode` of the root, as the app's inline script and its settings set
// the mode (light or dark). The viewports are the widths that the apps are checked at: a phone of
// 360px and a desktop.
import type { Preview } from "@storybook/react-vite";

import { PAGE_STYLE } from "aula-engine";
import { KUMO_BODY } from "aula-ui/kumo";
import { SPLASH_STYLE } from "../../aula-player/src/splash/markup.ts";

for (const [id, css] of [
  ["aula-page-style", PAGE_STYLE],
  ["aula-splash-style", SPLASH_STYLE],
] as const) {
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.prepend(style);
}
// `prepend` puts each one first: the page tokens must come before the splash's style.
const tokens = document.getElementById("aula-page-style");
if (tokens) document.head.prepend(tokens);
document.body.classList.add("bg-kumo-base", "text-page-fg", ...KUMO_BODY.split(" "));

const preview: Preview = {
  globalTypes: {
    mode: {
      description: "The mode of the page",
      toolbar: { title: "Mode", icon: "contrast", items: ["light", "dark"], dynamicTitle: true },
    },
  },
  initialGlobals: { mode: "light", viewport: { value: "phone", isRotated: false } },
  parameters: {
    layout: "fullscreen",
    viewport: {
      options: {
        phone: { name: "Phone (360px)", styles: { width: "360px", height: "740px" }, type: "mobile" },
        phone375: { name: "Phone (375px)", styles: { width: "375px", height: "812px" }, type: "mobile" },
        desktop: { name: "Desktop (1280px)", styles: { width: "1280px", height: "800px" }, type: "desktop" },
        // The card has 16 px of space at each side.
        card320: { name: "Card in a chat (320px)", styles: { width: "352px", height: "740px" }, type: "mobile" },
        card480: { name: "Card in a chat (480px)", styles: { width: "512px", height: "740px" }, type: "mobile" },
        card720: { name: "Card in a chat (720px)", styles: { width: "752px", height: "740px" }, type: "mobile" },
        desktop1920: { name: "Desktop (1920px)", styles: { width: "1920px", height: "1080px" }, type: "desktop" },
      },
    },
  },
  decorators: [
    (Story, context) => {
      document.documentElement.setAttribute("data-mode", context.globals["mode"] === "dark" ? "dark" : "light");
      // The font of the body of each app: the menus and dialogs of Kumo are children of the body.
      const cloud = context.title.startsWith("Cloud/") || context.title.startsWith("aula-cloud ");
      document.body.classList.toggle("font-app", cloud);
      document.body.classList.toggle("font-ui", !cloud);
      return <Story />;
    },
  ],
};

export default preview;
