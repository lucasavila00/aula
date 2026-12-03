// The entry file of the build that `aula web` serves: the app with the workspace's files and
// change events from the server's routes. aula-voice narrates in the browser, as in the Pages
// build; the server serves its weight file.

import { startApp } from "aula-app";

import { httpFiles } from "./files.ts";

startApp(
  window,
  httpFiles(
    (url) => fetch(url),
    (url, message) => {
      new EventSource(url).addEventListener("message", () => message());
    },
  ),
  // The build worker: the entry chunk `assets/<id>/build-worker.js`, beside this file's chunk.
  new URL(/* @vite-ignore */ "./build-worker.js", import.meta.url),
);
