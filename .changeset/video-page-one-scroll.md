---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Five changes of the page of a video in aula-cloud and of the player.

- **The Article and the Markdown have one scroll.** Before, the page scrolled and the text in it scrolled too. Now the text has all the window below the top bar, and only the text scrolls. The issues and the comments show again in the view **Video**. The player tells the page its view with the message `aula-view`.
- **The button Download of a video opens the dialog Download video**, the same one as in the menu of the video. Before, it opened the tab **Downloads**. The tab no longer has a filter for one video (`?video=`).
- **Download video says where an agent can make the file**: on its computer, up to 4K, or on aula-cloud, up to 1080p. The prompt has the rule to choose. **Share** of `METHOD.md` and the MCP tool `export` have the same rule.
- **Info of the player always shows the version of aula, the version of aula-voice and the commit**, with each voice and in each place. Before, it showed "Made with aula." and the voice. The bug report has the same three facts.
- **On a phone, the name of a draft is in the line below the top bar**, in full. Before, the bar had space for only one letter of it.
