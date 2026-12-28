// The paragraphs of the changes of a chapter, as the server gives them.
import type { ParagraphChange, ParagraphText } from "../../../aula-cloud-client/src/generated/contract.ts";

/** A text whose changed words are in brackets: `spans("It is [new].")`. */
const spans = (text: string): ParagraphText["text"] =>
  text
    .split(/[[\]]/)
    .map((words, at) => ({ text: words, changed: at % 2 === 1 }))
    .filter((span) => span.text !== "");

type Texts = readonly [seconds: number, text: string];

const said = ([seconds, text]: Texts): ParagraphText => ({ seconds, text: spans(text) });

/** A paragraph that did not change. */
export const same = (link: string, now: Texts): ParagraphChange => ({
  state: "same",
  before: said(now),
  after: said(now),
  link,
});

/** A paragraph with other words. The changed words of each text are in brackets. */
export const changed = (link: string, before: Texts, after: Texts): ParagraphChange => ({
  state: "changed",
  before: said(before),
  after: said(after),
  link,
});

export const added = (link: string, after: Texts): ParagraphChange => ({
  state: "new",
  before: null,
  after: said(after),
  link,
});

export const removed = (before: Texts): ParagraphChange => ({
  state: "removed",
  before: said(before),
  after: null,
  link: null,
});
