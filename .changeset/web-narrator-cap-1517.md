---
"@beff/aula": patch
---

The web app caps its narrator pools at 2 workers (#1517): aula-voice cues run on at most 2 workers of the page's pool and Phonon cues on at most 2 Phonon workers, whatever the cores (and fewer on a small machine, never none). Before, a page on a many-core machine started a narrator worker for nearly every core, each with its own copy of the model, competing with the page's own thread, the render worker and the audio worklet while a chapter played. The CLI keeps its own pool size.
