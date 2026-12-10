---
"@beff/aula-cli": patch
---

The player page of `aula web` and `aula site` has a new layout (#1202, #1203, #1204):

- No header. In the wide layout the player is alone in its column, as high as the viewport, and the side column has the title of the site, the title block and the panels. In the medium layout the player is as high as the viewport allows. The title of the site names the Videos panel in the narrow and medium layouts.
- The side column has Transcript, Chapters and Videos, in this order; Transcript starts open. The transcript is text: for each drawn chapter its heading, then its caption blocks, each with its time as a button. It has its own scroll, follows the block that plays, and a click on a word or a time plays from there.
- The Videos panel shows the number of the chosen video, as of each other video.
- The versions of aula and aula-voice and the commit moved from the footer into an Info dialog: a right-click on the player opens the player's menu with Info, and Info is the last row of the settings menu.
