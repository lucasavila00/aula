// The line above a list: the search, the choice of what the list shows, and an action of the list. Each list of aula-cloud
// has it at the same place, so a person who goes to another tab finds the search where it was. It only shows: its parent
// filters the list and has the text of the empty one (`EmptyList`).
import { Button, Empty, InputGroup, Select, Tabs, Text } from "@cloudflare/kumo";
import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

import type { ListSearch } from "./use-list-search.ts";
import { WordCount } from "./word-count.tsx";
import { fill } from "aula-ui/ui-catalog";
import type { CloudStrings } from "./ui-catalog/index.ts";

/** One thing that the list can show. */
interface ListOption<Id extends string> {
  readonly id: Id;
  readonly word: string;
  /** The number of its items. With a text in the search, of those that match. */
  readonly count?: number | null | undefined;
}

/** What the list shows: one of the options. */
export interface ListChoice<Id extends string> {
  /** "Which issues". */
  readonly name: string;
  readonly value: Id;
  readonly options: readonly ListOption<Id>[];
  /** The set has no fixed size, for example the people: a select in the place of the control with all the options. */
  readonly long?: boolean | null | undefined;
  readonly onChange: (id: Id) => void;
}

function SearchField({
  strings,
  search: { name, text, field, onChange, onClear },
}: {
  readonly strings: CloudStrings;
  readonly search: ListSearch;
}) {
  return (
    <InputGroup className="w-80 upto640:w-full">
      <InputGroup.Addon>
        <MagnifyingGlassIcon aria-hidden="true" />
      </InputGroup.Addon>
      <InputGroup.Input
        ref={field}
        type="search"
        aria-label={name}
        placeholder={name}
        autoComplete="off"
        spellCheck={false}
        className="[&::-webkit-search-cancel-button]:hidden"
        value={text}
        onChange={(event) => onChange(event.target.value)}
      />
      {text !== "" && (
        <InputGroup.Addon align="end">
          <InputGroup.Button
            variant="ghost"
            shape="square"
            icon={<XIcon aria-hidden="true" />}
            aria-label={strings.list.clear}
            onClick={onClear}
          />
        </InputGroup.Addon>
      )}
    </InputGroup>
  );
}

function Choice<Id extends string>({
  strings,
  choice: { name, value, options, long, onChange },
}: {
  readonly strings: CloudStrings;
  readonly choice: ListChoice<Id>;
}) {
  if (long === true)
    return (
      <Select
        aria-label={name}
        className="w-80 upto640:w-full"
        items={Object.fromEntries(options.map(({ id, word }) => [id, word]))}
        value={value}
        onValueChange={(id) => {
          const next = options.find((option) => option.id === id);
          if (next != null && next.id !== value) onChange(next.id);
        }}
      />
    );
  return (
    <Tabs
      variant="segmented"
      aria-label={name}
      value={value}
      onValueChange={(id) => {
        const next = options.find((option) => option.id === id);
        if (next != null) onChange(next.id);
      }}
      tabs={options.map(({ id, word, count }) => ({
        value: id,
        label: count == null ? word : <WordCount strings={strings} word={word} count={count} />,
      }))}
    />
  );
}

export function ListHead<Id extends string>({
  strings,
  heading,
  search,
  choice,
  children,
}: {
  readonly strings: CloudStrings;
  /** The heading of a list that is not alone on its page. */
  readonly heading?: string | null | undefined;
  /** Null: the list has no search, or its search is at another place. */
  readonly search?: ListSearch | null | undefined;
  readonly choice?: ListChoice<Id> | null | undefined;
  /** At the end of the line: a button of the list. */
  readonly children?: ReactNode | null | undefined;
}) {
  return (
    <div className="flex flex-col gap-3">
      {heading != null && (
        <Text variant="heading" as="h2">
          {heading}
        </Text>
      )}
      <div className="flex flex-wrap items-center gap-3 empty:hidden">
        {search != null && <SearchField strings={strings} search={search} />}
        {choice != null && <Choice strings={strings} choice={choice} />}
        {children != null && <div className="ml-auto flex items-center gap-3">{children}</div>}
      </div>
    </div>
  );
}

/** A list with no item to show. With a text in the search: that nothing matches it. */
export function EmptyList({
  strings,
  search,
  title,
  description,
}: {
  readonly strings: CloudStrings;
  readonly search: ListSearch;
  /** With no text in the search. */
  readonly title: string;
  readonly description?: string | null | undefined;
}) {
  return (
    <div role="status">
      {search.shown === "" ? (
        <Empty title={title} {...(description == null ? {} : { description })} />
      ) : (
        <Empty
          className="text-center"
          title={fill(strings.list.noMatch, { text: search.shown })}
          contents={
            <Button variant="secondary" onClick={search.onClear}>
              {strings.list.clear}
            </Button>
          }
        />
      )}
    </div>
  );
}
