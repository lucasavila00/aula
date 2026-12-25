---
"@beff/aula-cli": patch
---

aula-cloud: a second layer, in the Linux kernel, keeps each build in its own folders. The server starts each aula process of a build (`build`, `narrate`, `mix`) under Landlock, so the kernel refuses every file and port the build does not need, also when the code gets out of the V8 isolate. The server now needs Linux 6.12 or later with Landlock on, and does not start without it; the error names the kernel.
