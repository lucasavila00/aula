# aula-script

<!-- cargo-rdme start -->

The text rules of a video: the narration script of its chapters, and the narration timings.

It is a separate crate because these rules work on the text that the chapters write, not on
their animations. It needs no frames and does no I/O: the caller reads the files and gives their
text, so the CLI and the web app use the same rules.

<!-- cargo-rdme end -->
