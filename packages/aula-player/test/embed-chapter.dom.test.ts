import { expect, test } from "vitest";

import { chapterAtLoad, onChapter } from "../src/embed-chapter.ts";

const IDS = ["intro", "loans", "2", "a-run"];
const start = (chapterNumber: number) => ({ chapterNumber, number: 0 });
const at = (search: string) => chapterAtLoad(IDS, search);

test("the URL of an embed chooses a chapter by its id or its number", () => {
  expect(at("?chapter=a-run")).toEqual(start(3));
  expect(at("?chapterNumber=1")).toEqual(start(1));
  expect(at("?chapterNumber=0")).toEqual(start(0));
  expect(at("?chapter=intro")).toEqual(start(0));
  // An id can have only digits: it is not a number of a chapter.
  expect(at("?chapter=2")).toEqual(start(2));
  expect(at("?chapter=3")).toBeNull();
  // The id wins, also when the video does not have it.
  expect(at("?chapter=loans&chapterNumber=3")).toEqual(start(1));
  expect(at("?chapter=none&chapterNumber=3")).toBeNull();
  const none = [
    "",
    "?chapter=",
    "?chapterNumber=",
    "?chapterNumber=4",
    "?chapterNumber=-1",
    "?chapterNumber=03",
    "?chapterNumber=1.5",
    "?chapterNumber=a",
  ];
  expect(none.filter((search) => at(search) != null)).toEqual([]);
});

test("only a message of the page around an embed moves it, from any origin, and only to a chapter of the video", () => {
  const page = document.defaultView;
  if (page == null) throw new Error("the document has no window");
  const heard: unknown[] = [];
  onChapter(page, IDS, (place) => heard.push(place));
  const send = (message: MessageEventInit): void => {
    page.dispatchEvent(new page.MessageEvent("message", { origin: "https://help.test", ...message }));
  };
  send({ source: page.parent, data: { type: "aula-chapter", chapter: "a-run" } });
  send({ source: page.parent, data: { type: "aula-chapter", chapterNumber: 0 } });
  send({ source: page.parent, data: { type: "aula-chapter", chapter: "none" } });
  send({ source: page.parent, data: { type: "aula-chapter", chapterNumber: 4 } });
  send({ source: page.parent, data: { type: "aula-chapter", chapterNumber: "1" } });
  send({ source: page.parent, data: { type: "aula-chapter", chapterNumber: 1.5 } });
  send({ source: page.parent, data: { type: "aula-chapter" } });
  send({ source: page.parent, data: { type: "aula-go", at: { chapterNumber: 1, number: 1 } } });
  send({ data: { type: "aula-chapter", chapterNumber: 1 } });
  expect(heard).toEqual([start(3), start(0)]);
});
