---
"@beff/aula-cli": minor
"@beff/aula": patch
---

The engine loads in about 0.03 s, not 5 s, in Node, Firefox and Safari (no JSPI): jco's glue no longer throws once for each export while it loads.

The worker pool of the CLI (#938) uses worker threads, and grows by need:

- It starts one worker on the first task, and a new one only when more than 4 tasks wait for each ready worker. A small project runs on one worker: `aula timeline` of a small project takes about 1.2 s, not 11.5 s.
- Its size is one worker for each physical core, and not more workers than the free memory holds.
- A command that narrates starts one worker at once and loads its narrator.
- The threads share the compiled engine: a second worker adds about 80 MB, not 320 MB.
