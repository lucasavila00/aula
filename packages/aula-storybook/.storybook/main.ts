// The Storybook of the web app (`pnpm storybook`, `pnpm build-storybook`): React stories on Vite.
// Its Vite configuration is vite.config.ts of this package.
import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  stories: ["../src/**/*.stories.tsx"],
  framework: { name: "@storybook/react-vite", options: {} },
  core: { disableTelemetry: true },
};

export default config;
