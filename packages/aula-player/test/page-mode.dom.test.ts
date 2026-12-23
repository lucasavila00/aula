import { expect, test } from "vitest";

import { frameMode } from "../src/page-mode.ts";

test("the first mode of the frame is the one before the player draws, with no message of the web app", () => {
  const root = document.documentElement;
  root.setAttribute("data-mode", "dark");
  const page = document.defaultView;
  if (page == null) throw new Error("the document has no window");
  const modeOf = frameMode(page);
  root.setAttribute("data-mode", "light");
  const shown: string[] = [];
  modeOf("https://app.test").watch((mode) => shown.push(mode));
  expect(shown).toEqual(["dark"]);
  root.removeAttribute("data-mode");
});
