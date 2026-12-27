import { expect, test } from "vitest";

import { webAppOf } from "../src/frame-host.ts";
import { viewer } from "../src/settings.ts";
import { shownVoice, reduce } from "../src/ui/state.ts";
import { started, voices } from "./fixtures/catalog.ts";

const APP = "https://app.test";

test("the first mode of the frame is the one before the player draws, with no message of the web app", () => {
  const root = document.documentElement;
  root.setAttribute("data-mode", "dark");
  const page = document.defaultView;
  if (page == null) throw new Error("the document has no window");
  const app = webAppOf(page, APP);
  root.setAttribute("data-mode", "light");
  const shown: string[] = [];
  app.mode.watch((mode) => shown.push(mode));
  expect(shown).toEqual(["dark"]);
  root.removeAttribute("data-mode");
});

test("only a message of the origin of the web app counts, from the start of the page", () => {
  const page = document.defaultView;
  if (page == null) throw new Error("the document has no window");
  const from = (origin: string, message: object): void => {
    page.dispatchEvent(new page.MessageEvent("message", { source: page.parent, origin, data: message }));
  };
  const at = { chapterNumber: 1, number: 2 };
  const [dark, go] = [
    { type: "aula-mode", mode: "dark" },
    { type: "aula-go", at },
  ];
  const app = webAppOf(page, APP);
  from("https://app.test", dark);
  from("https://other.test", { ...dark, mode: "light" });
  const heard: unknown[] = [];
  app.mode.watch((mode) => heard.push(mode));
  app.onGo((paragraph) => heard.push(paragraph));
  from("https://other.test", go);
  from("https://app.test", go);
  from("https://app.test", { ...dark, mode: "light" });
  expect(heard).toEqual(["dark", at, "light"]);
  // Only the message of the web app gives the comment button.
  from("https://other.test", { type: "aula-takes-comment" });
  app.onTakesComment(() => heard.push("comment"));
  expect(heard).toHaveLength(3);
  from("https://app.test", { type: "aula-takes-comment" });
  expect(heard.at(-1)).toBe("comment");
});

test("the player has a voice for the page when the video is known: the kept voice, or the initial one", () => {
  const { state } = reduce(started("en"), {
    type: "offer narrators",
    offered: { voices: voices(["aula/george", "phonon/zoey"]), initial: "aula/george" },
    narrator: { _tag: "video" },
  });
  const having = (settings: Partial<typeof state.settings>) => ({
    ...state,
    settings: { ...state.settings, ...settings },
  });
  expect(shownVoice(state)).toBe("aula/george");
  expect(shownVoice(having({ narrator: viewer("phonon/zoey") }))).toBe("phonon/zoey");
});
