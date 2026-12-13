import { AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "a-bank-in-two-columns",
  heading: say`A bank in two columns`,
  metaphor: "the bank as a two-column balance sheet.",
  camera: "drift",
  timeline: () => [
    paragraph({}, {}),
    say`A bank owns loans. On the other side,`,
    show`the loans block rises on the left, matched by gold equity on the right``25%`,
    say`it owes deposits.`,
    show`a deposits block slides under the equity, which shrinks to the gap above it``25%`,

    paragraph({}, {}),
    say`So`,
    say`the gap between them is equity.`,
    show`the gold equity block pulses``25%`,
  ],
});
