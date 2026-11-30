import { defineChapter } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  body: (c) => {
    kit.paragraph(c, {
      sources: [README],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "deposits", "equity"],
    });
    c.say("A bank owns loans. On the other side,");
    c.todo("the loans block rises on the left, matched by gold equity on the right");
    c.say("it owes deposits.");
    c.todo("a deposits block slides under the equity, which shrinks to the gap above it");

    kit.paragraph(c, {
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: ["loans", "deposits", "equity"],
    });
    c.say("So");
    c.say("equity is the gap between them.");
    c.todo("the gold equity block pulses");
  },
});
