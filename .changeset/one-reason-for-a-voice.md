---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The error of a voice that cannot speak gives the correct reason and the voices that you can use.

Before: `aula export --speech-server <url>` with a Portuguese voice in an English project said that the server does not have the voice. With no `--speech-server`, the error said that each voice that is not of aula is of aula-cloud.

```text
error[voice-not-on-server]: the video one has the voice acme/lia, but the speech server does not have it
fix: give one of these voices: aula/george, acme/emma
```

Now: `aula export`, `aula speak`, `aula build --prebuilt` and `aula build-cloud` find the same reasons and give the same facts.

```text
aula.json
  12:5 error[voice-language]: theme.narration.narrator: "acme/lia" speaks pt-BR, and the project is in en
       fix: give a voice that speaks en: aula/george, acme/emma
```

- Each voice that cannot speak has its own error. Before, a command gave only the first one of a video.
- An error of a voice of a theme has the file and the line of the video, also in `build.json`.
- `aula speak --text` asks the speech server for its list of voices one time, and not two times.
