# ADR 57: A link has a paragraph, not a time

Each narrator speaks at its own speed. So a paragraph starts at another second for each narrator.

| What | Used for | Depends on the narrator |
| --- | --- | --- |
| **The place:** the chapter, and the number of the paragraph in it | Links, stored data and messages between programs | No |
| **The time:** for example 4:10 | People: what they see and say | Yes |

1. A link, a comment and each other record of a point in a video have the place. The first paragraph of a chapter is 1.
2. The player opens a place at the start of the paragraph, with the narrator of the viewer.
3. A person sees the time of the narrator that they hear. Where no player is on the page, it is the first narrator of the video. When the program cannot know the time, it shows none.
4. When a person gives a time, the program finds the place first, and then uses only the place.

## The link is only for aula-cloud itself

A place is exact for one build: after an edit it can be another paragraph. So `?at=<chapter>.<number>` is only for a move from one page of aula-cloud to another. [ADR 48](48-no-browser-state-in-a-url.md#the-one-exception) says how a page reads it.
