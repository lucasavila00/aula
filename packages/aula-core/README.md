# @beff/aula-core

Private workspace package: the aula engine, Manim CE API, load helpers and chapter runners.

It is separate from [`@beff/aula`](../aula) because the `aula` command and the web app need more of the engine than a project may use: the runners, the text pass and the errors. This package has all of it. `@beff/aula` publishes only the authoring API, so a project cannot import the rest. This package is not on npm.
