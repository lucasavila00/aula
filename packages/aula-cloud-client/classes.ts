// The files of this package that have Tailwind classes. src/ has the web app, the MCP card and the Kumo block.
import type { ClassFiles } from "aula-ui/stylesheet";

export const CLASSES: ClassFiles = { folder: import.meta.dirname, files: ["src", "scripts/documents.ts"] };
