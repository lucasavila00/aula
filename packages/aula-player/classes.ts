// The files of this package that have Tailwind classes.
import type { ClassFiles } from "aula-ui/stylesheet";

export const CLASSES: ClassFiles = {
  folder: import.meta.dirname,
  files: ["src", "index.html", "lite.html", "sounds.html"],
};
