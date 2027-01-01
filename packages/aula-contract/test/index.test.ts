// The contract: the start of a player, refused in one line, and the messages.

import { expect, test } from "vitest";

import { readPageMessage, readPlayerMessage, readStart } from "../src/index.ts";

const start = {
  app: "https://videos.example",
  files: "https://videos.example/s/abcd/first-week/",
  language: "pt-BR",
  player: {
    localId: "first-week",
    title: "The first week",
    language: "en",
    narrator: "aula/george",
    voices: [{ id: "aula/george", name: "George", locale: "en-GB", gender: "male", description: "", version: "1" }],
    thumbnail: { scene: { name: "a0", bytes: 1 }, pictures: [] },
    times: { "aula/george": "a1" },
  },
};

test("the start of a player parses, and also what only the lite player reads", () => {
  expect(readStart(JSON.stringify(start))).toEqual({ value: start });
  const lite = { ...start, takes: "issue", fills: true };
  expect(readStart(JSON.stringify(lite))).toEqual({ value: lite });
});

test("a field and a message that this version does not know do nothing", () => {
  expect(readStart(JSON.stringify({ ...start, other: 1 }))).toEqual({ value: start });
  expect(readPageMessage({ type: "aula-mode", mode: "dark", other: 1 })).toEqual({ type: "aula-mode", mode: "dark" });
  expect(readPageMessage({ type: "aula-other" })).toBeNull();
  expect(readPlayerMessage({ type: "aula-other" })).toBeNull();
});

test("a start that is not of its type is refused in one line, with the first error", () => {
  for (const text of ["not json", JSON.stringify({ ...start, player: "x" })])
    expect(readStart(text)).toEqual({
      refused: expect.stringMatching(/^the start of the player \(aula-start\) is not of the contract: \S[^\n]*$/),
    });
});
