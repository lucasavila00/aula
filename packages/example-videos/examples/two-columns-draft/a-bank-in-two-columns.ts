import { defineScene } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineScene(
  {
    heading: "A bank in two columns",
    metaphor: "the bank as a two-column balance sheet.",
  },
  (s) => {
    kit.paragraph(s, {
      sources: [README],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "deposits", "equity"],
    });
    s.say("A bank owns loans. On the other side,");
    s.todo("the loans block rises on the left, matched by gold equity on the right");
    s.say("it owes deposits.");
    s.todo("a deposits block slides under the equity, which shrinks to the gap above it");

    kit.paragraph(s, {
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: ["loans", "deposits", "equity"],
    });
    s.say("So");
    s.say("equity is the gap between them.");
    s.todo("the gold equity block pulses");
  },
);
