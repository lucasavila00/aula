// A text of a catalog that has an element in it, for example a name in bold.
import { Fragment, type ReactNode } from "react";

/** `text` with each `{part}` from `parts`, in the order of the text. A part that is not there is an error, as in `fill`. */
export function Filled({
  text,
  parts,
}: {
  readonly text: string;
  readonly parts: Readonly<Record<string, ReactNode>>;
}) {
  return text.split(/\{(\w+)\}/).map((part, at) => {
    if (at % 2 === 0) return <Fragment key={`${part}-${String(at)}`}>{part}</Fragment>;
    if (!Object.hasOwn(parts, part)) throw new Error(`missing {${part}} for "${text}"`);
    return <Fragment key={part}>{parts[part]}</Fragment>;
  });
}
