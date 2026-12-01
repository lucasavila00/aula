---
"@beff/aula-cli": patch
---

In the web app of `aula web`, an error that no code handles stops the app. An error of the page, of a build step or of a narrator worker stops playback and the build, and an error screen takes the place of the page. The screen shows the message, the `file:line:col` where it is known, the stack and a **Reload** button. You do not need the browser console to see an error. The narrator workers no longer catch their errors: they send each one to the page.
