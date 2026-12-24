// The contract: the host data and the lite start data, each read with its contract
// number first and refused in one line.

import { expect, test } from "vitest";

import { readHostData, readLiteStart } from "../src/contract.ts";

const host = {
  contract: 1,
  app: "https://videos.example",
  cdn: "/aula-cdn/",
  narration: {
    videos: {},
    speechFolder: "aula-speech/",
  },
};

test("the host data and the lite start data parse", () => {
  expect(readHostData(host)).toEqual({ value: host });
  const start = {
    contract: 1,
    site: "https://media.example/card/t/s/abcd/",
    video: "first-week",
    page: "first-week/",
    comment: true,
  };
  expect(readLiteStart(start)).toEqual({ value: start });
});

test("a host of another contract is refused in one line; a record not of its type names the first error", () => {
  const line = "aula-cloud follows contract 2: the player of this video follows contract 1: build the video again";
  expect(readHostData({ ...host, contract: 2 })).toEqual({ refused: line });
  expect(readLiteStart({ contract: 2 })).toEqual({ refused: line });
  expect(readHostData({ ...host, narration: { narrator: "x" } })).toEqual({
    refused: expect.stringMatching(/^the host data \(aula-host\.json\) is not of the contract: \S[^\n]*$/),
  });
  expect(readLiteStart({ contract: 1, site: "https://media.example/" })).toEqual({
    refused: expect.stringMatching(/^the lite start data \(aula-lite\) is not of the contract: \S[^\n]*$/),
  });
});
