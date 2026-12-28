import type { m } from "@beff/aula";
import { accounting } from "./accounting.ts";

export default { rules: { "bank-accounting-cash": accounting } } satisfies m.ThemePart;
