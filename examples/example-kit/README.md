# example-kit

An example kit: a palette, a theme and the few components that two or more of the fixtures and videos of this repository use.

A video imports it as a package: `import { kit, theme } from "example-kit"`. A file that is not in the folder of `aula.json` can come only from a package. The kit uses `@beff/aula` as the kit of any user does, and the engine does not know it. A real repository keeps its own kit in `shared/`.
