---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

**Before:** `aula export` gave an error for a video whose narrator is a voice of aula-cloud. The only way to get an MP4 file was to change the video.

**Now:** `aula export <file.mp4> --narrator aula/george` makes the file with the voice of aula, and prints the voice. The video does not change. Without the option, the error stays, and it names the option.
