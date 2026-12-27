# ADR 75: A package shares code for aula, and has the same rules as a project

A project imports packages from npm for one reason: to share code that is made for aula. Examples are a design system, a kit and [`@beff/aula-method`](../../packages/aula-method/README.md). To run general npm libraries is not a goal.

- **The files of a package have the same rules as the files of a project.** No rule has an exception for packages.
- **Only standard ES modules load**, in TypeScript or JavaScript. CommonJS is an error, and aula has no wrapper for it.
- **aula finds the file of an import by the rules of Node**, with a library that does only this. It is not a promise that each package of npm works.
- **aula knows all the files of a video from the text of its code**, before any code runs. So each path is written in the import. A computed path, for example `` import(`./${name}.ts`) ``, is an error in a project and in a package.
- **A package that breaks a rule gets a clear error.** The author of the package corrects it. aula does not change for it.

Do not use a general npm library as a reason for a design, an exception or a test.
