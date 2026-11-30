import { defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  rows: () => [
    paragraph(),
    say("A bank owns loans. On the other side,"),
    show("the loans block rises on the left, matched by gold equity on the right"),
    say("it owes deposits."),
    show("a deposits block slides under the equity, which shrinks to the gap above it"),

    paragraph(),
    say("So"),
    say("equity is the gap between them."),
    show("the gold equity block pulses"),
  ],
});
