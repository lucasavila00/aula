# ADR 85: Item 0 is the card, and the method decides if it is spoken

A video is a list of chapters, and a chapter is a list of items. In both lists, number 0 is special: it introduces what comes after it.

| Number | In the video | In a chapter |
| --- | --- | --- |
| 0 | The intro: the title of the video, and then its hook | The card: the title in the intro, the heading in a chapter |
| 1, 2, 3, … | The chapters | The paragraphs |

## The rules

1. **Chapter 0 is always the intro, and item 0 is always the card.** Neither is ever left out. The hook of the video is item 1 of the intro. An intro with no hook has only its item 0.
2. **A person counts from 1.** The first chapter is chapter 1, and its first paragraph is paragraph 1. The number of a chapter or a paragraph is its place in the list, so no code adds or subtracts 1.
3. **Item 0 can be spoken or silent.** A silent card keeps its place, and it has no words. Its time comes from the length of the speech that it would have: aula predicts it with its own voice, the same for each narrator, and makes no sound.
4. **The engine has the options, and the method sets them.** `speakTitle` and `speakHeadings` of `theme.narration` say which card is spoken. The engine and the commands only read them, and the theme of aula (`m.theme`) has `true` for both. A method is the way to make a video: its rules for the script and the pictures. Another method can decide something else.

`@beff/aula-method` decides this:

| Card | Option | Voice | Why |
| --- | --- | --- | --- |
| The title of the video | `speakTitle: true` | Spoken | It comes one time, and says what the video is about |
| The heading of a chapter | `speakHeadings: false` | Silent | It comes back about each minute. The voice then sounds like a person who reads a list |

## Why

Without item 0, a silent heading has no place in the list, and paragraph 1 moves to number 0. Then the number of each paragraph depends on the method. The captions, the comments and the commands use these numbers, so they would show the wrong paragraph, without an error.

With item 0, a method or a project can change the voice of a card, and each number stays the same.
