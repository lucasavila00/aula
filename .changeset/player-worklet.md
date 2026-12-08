---
"@beff/aula-cli": patch
---

The web player plays all its sound through one AudioWorklet (#851). The page sends the mixed audio of each chapter and the end of the ready part to the worklet, and the worklet plays the samples. The page schedules no start or stop of a sound, so no race between the page and the audio thread can make a click. A pause, a play, a seek and a jump to a chapter are a fall and a rise of one gain in the worklet. The worklet never plays a sample at or after the end of the ready part, and it falls to silence exactly there when the narrator is late. The picture, the captions and the time follow the samples that the worklet played.
