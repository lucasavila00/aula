---
"@beff/aula-cli": patch
---

The player keeps the screen awake while a video plays (#931). The player draws on a canvas and plays its sound with Web Audio, so the system did not know that a video played: it dimmed the screen, locked it or started the screen saver. Now the page holds a screen wake lock (the Screen Wake Lock API) while you want playback, in `aula web`, in a site of `aula site` and in a site in an `iframe` (the `iframe` needs `allow="screen-wake-lock"` when it is of another origin). A pause, the end of the video and an error release it. When the page is visible again and the video still plays, the page takes a new lock. A browser with no API, or one that refuses the lock, plays as before, with no error.
