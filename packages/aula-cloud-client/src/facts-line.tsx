// The grey line of facts under a title and in a comment.
import { Fragment, type ReactNode } from "react";

/** A grey line: its facts, with a dot between two of them. */
export function FactsLine({ facts }: { readonly facts: readonly { readonly id: string; readonly fact: ReactNode }[] }) {
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-2 text-kumo-subtle">
      {facts.map(({ id, fact }, at) => (
        <Fragment key={id}>
          {at > 0 && <span aria-hidden="true">·</span>}
          <span className="min-w-0 wrap-anywhere">{fact}</span>
        </Fragment>
      ))}
    </p>
  );
}
