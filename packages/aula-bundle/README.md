# @beff/aula-bundle

The bundler of aula projects: esbuild, as WebAssembly, on a tree of files. The tree is a parameter, so the same code reads a folder on the disk or files in memory.

It is a separate package because the `aula` command and the web app must agree on what a project is. The command bundles the projects into one `WorkspaceBundle` (`aula site`, `aula web`), and the web app runs it.
