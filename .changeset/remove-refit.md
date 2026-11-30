---
"@beff/lonim": minor
---

`setRefit` and `refit` are removed. A layout that scales or moves a component does not tell it.

Migration: a component that keeps numbers about its geometry reads them again from its drawing before it uses them. The example kit's `follower` (`packages/example-kit/follow.ts`) compares one part, such as a floor line, with its last place and size. Delete the `refit` calls of a layout.
