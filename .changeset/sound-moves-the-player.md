---
"@beff/aula-cli": patch
"@beff/aula-voice": patch
---

**Before:** the player moved its position only in an animation frame, and a browser gives none to a hidden tab. So when a person went to another tab, the player asked for no more sound, and the sound stopped after about 60 seconds.

**Now:** the sound moves the position. The audio element tells its time about four times a second, also in a hidden tab, and the player then asks for more sound. An animation frame only draws. The video plays to its end in the background.
