// The entry file of the Node build, which `lonim web` serves: the app with the workspace's
// files from the server's routes, and the server's own narration API as the default narrator.

import { startApp } from "./browser.ts";
import { httpFiles } from "./files/http.ts";

startApp(
  { narrator: { kind: "server", url: location.origin } },
  httpFiles((url) => fetch(url)),
);
