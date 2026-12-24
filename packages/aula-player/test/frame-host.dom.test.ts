import { CONTRACT } from "aula-engine/contract";
import { expect, test } from "vitest";

import { webAppOf } from "../src/frame-host.ts";
import { viewer } from "../src/settings.ts";
import { preparedVoice, reduce } from "../src/ui/state.ts";
import { started } from "./fixtures/catalog.ts";

test("the first mode of the frame is the one before the player draws, with no message of the web app", () => {
  const root = document.documentElement;
  root.setAttribute("data-mode", "dark");
  const page = document.defaultView;
  if (page == null) throw new Error("the document has no window");
  const webAppAt = webAppOf(page);
  root.setAttribute("data-mode", "light");
  const shown: string[] = [];
  webAppAt("https://app.test").mode.watch((mode) => shown.push(mode));
  expect(shown).toEqual(["dark"]);
  root.removeAttribute("data-mode");
});

test("the messages before the origin is known count, and a message of another origin does nothing", () => {
  const page = document.defaultView;
  if (page == null) throw new Error("the document has no window");
  const from = (origin: string, message: object): void => {
    page.dispatchEvent(new page.MessageEvent("message", { source: page.parent, origin, data: message }));
  };
  const at = { chapterNumber: 1, number: 2 };
  const [dark, go] = [
    { contract: CONTRACT, type: "aula-mode", mode: "dark" },
    { contract: CONTRACT, type: "aula-go", at },
  ];
  const webAppAt = webAppOf(page);
  from("https://app.test", dark);
  from("https://app.test", go);
  from("https://other.test", { ...dark, mode: "light" });
  const app = webAppAt("https://app.test");
  const heard: unknown[] = [];
  app.mode.watch((mode) => heard.push(mode));
  app.onGo((sentence) => heard.push(sentence));
  from("https://other.test", go);
  from("https://app.test", go);
  from("https://app.test", { ...dark, mode: "light" });
  expect(heard).toEqual(["dark", at, "light"]);
});

test("the player has a voice for the page only when the host prepared it, with the pauses of the video", () => {
  const { state } = reduce(started("en"), {
    type: "offer narrators",
    voices: ["aula/george", "phonon/zoey", "phonon/maeve"],
    prepared: ["aula/george", "phonon/zoey"],
    initial: "aula/george",
    narrator: { _tag: "video" },
  });
  const having = (settings: Partial<typeof state.settings>) => ({
    ...state,
    settings: { ...state.settings, ...settings },
  });
  expect(preparedVoice(state)).toBe("aula/george");
  expect(preparedVoice(having({ narrator: viewer("phonon/zoey") }))).toBe("phonon/zoey");
  expect(preparedVoice(having({ narrator: viewer("phonon/maeve") }))).toBe(null);
  expect(preparedVoice(having({ pauses: viewer({ paragraphPauseSeconds: 3, sentencePauseSeconds: 1 }) }))).toBe(null);
});
