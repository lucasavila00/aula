# aula-web-pages

The build of the web app for the static sites of `aula site`. There is no server: the page reads its files from the site.

It is a separate package because each build of the app has its own entry and its own source of files. The app itself is in `aula-app`. The `aula` command copies this build into each site.
