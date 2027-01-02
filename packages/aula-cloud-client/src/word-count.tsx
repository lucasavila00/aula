// A word with its number in a small grey badge: in a tab, in a choice of a list, and in the links of a project on the home page. With
// none, it has no number.
import { Badge } from "@cloudflare/kumo";
import { countText } from "aula-ui/numbers";

import type { CloudStrings } from "./ui-catalog/index.ts";

export function WordCount({
  strings,
  word,
  count,
}: {
  readonly strings: CloudStrings;
  readonly word: string;
  readonly count: number;
}) {
  if (count === 0) return word;
  return (
    <span className="flex items-center gap-2">
      {word}
      <Badge variant="outline">{countText(count, strings)}</Badge>
    </span>
  );
}
