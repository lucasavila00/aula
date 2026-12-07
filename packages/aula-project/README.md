# @beff/aula-project

The operations on a whole project, such as the check and the timeline. Each operation takes its effects as arguments and returns data.

It is a separate package because the `aula` command and the web app do the same operations, and must give the same results. The shells only do the I/O around these functions. The parts that need Node have their own entry, so the browser can use the rest.
