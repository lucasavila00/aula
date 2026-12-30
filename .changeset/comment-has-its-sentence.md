---
"@beff/aula-cli": minor
---

A comment on a draft of aula-cloud keeps its sentence and its revision as data, as an issue does.

**Before:** the server had only one text for a comment: a line such as `Video "…", chapter "…": "…"`, then the words of the person. The tools called a comment a thread.

**Now:** the text has only the words of the person. The server reads the sentence from the revision that the person watched. Each row shows this revision, the title of the video, the time and the sentence. When the draft changes the sentence, the row shows the old and the new one. When the draft removes it, the row says so. The dialog **Comment on the draft** selects the sentence with arrows, as **New issue** does.

The prompt of **Ask agent** has the words, the sentence and the video. A comment that you write in a card of a chat has the time and the voice too. A comment that its agent took back is in no list.

| MCP tool before | Now |
| --- | --- |
| `threads` | `comments`: each comment has `text`, `revision`, `place` and `answers`. `place.says` has the number of the newest revision that is ready, and what it says there |
| `start_thread` | `write_comment`: it takes the `link` of a video of the draft with `sentence` or `seconds`. With no `link`, the comment is on the whole draft |
| `answer` with `thread` | `answer` with `comment` |

When you update the server: the first start changes the names of two tables, and keeps each comment, its answers and its activity. An old comment is on the whole draft, and its text keeps the line with the sentence. It gets the newest revision of the draft at the time of the comment. Stop the old servers before you start the new ones: the old ones cannot read the comments after the update.
