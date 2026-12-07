---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The build of the web app keeps the state of its loop in one place: one state (loading, working, settling, idle, failed, halted) and one function that changes it. A seek while the build waits for a speech now starts the build again in the new place. Before, a seek at that moment was lost: the chapter at the new place was not drawn, and the loading indicator stayed until the next seek.
