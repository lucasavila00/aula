# @beff/aula-bundle

The bundler of aula videos: esbuild, as WebAssembly, on a tree of files. The tree is a parameter, so the same code reads a folder on the disk or files in memory.

It is a separate package because the `aula` command and the web app must agree on what a video is. The command bundles the root (a video or a series) into one `WorkspaceBundle` (`aula site`, `aula web`), and the web app runs it.
