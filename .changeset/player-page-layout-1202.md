---
"@beff/aula-cli": patch
---

The player page of `aula web` and `aula site` has a new layout (#1202, #1203, #1204):

- No header. Each layout has four parts, in this order: the player, the title block, a tab bar (Chapters, Transcript, Videos) and the panel of the selected tab. The panel is the one part with its own scroll and fills the height that is left (240 px or more); it scrolls itself to the current chapter or caption block. In the wide layout the player is alone in its column, as high as the viewport, and the side column has the title block, the tabs and the panel: the page does not scroll.
- The tabs follow the WAI-ARIA tabs pattern: Left, Right, Home and End move between them. Chapters is selected at the start; a list of one video has no Videos tab. The title of the site is the heading of the Videos panel.
- The transcript is text: for each drawn chapter its heading, then its caption blocks, each with its time as a button. A click on a word or a time plays from there.
- The Videos panel shows the number of the chosen video, as of each other video.
- The versions of aula and aula-voice and the commit moved from the footer into an Info dialog: a right-click on the player opens the player's menu with Info, and Info is the last row of the settings menu.
