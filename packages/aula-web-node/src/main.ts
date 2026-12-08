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
  // A worker of the pool: the entry chunk `assets/<id>/pool-worker.js`, beside this file's chunk.
  new URL(/* @vite-ignore */ "./pool-worker.js", import.meta.url),
);
