// The error screen of the aula-cloud web app (#2266): the screen of aula-ui, the same as the
// player's, with the bug report of the web app. An error in a page component (with its place and
// stack), and an error with a cause and two later errors in its report (the block is open). Look
// at each at 1280 px and at 375 px.
import type { Meta, StoryObj } from "@storybook/react-vite";

import { AppCrashScreen } from "aula-cloud-client/app-crash-screen";

const facts = {
  version: "0.43.2",
  url: "http://localhost:8787/acme/projects/finance/drafts/maria/two-columns",
  browser: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
  language: "en",
  reload: () => undefined,
  copy: async () => undefined,
};

const meta = {
  title: "Cloud/ErrorScreen",
  component: AppCrashScreen,
  parameters: { layout: "fullscreen" },
  args: {
    facts,
    crash: {
      message: "TypeError: Cannot read properties of undefined (reading 'map')",
      place: "http://localhost:8787/app/assets/pages-Dk3a9Q1x.js:1:48213",
      stack: [
        "at Branch (http://localhost:8787/app/assets/pages-Dk3a9Q1x.js:1:48213)",
        "at renderWithHooks (http://localhost:8787/app/app-72YY-BIC.js:1:30211)",
        "at updateFunctionComponent (http://localhost:8787/app/app-72YY-BIC.js:1:33870)",
      ],
    },
    later: [],
  },
} satisfies Meta<typeof AppCrashScreen>;

export default meta;

type Story = StoryObj<typeof meta>;

export const PageComponent: Story = {};

export const CauseAndLaterErrors: Story = {
  args: {
    crash: {
      message: "the visit of /acme/projects/finance failed\ncaused by: TypeError: Failed to fetch",
      place: null,
      stack: ["at visit (http://localhost:8787/app/app-72YY-BIC.js:1:91022)"],
    },
    later: [
      { message: "NotAllowedError: Write permission denied.", place: null, stack: [] },
      { message: "Script error.", place: "https://cdn.test/x.js:3:9", stack: ["at https://cdn.test/x.js:3:9"] },
    ],
  },
  play: async ({ canvasElement }) => {
    canvasElement.querySelector("details.report")?.setAttribute("open", "");
  },
};
