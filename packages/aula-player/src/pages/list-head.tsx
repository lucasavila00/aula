// The head of a list of the side column: its name, and the place in it. On a narrow screen it is a button that opens the list,
// because the video or the text is more important there.

import { Button } from "@cloudflare/kumo";
import { CaretDownIcon } from "@phosphor-icons/react";

/** The head of the list in the element with the id `panel`. */
export function ListHead({
  name,
  place,
  panel,
  open,
  onOpen,
}: {
  name: string;
  /** The place in the list, such as "3 of 12". */
  place?: string | null | undefined;
  panel: string;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const text = (
    <>
      <span className="min-w-0 truncate font-semibold">{name}</span>
      {place == null ? null : <span className="place flex-none font-normal tabular-nums">{place}</span>}
    </>
  );
  return (
    <>
      <Button
        variant="ghost"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => {
          onOpen(!open);
        }}
        className="list-button h-11 w-full flex-none justify-between gap-3 rounded-none px-4 wide:hidden"
      >
        <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">{text}</span>
        <CaretDownIcon aria-hidden="true" className={`size-4 flex-none ${open ? "rotate-180" : ""}`} />
      </Button>
      <h2 className="m-0 flex h-[45px] flex-none items-center justify-between gap-3 border-b border-kumo-line px-4 text-[14px] leading-5 max-wide:hidden">
        {text}
      </h2>
    </>
  );
}
