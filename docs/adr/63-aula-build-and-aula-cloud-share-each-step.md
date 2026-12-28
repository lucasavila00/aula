# ADR 63: `aula build` and aula-cloud share the code of each step

Each step that makes a playable video has one implementation: the site, the speech, the times, the saved scenes and the final sound. The `aula` command and aula-cloud both call it. With two, a video could sound different in the two places, and each fix would be made two times.

- `aula build --prebuilt` makes the final sounds with the same steps. It has no code of its own for a step.
- The player has one code path. The program of a version has its files: `aula build` puts them in a site, and `aula player` gives them to a server.
- A step draws a chapter one time for one clock, and gives its answers to the next step.

aula-cloud runs one command for a build, `aula build-cloud`. It checks the videos, speaks and saves in one process, and each step gives its result to the next one as a value. [The speech does not wait for the checks](79-speech-never-waits-for-the-checks.md). So no server joins the records of two commands. The code of a project still [cannot reach the speech server](45-files-of-the-cli-and-the-cloud.md#the-speech-server).

`aula build` and `aula build-cloud` write two outputs from the same steps: a website, and the files of a server. They have no common interface for a third output.
