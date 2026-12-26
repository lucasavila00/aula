# aula-highlight

<!-- cargo-rdme start -->

Syntax highlighting of the source code that `m.Code` shows. It uses syntect with the syntaxes
and themes of bat, and Oniguruma, the regex engine of bat.

It runs in the `aula` program, in native code: `aula-runtime` gives it to `m.Code` (`host.highlight`), and
`m.Code` gives the coloured lines to the engine, which draws them. The first use of a language compiles the
regular expressions of its grammar. The process keeps them, and all its isolates use them.

Oniguruma stops a match after 10 million steps back, and syntect then takes it as no match. So a text that is
made to be slow can lose colours, but it is no error.

<!-- cargo-rdme end -->
