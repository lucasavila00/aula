// The entry file of the build that `lonim web` serves: the app with the workspace's files and
// change events from the server's routes, and the server's own narration API as the default
// narrator.

import { startApp } from "lonim-app";

import { httpFiles } from "./files.ts";

startApp(
  window,
  { narrator: { kind: "server", url: location.origin } },
  httpFiles(
    (url) => fetch(url),
    (url, message) => {
      new EventSource(url).addEventListener("message", (event) => {
        message(String(event.data));
      });
    },
  ),
);
