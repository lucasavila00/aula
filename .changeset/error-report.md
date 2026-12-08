---
"@beff/aula-cli": patch
---

Player: the error screen says what failed. Each step of a Phonon voice names the voice and the step (`phonon/zoey: runtime load failed: thread pool start failed: …`), and the screen shows each `cause` of the error, also for an error in a worker (#990). The screen also has a "Copy a bug report" button, and the same report in a closed "Bug report" block: the aula version, the page, the voice, the browser and the errors (#991).
