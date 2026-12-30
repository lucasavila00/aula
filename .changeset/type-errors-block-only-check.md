---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A command continues after a TypeScript error, and only `aula check` blocks on it.

**Before:** one type error stopped each command that loads a video. The output had only the type errors.

**Now:** the code runs, and the command gives all its results. The type error shows one time, at its line and above the other findings.

| Command | A type error is |
| --- | --- |
| `aula check` | An error, together with all the other findings |
| `preview`, `timeline`, `speak`, `draw`, `export` and `build` | A warning |

With `"warningsAreErrors": true` in `aula.json`, it is also an error of `export` and `build`.
