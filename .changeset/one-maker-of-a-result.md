---
"@beff/aula-cli": patch
---

Two commands at the same time make the speech and the times of a sentence one time.

**Before:** two builds at the same time that needed the same new sentence made it two times. A speech server that you pay took the money two times.

**Now:** the first command takes a lock for the sentence, and the other one waits and reads its file. When the first one is killed, the system frees the lock, and the other one makes the sentence. The folder of the asset cache needs a file system with locks.
