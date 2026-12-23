---
"@beff/aula-cli": minor
---

aula is now a native program for Linux (x64 and arm64) and for macOS 15 or later on Apple silicon. On Windows, it runs in WSL. The commands, their arguments, their output and their exit codes do not change.

The package `@beff/aula-cli` does not have the program and does not download it. Its `aula` command runs `aula-<version>` from `PATH`, for example `aula-0.49.0`. When the program of its version is not there, the command prints the address of the release and what to do:

1. Download the file for your system (`aula-<version>-linux-x64.tar.gz`, `aula-<version>-linux-arm64.tar.gz` or `aula-<version>-macos-arm64.tar.gz`) and `SHA256SUMS` from the GitHub release of the version.
2. Check the SHA-256, unpack the file and put the program on `PATH` as `aula-<version>`.
3. Run the command again.

The file also has the licenses of all that is in the program, in the folder `aula-<version>-licenses`.

Do this one time for each aula version, also in the CI of a repository. Projects with different versions of aula work on one computer.

The code of a video and of a kit does not run on Node: an import of a Node module is an error that names it.
