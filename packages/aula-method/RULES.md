# Rules

These are the rules of the aula method for scripts, storyboards and pictures. [SKILL.md](SKILL.md) gives the steps that use them. [REVIEW.md](REVIEW.md) gives what blocks a review.

The narrator says every word. The picture has one job: it shows the **mechanism**. It shows what connects to what, what moves, what grows or drains, what blocks what, and what is bigger than what. A viewer with the sound off must be able to say what happens in each chapter. A video that puts the words of the narration on screen is a slideshow. It fails, also when its animation is good.

Each rule has a tag when a program finds it:

- **[check]**: the `paragraph` of `@beff/aula-method` reports it. `aula check` prints it as a warning.
- **[core]**: `aula check` reports it with no kit.
- **[preview]**: `aula preview` reports it as a warning. It is polish.
- **[project]**: the project adds its part, in its guide or in its kit.

A rule with no tag is for the writer, the animator and the reviewer.

A project can add rules in its own guide. When a project rule replaces a rule of this file, the project guide names the rule that it replaces, for example "replaces Pictures 6". The project rule wins.

## Scripts

1. **One mechanism for each paragraph.** A paragraph is one narration cue and one visual idea. Its `mechanism` names, in one sentence, what the viewer must understand. [check: a paragraph with no mechanism]
2. **Sourced.** Each claim, number, date and name comes from a source. Each paragraph names its sources in `sources`, or it is a recap (`["recap"]`). Remove a sentence that has no source. Do not add facts that are not in the sources, also when you know them. When the sources are not clear, flag it to the person. Do not guess. [check: a paragraph with no sources, a path that is not a file] [project: what a source is]
3. **Attributed.** Keep what a source claims separate from what is established. The narration says whose view a claim is ("the author argues", "the report estimates"). A sentence that comes from a different source than the main one names that source. A comparison ("biggest", "most", "first") needs a source that makes the comparison. If the sources list items in no order, do not add an order of cause or size.
4. **Open questions stay open.** A doubt, a forecast, a proposal or a plan is not a fact. The script, the picture and the recap keep it open. Do not give a size that no source gives.
5. **Spoken.** Use short sentences and plain words. Define a term when the picture first shows it. Write each number, symbol and formula as the words that the voice must say ("four square units", not "4 u²"). Use no lists, tables, quotes, Markdown or LaTeX in a `say`.
6. **Written with the picture.** Write the script and the storyboard notes together, for a listener who watches at the same time. Put the sentences in the order in which the picture changes. Refer to what is on screen ("this gap", "the left column"). Do not read a source aloud and add pictures after it: text for readers is dense and never refers to a picture. The sources are the truth for content. The script is free in wording, order and emphasis.
7. **Spatial words agree with the layout.** If the script says "on the left" or "above", the picture has that layout. Change the layout, not the words.
8. **Paced.** Approximately one move for each two seconds of speech. A move takes the share of its `say` that its timing gives, usually `` `25%` ``, so a `say` is long enough for its move: the parts of the move (each play, fade or hold) split it in proportion to their Manim run times, and each gets a minimum of 0.5 seconds. To time a move to a word, split the `say` at that word. Give a move seconds (`` `3s` ``) only when a share does not fit. A paragraph is long enough for its moves, and not longer. [preview: the narration waits 1 second or more for a move] The length target of a video is four to six minutes. This is a default, not a rule.
9. **Frame.** The title, then a first move that shows the central object of the video and the question that the video answers. Show the object. Do not list an agenda. Each chapter has one idea. The last paragraph is a recap. In a video of one chapter, the recap is the last paragraph of that chapter. [check: the video ends with a recap paragraph]
10. **The recap only repeats.** The recap brings back two or three core objects of the video, side by side, at a size that you can read. It plays the key motion of each object again, one time, while its sentence is spoken. It adds no facts, no new pictures and no labels. It keeps the attribution of each claim, and it keeps open questions open. Its words never go further than the strongest sourced sentence that it repeats.
11. **Short names.** Give a name of three or more words a short label (an abbreviation) the first time that it is spoken. Long names break the label rules.
12. **Said right.** Listen for a word that the narrator reads badly (a name, an API name, an abbreviation). A word that has one reading in all of the video goes in the project lexicon, `defineProject({ lexicon })`, one time: then each use reads the same, in each `say`, in the title and in each heading. A word whose reading changes with the context (`GB` as gigabytes in one sentence, Great Britain in another) uses `pronounce` in a `say`, also in the title and in a heading: ``heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed` ``. A plain string is the usual form of a title and of a heading: use a `say` there only when a word needs `pronounce`. Test a reading with `phonemize` of `@beff/aula/text` before the narration. Refer to [Pronunciation](https://github.com/lucasavila00/aula/blob/main/docs/agents/narration.md#the-project-lexicon). [check: a lexicon key that is not one word, an empty reading, a phoneme that is not in the token table; the same for a `pronounce` of a `say`, of the title and of a heading]

## Storyboards

The storyboard is the `metaphor` of each chapter, the `storyboard` header of the project and the note of each `show`.

1. **One metaphor for each chapter.** Choose a concrete picture: a reservoir, a stack of blocks, a pipe, a time line, a fence, a grid of tiles. Keep it while the idea develops, so that each sentence changes something that the viewer already understands. Use a new picture only for a new idea. [core: each chapter has a metaphor]
2. **One move for each change.** A note says what changes on screen: which object, and how. When a note adds an object, it says where the object comes from (Storyboards 6). A move is a change of state. A `say` has a maximum of one `show`: for two changes, split the `say`. To keep the picture still while a `say` is spoken, write no `show` under it. Write ``` show`note``25%` ``` with no function until the text review passes. Each `show` has a timing after its note: `` `25%` `` is the usual value. Write another share only when the note needs it, as `` `100%` `` for a motion that runs to the end of the `say`.
3. **A note is a picture, not a slide.** No captions, bullets, cards, quote boxes or text that appears.
4. **The sound-off test.** For each paragraph, ask: "With the sound off, what does a viewer understand from this picture?" If the answer is "they read the words", the paragraph fails. If the answer is "they see the square grow and its four tiles fill it", it passes.
5. **One symbol, one meaning. One word, one object.** The `storyboard` header defines the recurring objects, symbols and colours one time. A recurring device (a dashed outline, a cap line, a thread) has the same meaning each time, and other things look different. Do not use one narration word for two objects. Each colour keeps one meaning in the full video. [project: its colour meanings]
6. **New objects grow from objects that are on screen.** When a chapter needs a new view (a time axis, a ladder), derive it visibly from the recurring object. For example, lift one block out of the stack onto the time axis.
7. **It can be built.** The kit or `m` can draw it, and you can read it at the preview size (480p).

## Pictures

1. **Quantities move.** Levels rise and fall, blocks grow and shrink, dots flow. Show a comparison by size, position or count, not by a sentence.
2. **Cause, then effect, on screen and in order.** If A causes B, animate A, then B as it reacts. A loop loops: the thing that drains comes back and drains more. No state comes from nowhere. A reset is visible: the picture rewinds.
3. **An element appears on the `say` that names it,** and stays long enough to be read: until a later move. [core: a text that leaves in the move that shows it]
4. **Labels name things.** A label has a maximum of three words: nouns, numbers, axis names, dates and attributions ("Smith's view"). A label is not a conclusion and does not repeat the narration. [check: a text on screen of more than three words; a text on screen that repeats three words of the narration]
5. **The picture obeys its own arithmetic.** Sizes agree with the spoken numbers. Proportions stay the same from move to move. Countable groups match the stated counts. A part that the narration says does not change does not change in the geometry. [project: the invariants of its subject, in its kit]
6. **A view has one style and a tag.** Draw what is claimed, forecast, proposed, planned or not known in one style, and tag it with whose view it is. The default style is a dashed outline. Draw what is measured, and real limits, solid. Use dashes only for this. [check: a dashed shape with no attribution text near it]
7. **Mark numbers that are only illustrative.** Mark a picture with sizes that are not data, for example with a "schematic units" note. Do not show invented numbers as data. Each size, step or ruler agrees with one of these: the narration speaks it, it is marked schematic, or it is a tagged view (Pictures 6).
8. **Actors act.** An actor (a person, an institution, a force) pushes, cuts, routes, moves or pays an object of the picture. It is not a stamp on the picture.
9. **Show a contrast as two pictures** that behave differently, side by side. Do not write "A ≠ B".
10. **No leftovers.** An object that has done its job leaves fully. Half-faded ghosts, stray bars and old labels confuse the next picture.
11. **Readable.** A maximum of approximately eight labels on screen at 480p. No miniatures: a recap or an overview keeps each object at a size that you can read. [check: more than eight texts on screen at the end of an animation of a move]
12. **Banned:**
    - narration words, or a paraphrase of them, on screen;
    - a box, card or pill that contains only a claim, a key point or a question;
    - a list of reasons as stacked labels with arrows into a title. Show each cause as it acts on the object;
    - motion that shows no change of state: flashes, circles around an object, decorative indications;
    - quote boxes, crossed-out claims, question marks as content;
    - a prop that has meaning only with the narration: knobs, gauges, levers, stamps, glowing highlights.
13. **Nothing hides from the checks.** Draw each text that a viewer can read as a text object (`m.Text`, `m.Tex`, `m.MathTex`, `m.Code`). Draw each dashed outline with the dashed objects of `m` (`m.DashedVMobject`, `m.DashedLine`). Do not draw them as copies of letter shapes, as rows of short lines, or in a different way that the checks cannot see. When `aula check` gives a finding, correct the picture. Do not change how you draw the object to remove the finding. To explain a rule, do not break it on screen: show a correct case, show the limit of the rule as a diagram, or use a plain shape in the place of the text.

## Priorities

Teaching value is first: a faithful script, and pictures that make each mechanism clear. Polish is second. A polish defect (a long narration wait, a bad transition, a small overlap, a leftover) is a defect. Fix it when the fix is cheap. It never blocks a video, and it is never more important than accuracy or understanding.
