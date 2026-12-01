---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`aula export <folder> <file.mp4>` writes the video as one MP4 file that plays in browsers, chat apps and video players. The format is fixed: H.264 at 1280 × 720 and 30 fps (`yuv420p`, `+faststart`), with AAC audio. There are no options.

- It runs `check` first. An error or an open move stops it, so an unfinished video is never exported.
- It narrates the script with Kokoro (`bf_emma`), as `aula web` does, and uses the narration as the clock of the video.
- The renderer draws the 15 fps Lottie file at 30 fps: the player gives the frames between the keyframes. The renderer component has a new method `rgba(frame, width, height)`, which gives the raw pixels of a frame at a size.
- It needs `ffmpeg` on the `PATH`. When ffmpeg is not there, it stops before the narration with the error `ffmpeg is not on the PATH`.
- `aula bundle` stays the way to send a video that the receiver can edit.
- SKILL.md step 9 names `aula export` as the way to send a video.
