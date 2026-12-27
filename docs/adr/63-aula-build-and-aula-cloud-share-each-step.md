# ADR 63: `aula build` and aula-cloud share the code of each step

Each step that makes a playable video has one implementation: the site, the speech, the times, the saved scenes and the final sound. The `aula` command and aula-cloud both call it. With two, a video could sound different in the two places, and each fix would be made two times.

- An option of `aula build` that does the work of aula-cloud, such as `--prebuilt`, runs the same steps in one command. It has no code of its own for a step.
- The player has one code path. The program of a version has its files: `aula build` puts them in a site, and `aula player` gives them to a server.
- A step draws a chapter one time for one clock, and gives its answers to the next step.

aula-cloud has one command for each step, because [the code of a project must not reach the speech server](45-files-of-the-cli-and-the-cloud.md#the-speech-server).
