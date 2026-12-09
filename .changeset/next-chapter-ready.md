---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The player's build now slows down or stops only when the next chapter is ready too. Before, the build used 1 worker when 20 seconds after the position were ready, and it stopped at 60 seconds. A chapter plays only when every cue of it has its speech. So in a long chapter, 1 worker could not make all of the next chapter in time, and the player waited at the chapter edge. Now the build uses all of its workers until the next chapter is ready. Then it uses 1 worker, and it stops when 180 seconds after the position are ready (before, 60 seconds), and the next chapter is ready. The next chapter is always in the window of the build.
