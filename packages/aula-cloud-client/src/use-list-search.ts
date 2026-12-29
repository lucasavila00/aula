// The search of a list: its text and its field. list-head.tsx shows it, and the list reads its text.
import { useRef, useState } from "react";

/** The search with the name `name`, for example "Search drafts". It starts with the text `start`, and `onText` gets each
 * new text. */
export function useListSearch(
  name: string,
  start?: string | null | undefined,
  onText?: ((text: string) => void) | null | undefined,
) {
  const [text, setText] = useState(start ?? "");
  const field = useRef<HTMLInputElement>(null);
  const onChange = (next: string): void => {
    setText(next);
    onText?.(next);
  };
  return {
    name,
    text,
    field,
    onChange,
    /** Makes the text empty. The field takes the focus, because the button that clears goes away. */
    onClear: (): void => {
      onChange("");
      field.current?.focus();
    },
  };
}
export type ListSearch = ReturnType<typeof useListSearch>;
