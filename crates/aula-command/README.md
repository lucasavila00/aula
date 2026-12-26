# aula-command

<!-- cargo-rdme start -->

The command line of aula: the table of the commands and their options, the help, and the parser.

`read` makes a `Line` from the arguments after `aula`: a text to print, the version, or a `Command` to run. It does
no I/O. The `aula` program reads its command line one time, before it starts a command. The code of the command gets the
`Command` as data, also in TypeScript (`aula-engine/command`).

The parser, the list of the commands and the help of each command come from one table (`src/table.rs`). So each
argument error has one form and one hint: ``run `aula <command> --help` ``. The program takes `--isolation` and
`--cloud` out of the arguments before `read` gets them: only the help has them.

<!-- cargo-rdme end -->
