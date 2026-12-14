// What every story has: the page of the app. The head of the app's page has the page tokens
// (`PAGE_STYLE`) and the splash's style inline, then the app's stylesheet (aula-app/vite.ts); a
// story gets the same three, in the same order. The toolbar's mode is the `data-mode` of the
// root, as the app's inline script and its settings set it (light or dark). The viewports are the
// widths that the app is checked at: a phone of 360px and a desktop.
import type { Preview } from "@storybook/react-vite";

import { PAGE_STYLE } from "@beff/aula-core/page-tokens";
import { SPLASH_STYLE } from "../../aula-app/src/splash/markup.ts";
// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is imported for its effect
import "../../aula-app/src/app.css";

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
