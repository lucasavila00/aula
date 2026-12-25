// The contract: the host data and the lite start data, each refused in one line, and the messages.

import { expect, test } from "vitest";

import { readHostData, readLiteStart, readPageMessage, readPlayerMessage } from "../src/contract.ts";

const host = {
  app: "https://videos.example",
  prebuilt: {
    videos: {},
    mixFolder: "aula-mix/",
  },
  comment: true,
};

test("the host data and the lite start data parse", () => {
  expect(readHostData(host)).toEqual({ value: host });
  const start = {
    site: "https://videos.example/card/t/s/abcd/",
    video: "first-week",
    page: "first-week/page-01234567.json",
    comment: true,
    fills: false,
  };
  expect(readLiteStart(start)).toEqual({ value: start });
});

test("a field and a message that this version does not know do nothing", () => {
  expect(readHostData({ ...host, other: 1 })).toEqual({ value: host });
  expect(readPageMessage({ type: "aula-mode", mode: "dark", other: 1 })).toEqual({ type: "aula-mode", mode: "dark" });
  expect(readPageMessage({ type: "aula-other" })).toBeNull();
  expect(readPlayerMessage({ type: "aula-other" })).toBeNull();
});

test("a record that is not of its type is refused in one line, with the first error", () => {
  expect(readHostData({ ...host, prebuilt: { videos: "x" } })).toEqual({
    refused: expect.stringMatching(/^the host data \(aula-host\.json\) is not of the contract: \S[^\n]*$/),
  });
  expect(readLiteStart({ site: "https://videos.example/" })).toEqual({
    refused: expect.stringMatching(/^the lite start data \(aula-lite\) is not of the contract: \S[^\n]*$/),
  });
});
