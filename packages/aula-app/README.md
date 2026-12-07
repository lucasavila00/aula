# aula-app

The web app of aula: the player, the build of a project in the browser, and the narrator in the browser. It is a shell. It has the DOM, the audio and the workers, and it asks the core packages for every decision.

It is a separate package because the app has two builds: `aula-web-node` for `aula web`, and `aula-web-pages` for the sites of `aula site`. The two builds differ only in where the files come from, so the app that they share is here.
