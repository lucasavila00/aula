# aula-voices

<!-- cargo-rdme start -->

The one table of the narration languages and of the voices of aula (`voices.rs`), the files of the model that reads
the text of each language (`text_models`), and the facts on them: which voice speaks which language, the live voice of
a language and its files. A voice that is not of aula is of a speech server
([the contract](../../docs/contracts/speech-server.md)), which has the only list of its voices. The program that needs a
voice says why it cannot use one.

It is a separate crate because the check of a project, the speech, the site and the servers of aula-cloud ask the same
questions about a voice, and most of them make no site. It has facts and files by their hash, and no model: a program
that only needs the name of a voice does not get the code that speaks.

<!-- cargo-rdme end -->
