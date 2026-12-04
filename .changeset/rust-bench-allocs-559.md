---
"@beff/aula-cli": patch
"@beff/aula": patch
"@beff/aula-method": patch
---

The engine builds the Lottie file of a chapter faster and with much less memory. It writes the file straight to a string, with no tree of values in between, and it reuses the buffers of the frame loop. The files are the same, byte for byte.
