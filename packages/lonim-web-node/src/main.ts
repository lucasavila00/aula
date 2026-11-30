// The entry file of the build that `lonim web` serves: the app with the workspace's files from
// the server's routes, and the server's own narration API as the default narrator.

import { startApp } from "lonim-app";

import { httpFiles } from "./files.ts";

startApp(
  window,
  { narrator: { kind: "server", url: location.origin } },
  httpFiles((url) => fetch(url)),
);
