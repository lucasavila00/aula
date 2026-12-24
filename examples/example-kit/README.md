# example-kit

An example kit: a palette, a theme and the few components that two or more of the fixtures and videos of this repository use.

The videos of this repository import it as a workspace package: `import { kit, theme } from "example-kit"`. The kit uses `@beff/aula` as the kit of any user does, and the engine does not know it. A real repository keeps its own kit in `shared/`.
