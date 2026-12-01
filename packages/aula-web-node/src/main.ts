// The entry file of the build that `aula web` serves: the app with the workspace's files and
// change events from the server's routes, and the server's own narration API as the narrator.

import { startApp } from "aula-app";

import { httpFiles } from "./files.ts";

startApp(
  window,
  "server",
  httpFiles(
    (url) => fetch(url),
    (url, message) => {
      new EventSource(url).addEventListener("message", (event) => {
        message(String(event.data));
      });
    },
  ),
);
