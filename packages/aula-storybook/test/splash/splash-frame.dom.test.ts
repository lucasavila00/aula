// The frozen splash of the Storybook (src/splash/splash-frame.tsx): its plain ref callback paints the
// state when it mounts, and again when the state or the language changes (#1554).
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { uiStrings } from "../../../aula-player/src/ui-catalog/index.ts";

import { SplashFrame } from "../../src/splash/splash-frame.tsx";

test("the frame paints its state when it mounts, and paints it again on a new state or language", () => {
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  const show = (language: string, state: "start" | "failed" | "done"): HTMLElement => {
    flushSync(() => {
      root.render(createElement(SplashFrame, { language, state }));
    });
    const splash = box.querySelector<HTMLElement>("#splash");
    if (!splash) throw new Error("the frame has no #splash");
    return splash;
  };
  const failed = show("en", "failed");
  expect(failed.hasAttribute("data-failed")).toBe(true);
  expect(failed.querySelector(".splash-error [lang='en']")?.textContent).toBe(uiStrings("en").splash.appDidNotLoad);
  const started = show("en", "start");
  expect(started.hasAttribute("data-failed")).toBe(false);
  expect(started.hasAttribute("data-live")).toBe(false);
  const done = show("en", "done");
  expect(done.hasAttribute("data-live")).toBe(true);
  const portuguese = show("pt-BR", "failed");
  expect(portuguese.querySelector(".splash-error [lang='pt-BR']")?.textContent).toBe(
    uiStrings("pt-BR").splash.appDidNotLoad,
  );
  root.unmount();
});
