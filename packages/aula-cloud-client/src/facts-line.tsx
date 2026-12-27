// The grey line of facts under a title and of an issue or a comment.
import type { ReactNode } from "react";

/** A grey line: its facts, with a dot between two of them. A dot is before its fact. At the start of a line, it is out of
 * the box, so no line starts or ends with one. The box has 4 px at each side for the ring of the focus. */
export function FactsLine({ facts }: { readonly facts: readonly { readonly id: string; readonly fact: ReactNode }[] }) {
  return (
    <p className="-mx-1 my-0 max-w-[calc(100%+8px)] min-w-0 overflow-x-clip px-1 text-kumo-subtle">
      <span className="-ml-5 flex flex-wrap items-center gap-y-1">
        {facts.map(({ id, fact }, at) => (
          <span key={id} className="flex max-w-full min-w-0 items-center">
            <span aria-hidden="true" className="w-5 flex-none text-center">
              {at > 0 && "·"}
            </span>
            <span className="min-w-0 wrap-anywhere">{fact}</span>
          </span>
        ))}
      </span>
    </p>
  );
}
