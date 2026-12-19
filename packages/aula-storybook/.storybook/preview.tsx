// What every story has: the page styles of the player (aula-player) and of aula-cloud, and the
// page tokens (`PAGE_STYLE`) and splash style inline, as the apps put them in the page's head.
// The toolbar's mode is the `data-mode` of the root, as the app's inline script and its settings
// set it (light or dark). The viewports are the widths that the apps are checked at: a phone of
// 360px and a desktop.
import type { Preview } from "@storybook/react-vite";

import { PAGE_STYLE } from "aula-engine";
import { SPLASH_STYLE } from "../../aula-player/src/splash/markup.ts";
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "../../aula-player/src/app.css";
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "../../aula-cloud-client/src/app.css";
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "../../aula-cloud-client/src/card.css";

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
        desktop: { name: "Desktop (1280px)", styles: { width: "1280px", height: "800px" }, type: "desktop" },
      },
    },
  },
  decorators: [
    (Story, context) => {
      document.documentElement.setAttribute("data-mode", context.globals["mode"] === "dark" ? "dark" : "light");
      return <Story />;
    },
  ],
};

export default preview;
