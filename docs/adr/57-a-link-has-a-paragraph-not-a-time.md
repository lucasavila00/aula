# ADR 57: a link has a paragraph, not a time

## Context

Each narrator speaks at its own speed, and a viewer can pick another narrator and other pauses. So one paragraph starts at a different second for each viewer. A link with seconds is then correct for one narrator, and it looks correct for all of them.

## Decision

There are two ways to say where something is in a video:

| What | Used for | Depends on the narrator |
| --- | --- | --- |
| **The place:** the chapter and the number of the paragraph in it | Links, stored data, and the messages between programs | No |
| **The time:** seconds, for example 4:10 | People: what they see and what they say | Yes |

A paragraph is one paragraph of the narration. The first one of a chapter has the number 1.

The rules:

1. A link has a place and no time: `?at=<chapter>.<number>`. The start of a chapter is `?at=<chapter>`.
2. A comment, and each other record of a point in a video, stores the place.
3. The player opens a place at the start of that paragraph, with the narrator and the pauses of the viewer.
4. A person sees the time of the narrator that they hear. Where no player is on the page, it is the first narrator of the video. When the program cannot know the time, it shows none.
5. When a person gives a time, it is the time of the narrator that they hear. The program finds the place first, and then uses only the place.

### The link is an internal parameter

A place is exact for one build. After an edit, the same place can be another paragraph, or no paragraph. So `?at=` is only for navigation inside aula-cloud, for example from the list of changes to the video. It is not for a person to share.

- When the page of the video opens, it gives the place to the frame of the player and removes `at` from the address bar at once. The page and the player do not load again for this.
- The URL that a person copies is thus the URL of the video, with no place.
- A reload starts the video at its start.
- No button, text or tool gives a person a link with `at`.

## Example

The link `?at=loans.2` is the second paragraph of the chapter `loans`.

| The viewer hears | The player starts at |
| --- | --- |
| aula/george | 4:11 |
| A faster voice | 4:03 |
| A slower voice | 4:21 |

Each viewer hears the start of the same paragraph, and sees the time of their own narrator.

## Why

- A place is correct for each narrator, so nothing must change it from one clock to another.
- A link stays correct when the video gets another narrator.
- Nobody can take `loans.2` for a time.

## Consequences

- A link goes to the start of a paragraph or of a chapter, not to a moment in it.
- Two persons can see two times for the same paragraph. To speak about it, they write a comment on it or say its words.
- If the build has no such place, the video starts at its start.
- A test compares the paragraph, not the times of two narrators.
