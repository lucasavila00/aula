# checkout-program

The `aula` program that this checkout builds (`pnpm build:aula`), for the tests and the tools of this repository.

It says where the program is, writes the projects that a test runs it on, starts it, and reads the files that it makes. `aula-cli`, `web-tests`, `aula-storybook`, `dev-scripts` and `tts-tests` all start the program. It is a separate package because `@beff/aula-cli` is on npm and does not export the helpers of our tests.
