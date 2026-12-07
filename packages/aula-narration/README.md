# @beff/aula-narration

The narration of aula: from the text of a chapter to its audio and the time of each word, around one call to the narrator's model.

It is a separate package because the `aula` command and the web app must narrate the same way and get the same timings. The parts that need Node have their own entry, so the browser can use the rest.
