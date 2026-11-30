// A kit function for kit-error.ts: it throws an Error for an unknown name.
import { m } from "@beff/lonim";

export function thing(name: string): m.Mobject {
  if (name !== "color" && name !== "size") throw new Error(`thing: no "${name}"; use color or size`);
  return m.Circle();
}
