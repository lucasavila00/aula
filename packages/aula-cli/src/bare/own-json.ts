// The JSON between a run and its guard (type-check.ts): aula writes it and reads it in the same run.
import { parseJson } from "aula-engine";

/** The value of the JSON text `text`, which this run wrote from a `T`. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the type that it wrote
export function ownJson<T>(text: string): T {
  const value = parseJson(text);
  if (value._tag === "Left") throw value.left;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same run wrote it
  return value.right as T;
}
