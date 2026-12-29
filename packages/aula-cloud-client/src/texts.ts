// The text of a comment or an issue that a person did not send yet: the browser keeps it, so a page that loads again
// does not delete it (ADR 48). One key of the `localStorage` holds the text of one box of one person. An error of the
// storage goes up.

import { parseJson } from "aula-engine/errors";

import parse from "../generated/texts/parser.js";

/** What a text is about. */
export type TextBox =
  | { readonly kind: "issue"; readonly org: string; readonly address: string; readonly video: string }
  | { readonly kind: "closeIssue"; readonly org: string; readonly address: string; readonly issue: string }
  | {
      readonly kind: "comment";
      readonly org: string;
      readonly address: string;
      readonly branch: string;
      /** The video that the comment starts from. Absent: the comment is of the page of the draft. */
      readonly video?: string | null | undefined;
    }
  | {
      readonly kind: "answer" | "closeComment" | "openComment";
      readonly org: string;
      readonly address: string;
      readonly branch: string;
      readonly thread: string;
    };

/** The value of a key, as JSON. */
export interface KeptText {
  text: string;
  /** The time of the last change, in milliseconds since 1970. */
  changedAt: number;
}

const { KeptText: keptTextParser } = parse.buildParsers<{ KeptText: KeptText }>();

/** The texts that the browser keeps. `key` is a `keyOf`. */
export interface Texts {
  /** The text of the box. Empty: there is none. */
  readonly read: (key: string) => string;
  /** The text of the box after a change. An empty text removes the entry. */
  readonly write: (key: string, text: string) => void;
  /** The send of the text starts: the entry goes away, and the text stays in memory until the answer. */
  readonly send: (key: string, text: string) => void;
  /** The server took the text. */
  readonly taken: (key: string) => void;
  /** The server did not take the text: it is in the storage again. */
  readonly notTaken: (key: string) => void;
  /** The server did not take a text, and the page goes away: each text with no answer is in the storage again. */
  readonly keepSent: () => void;
  /** Removes the texts of a person. */
  readonly forget: (person: string) => void;
}

const KEYS = "aula-cloud.text/";
const MONTH_MS = 30 * 86_400_000;

const keysOf = (person: string): string => `${KEYS}${encodeURIComponent(person)}/`;

/** The fields of a box that are not in each kind. */
function placeIn(box: TextBox): readonly string[] {
  if (box.kind === "issue") return [box.video];
  if (box.kind === "closeIssue") return [box.issue];
  if (box.kind === "comment") return box.video == null ? [box.branch] : [box.branch, box.video];
  return [box.branch, box.thread];
}

/** The key of the box `box` of the person with the email `person`. */
export const keyOf = (person: string, box: TextBox): string =>
  keysOf(person) + [box.org, box.address, box.kind, ...placeIn(box)].map(encodeURIComponent).join("/");

/** The texts in `storage`. It first removes those that are old or not valid. `now` is in milliseconds since 1970. */
export function texts(storage: Storage, now: () => number): Texts {
  const sent = new Map<string, string>();
  const kept = (key: string): KeptText | null | undefined => {
    const json = parseJson(storage.getItem(key) ?? "null");
    if (json._tag === "Left") return null;
    const parsed = keptTextParser.safeParse(json.right);
    return parsed.success ? parsed.data : null;
  };
  const remove = (gone: (key: string) => boolean): void => {
    for (const key of Object.keys(storage)) if (key.startsWith(KEYS) && gone(key)) storage.removeItem(key);
  };
  const write = (key: string, text: string): void => {
    if (text === "") storage.removeItem(key);
    else storage.setItem(key, JSON.stringify({ text, changedAt: now() } satisfies KeptText));
  };
  const notTaken = (key: string): void => {
    const text = sent.get(key);
    if (text == null) return;
    sent.delete(key);
    write(key, text);
  };
  const oldest = now() - MONTH_MS;
  remove((key) => (kept(key)?.changedAt ?? 0) < oldest);
  return {
    read: (key) => kept(key)?.text ?? "",
    write,
    send: (key, text) => {
      sent.set(key, text);
      storage.removeItem(key);
    },
    taken: (key) => {
      sent.delete(key);
    },
    notTaken,
    keepSent: () => {
      for (const key of [...sent.keys()]) notTaken(key);
    },
    forget: (person) => remove((key) => key.startsWith(keysOf(person))),
  };
}
