// A word with its number in a small grey badge: in the tabs of a project, and in the links of a project on the home page.
import { Badge } from "@cloudflare/kumo";

export function WordCount({ word, count }: { readonly word: string; readonly count: number }) {
  return (
    <span className="flex items-center gap-2">
      {word}
      <Badge variant="outline">{count}</Badge>
    </span>
  );
}
