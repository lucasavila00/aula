---
"@beff/aula-cli": minor
"@beff/aula-method": minor
"@beff/aula": patch
---

`aula speak` writes the sentences of a video, or of a phrase, as sound files, and `aula music` lists the music and mixes a file of each track. Both write a page that plays the files.

**Before:** the only way to hear a voice, a sentence or a music track was a video.

**Now:** an agent makes the sounds, and a person listens and chooses.

```sh
aula speak ../speech --video banks 2:131                # one sentence of a video
aula speak ../speech --text "A bank owes deposits."     # a phrase, with no video
aula music                                              # the tracks, and what each one is good for
aula music ../music --seed banks                        # a mix of each track
```

A sentence has the sound of the final video and stays in the asset cache: `aula export` does not make it, or pay for it, again. The page **Narration** of aula-cloud has the button **Ask your agent**, with the texts to give to an agent.
