---
"@beff/aula-method": minor
"@beff/aula": minor
---

The minimum text size is 28 (#1544). `layout-tiny` warns at a text below font size 28 (it was 14): at 28 a text stays readable on a phone in portrait. Storyboards 7 of the method's rules says so: a picture that needs smaller text has too much text, so show fewer words or show a part of the object larger. The default theme draws the kicker, the docked heading and the docked chapter number at 28 (they were 20, 24 and 16).
