// The aula program of this checkout: `pnpm build:aula` puts it there.
import path from "node:path";

export const PROGRAM = path.join(import.meta.dirname, "../../../target/aula");
