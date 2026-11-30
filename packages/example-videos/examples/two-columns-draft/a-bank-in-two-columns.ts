import { defineChapter, say, show } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  rows: () => [
    kit.paragraph({
      sources: [README],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "deposits", "equity"],
    }),
    say("A bank owns loans. On the other side,"),
    show("the loans block rises on the left, matched by gold equity on the right"),
    say("it owes deposits."),
    show("a deposits block slides under the equity, which shrinks to the gap above it"),

    kit.paragraph({
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: ["loans", "deposits", "equity"],
    }),
    say("So"),
    say("equity is the gap between them."),
    show("the gold equity block pulses"),
  ],
});
