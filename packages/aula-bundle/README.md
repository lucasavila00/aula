# @beff/aula-bundle

The bundler of aula projects: esbuild, as WebAssembly, on a tree of files. The tree is a parameter, so the same code reads a folder on the disk, a zip, or a folder that the browser opens.

It is a separate package because the web app and the `aula` command must agree on what a project is. The web app bundles a project in the page, and `aula bundle` uses the same code to find the files that a project zip needs.
