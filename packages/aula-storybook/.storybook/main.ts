// The Storybook of the web app (`pnpm storybook`, `pnpm build-storybook`): React stories on Vite.
// Its Vite configuration is vite.config.ts of this package.
import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  stories: ["../src/**/*.stories.tsx"],
  // The two happy paths are first in the sidebar.
  storySorts: [{ order: ["aula-cloud happy path", "Player happy path"] }],
  framework: { name: "@storybook/react-vite", options: {} },
  // The pages of the lists are of a site whose browser speaks (build-player-site.ts): they need a page that is
  // cross-origin isolated, also in a frame. The dev server sends the two headers.
  core: { disableTelemetry: true, crossOriginIsolated: true },
  // The real player and the videos of the happy path stories (build-player-site.ts).
  staticDirs: [{ from: "../player-site", to: "/player-site" }],
};

export default config;
