# Rules

These are the rules of the aula method for scripts, storyboards and pictures. [SKILL.md](SKILL.md) gives the steps that use them. [REVIEW.md](REVIEW.md) gives what blocks a review.

The narrator says every word. The picture has one job: it shows the **mechanism**. It shows what connects to what, what moves, what grows or drains, what blocks what, and what is bigger than what. A viewer with the sound off must be able to say what happens in each chapter. A video that puts the words of the narration on screen is a slideshow. It fails, also when its animation is good.

Each rule has a tag when a program finds it:

- **[check]**: the `paragraph` of `@beff/aula-method` reports it. `aula check` prints it as a warning.
- **[core]**: `aula check` reports it with no kit.
- **[preview]**: `aula preview` reports it as a warning. It is polish.
- **[project]**: the project adds its part, in its guide or in its kit.

A rule with no tag is for the writer, the animator and the reviewer.

A project can add rules in its own guide. When a project rule replaces a rule of this file, the project guide names the rule that it replaces, for example "replaces Pictures 5". The project rule wins.

## Scripts

1. **One mechanism for each paragraph.** A paragraph is one narration cue and one visual idea. Its `mechanism` names, in one sentence, what the viewer must understand. [check: a paragraph with no mechanism]
2. **Sourced.** Each claim, number, date and name comes from a source. `sources` is an array of strings, and any string is valid: a book title, a URL, free text, or a file path from the working directory. If a string looks like a file path, `aula check` warns when the file does not exist. It ignores a URL and free text. Remove a sentence that has no source. Do not add facts that are not in the sources, also when you know them. When the sources are not clear, flag it to the person. Do not guess. [check: a path in `sources` that is not a file] [project: what a source is]
3. **Attributed.** Keep what a source claims separate from what is established. The narration says whose view a claim is ("the author argues", "the report estimates"). A sentence that comes from a different source than the main one names that source. A comparison ("biggest", "most", "first") needs a source that makes the comparison. If the sources list items in no order, do not add an order of cause or size.
4. **Open questions stay open.** A doubt, a forecast, a proposal or a plan is not a fact. The script, the picture and the recap keep it open. Do not give a size that no source gives.
5. **Spoken.** Write for the ear: short, active, concrete sentences in plain words. The listener hears each sentence one time, and cannot read it again.
   - One idea in each sentence. Each sentence fits in one breath.
   - Active: the subject does the action ("The pump pushes the water", not "The water is pushed").
   - The main word first: start with the thing on the screen, not with a frame ("It is important to note that", "In this case", "What happens is that").
   - No filler words ("actually", "basically", "simply", "of course"). Verbs, not nouns: "The tank fills", not "The filling of the tank happens".
   - Mix the lengths (Scripts 14). At the key point, put a short sentence after a long one.
   - Put a definition inside the first beat that uses the term. Write each number, symbol and formula as the words that the voice must say ("four square units", not "4 u²"). Use no lists, tables, quotes, Markdown or LaTeX in a `say`.

   Examples from the aula videos:

   | Before | After | Why |
   | --- | --- | --- |
   | "Only a chapter whose sound or picture changed is replaced, and the playhead keeps its place." | "The page replaces only a chapter whose sound or picture changed. The playhead keeps its place." | Passive, and two ideas in one sentence. |
   | "In a play, the longest animation fills the part." | "The longest animation of a play fills the part." | The main word first. |
   | "Drawing on the processor is the reference. The same file gives the same pixels on every run." | "The processor draws the reference. The same file gives the same pixels on every run." | A verb, not a noun. |
6. **Written with the picture.** Write the script and the storyboard notes together, for a listener who watches at the same time. Write one visible change for each spoken idea. Put the sentences in the order in which the picture changes. Refer to what is on screen ("this gap", "the left column"). Do not give a full picture to a line that only defines a word and shows no change. Do not read a source aloud and add pictures after it: text for readers is dense and never refers to a picture. The sources are the truth for content. The script is free in wording, order and emphasis.
7. **Spatial words agree with the layout.** If the script says "on the left" or "above", the picture has that layout. Change the layout, not the words.
8. **Paced.** One move for each spoken idea. Each `show` gives its timing; there is no default. Pick the share or the seconds for each move (`` `25%` `` for a quick change then a hold, `` `100%` `` for a motion that fills the `say`, `` `Ns` `` for a fixed length), so a `say` is long enough for its move: the parts of the move (each play, fade or hold) split it in proportion to their Manim run times, and each gets a minimum of 0.5 seconds. To time a move to a word, split the `say` at that word. The method's `paragraph` starts each move 0.1 seconds before the first word of its `say` (a J-cut): the picture leads the sound a little, so the change is the cause of the word. You write nothing for it. Give a move seconds only when a share does not fit. [preview: the narration waits 1 second or more for a move]
   - **A paragraph is 2 to 4 sentences: one mechanism, then a pause.** The engine puts a pause of 1 second after each paragraph, and the narrator speaks a paragraph with no longer pause in it. So the viewer can take in one mechanism before the next starts. Let the last move of a paragraph finish in the pause: the picture then stays on the screen after the narration names it. [core: a paragraph of more than 45 spoken words]
   - **One new term in each paragraph.** Name the new term in the first sentence of its paragraph. Put no second new term in the same paragraph: give it a paragraph of its own.
   - **Fewer words, not faster words.** The length target of a video is four to six minutes on the narrator's clock (a default, not a rule): the length that `aula script` prints for the video and for each chapter. When a chapter is too fast or too long, cut words, not pauses. [core: a chapter of more than 185 words a minute]
9. **Frame.** The title, then a first move that shows the central object of the video and the question that the video answers. Show the object. Do not list an agenda. Each chapter has one idea. The last paragraph is a recap. In a video of one chapter, the recap is the last paragraph of that chapter.
10. **The recap only repeats.** The recap brings back two or three core objects of the video, side by side, at a size that you can read. It plays the key motion of each object again, one time, while its sentence is spoken. It adds no facts, no new pictures and no labels. It keeps the attribution of each claim, and it keeps open questions open. Its words never go further than the strongest sourced sentence that it repeats.
11. **Short names.** Give a name of three or more words a short label (an abbreviation) the first time that it is spoken. Long names break the label rules.
12. **Said right.** Listen for a word that the narrator reads badly (a name, an API name, an abbreviation). A word that has one reading in all of the video goes in the project lexicon, `defineProject({ lexicon })`, one time: then each use reads the same, in each `say`, in the title and in each heading. A word whose reading changes with the context (`GB` as gigabytes in one sentence, Great Britain in another) uses `pronounce` in a `say`, also in the title and in a heading: ``heading: say`Why ${pronounce("lead", { say: "led" })} pipes failed` ``. A plain string is the usual form of a title and of a heading: use a `say` there only when a word needs `pronounce`. Test a reading with `phonemize` of `@beff/aula/text` before the narration. Refer to [Pronunciation](https://github.com/lucasavila00/aula/blob/main/docs/agents/narration.md#the-project-lexicon). [check: a lexicon key that is not one word, an empty reading, a phoneme that is not in the token table; the same for a `pronounce` of a `say`, of the title and of a heading]
13. **Music.** Set `music` in the project module when you make the project: `music: { seed: "<the folder name>" }` gives the video aula's music bed. The seed only picks a bed, so any stable text that no other video uses is correct. Do not change it with no reason. Use `music: false` only when the request asks for no music. A project has no other setting of the music. Refer to [The music bed](https://github.com/lucasavila00/aula/blob/main/docs/agents/narration.md#the-music-bed). [core: no `music`, `music: {}` or an empty seed does not compile; two projects of a folder with the same seed or the same bed are a warning]

14. **Rhythm and emphasis.** The voice has no emphasis control. It reads each sentence with its default melody: it stresses the last content word of a sentence or a clause, and it pauses at each comma, each full stop and each paragraph end. So the script makes the rhythm and the emphasis. Word order puts the stress on the key word. Sentence length and punctuation make the rhythm. These rules apply to any language. For a language where the voice does not stress the end of a sentence, put the key word where the voice puts its stress.

    **Emphasis**

    1. **The key word last.** Start a sentence with what the viewer already knows or sees. End it with the new word. Do not end on a word that the viewer already has: a pronoun, a repeated term, a place, a time or a qualifier ("in this step", "too"). Why: the voice puts its strongest stress on the last content word, so the stress lands on the point of the sentence and not on filler. Sources: Gopen and Swan, "The Science of Scientific Writing", 1990 (the stress position: https://www.americanscientist.org/blog/the-long-view/the-science-of-scientific-writing); Biber, Conrad and Leech, *Student Grammar of Spoken and Written English*, 2002, ch. 12 (end focus); Clark, *Writing Tools*, tool 2, "Place strong words at the beginning and at the end" (https://emcrit.org/wp-content/uploads/2019/10/50-tipsPoynter.pdf).
    2. **The long part last.** Put the main clause first. Put a long phrase or clause after the main verb, not before it. Why: the listener hears the subject and the verb at once, and the long part flows to the stressed end. A long clause before the main verb makes the voice read a long flat run with no point yet. Sources: Biber, Conrad and Leech 2002, ch. 12 (end weight); NPR Training, "dependent clauses are toxic to radio writing" (https://www.npr.org/sections/npr-training/2025/05/30/g-s1-65814/the-journey-from-print-to-radio-storytelling-a-guide-for-navigating-a-new-landscape).
    3. **Contrast by word order, not by acted stress.** When two things differ, give each its own sentence or clause, with the different word last in each. Do not use a form that needs a human reader to act it: a stock contrast ("not X, but Y", "it is not just X"), a question that the narrator then answers, or a fragment for effect. Why: these forms need stress on an early word or a special melody. The voice cannot give either, so they sound flat and read as machine writing to adults. Sources: Shechtman, Fernandez and Haws 2021, sequence-to-sequence speech synthesis has no control of word focus (https://arxiv.org/abs/2101.09940); Wikipedia, "Signs of AI writing", negative parallelisms (https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing).

    **Rhythm**

    4. **Mix the lengths. No run of short sentences.** Do not write three or more short sentences of the same shape in a row. Join two short sentences about the same thing into one sentence with a comma and "and" or "so". Keep each sentence to one breath. Why: the voice gives each sentence the same falling melody and the same pause. A run of short sentences sounds choppy and monotone. Mixed lengths give the narration a pace. Sources: Clark, *Writing Tools*, tool 18, "Set the pace with sentence length" (same URL as rule 1); Poynter, "Sentence length and power" (https://www.poynter.org/reporting-editing/2006/sentence-length-and-power); UBC, "Writing for the Ear", one sentence in one breath (https://wiki.ubc.ca/Course:LFS400/Workshops/Writing_For_the_Ear).
    5. **A comma only where the voice must pause.** Each comma is a pause in the speech. Do not cut one idea into pieces with commas. Put a pause before a word only to set that word off. Why: extra commas break the flow into small, equal pieces, and the key word gets no pause of its own. Sources: [Narration](https://github.com/lucasavila00/aula/blob/main/docs/agents/narration.md) (the narrator pauses after a clause and after a sentence); UBC, "Writing for the Ear" (commas and introductory clauses add ideas).

    Examples from the aula videos:

    | Before | After | Why |
    | --- | --- | --- |
    | "Now the animators start. Each chapter gets its own animator. They all work at the same time." | "Now the animators start. Each chapter gets one, and they all work in parallel." | Three short sentences of the same shape become two of different lengths (14.4). The second sentence ends on its new word, "parallel" (14.1). |
    | "A blocking finding goes back to the animator. Then one polish round fixes small defects. It does not block." | "A blocking finding goes back to the animator. A small defect does not stop the video: it goes to one polish round." | "It does not block" ends on "block", a word that the viewer already has, so the voice stresses an old word (14.1). The new sentence ends on "polish round", the new term. The two kinds of finding contrast by word order, each in its own sentence (14.3). |

## Storyboards

The storyboard is the `metaphor` and the `camera` of each chapter, the `storyboard` header of the project and the note of each `show`.

1. **One metaphor for each chapter.** Choose a concrete picture: a reservoir, a stack of blocks, a pipe, a time line, a fence, a grid of tiles. Keep it while the idea develops, so that each sentence changes something that the viewer already understands. Use a new picture only for a new idea. [core: each chapter has a metaphor]
2. **One move for each change.** A note says what changes on screen: which object, and how. When a note adds an object, it says where the object comes from (Storyboards 6). A move is a change of state. A `say` has a maximum of one `show`: for two changes, split the `say`. To keep the picture still while a `say` is spoken, write no `show` under it. Write ``` show`note``25%` ``` with no function until the text review passes. Each `show` has a timing after its note; there is no default. Pick the timing for each move: `` `25%` `` for a quick change and then a hold, `` `100%` `` for a motion that fills the `say`, `` `Ns` `` for a fixed length. Do not copy `` `25%` `` onto every move.
3. **A note is a picture, not a slide.** No captions, bullets, cards, quote boxes or text that appears.
4. **The sound-off test.** For each paragraph, ask: "With the sound off, what does a viewer understand from this picture?" If the answer is "they read the words", the paragraph fails. If the answer is "they see the square grow and its four tiles fill it", it passes.
5. **One symbol, one meaning. One word, one object.** The `storyboard` header defines the recurring objects, symbols and colours one time. A recurring device (a dashed outline, a cap line, a thread) has the same meaning each time, and other things look different. Do not use one narration word for two objects. Each colour keeps one meaning in the full video. [project: its colour meanings]
6. **New objects grow from objects that are on screen.** When a chapter needs a new view (a time axis, a ladder), derive it visibly from the recurring object. For example, lift one block out of the stack onto the time axis.
7. **It can be built.** The kit or `m` can draw it, and you can read it at the preview size (480p).
8. **A camera mode for each chapter.** The `camera` of the chapter says how its picture moves: a slow pulse with a fixed period, from rest to the most of the mode and back (`push-in` 4% in 48 s, `drift` 0.25 units to each side in 64 s, `breathe` 2% in 32 s: the slow speed of a documentary push-in). Choose it from the picture of the metaphor: `"push-in"` for one picture in the centre with room at its edges (the usual choice), `"drift"` for a wide picture or one that reads from left to right, `"breathe"` for a picture that fills more of the frame, `"off"` for a picture to read in detail (code, a table) or a chapter whose own motion runs all the time. Mix the modes from chapter to chapter: do not copy one mode onto every chapter. The mode is a free choice of style: keep the content in the safe area (Pictures 11), and no mode moves it out of the frame. Refer to [Camera modes](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#camera-modes). [core: each chapter has a camera mode]

## Pictures

1. **Quantities move.** Levels rise and fall, blocks grow and shrink, dots flow. Show a comparison by size, position or count, not by a sentence.
2. **Cause, then effect, on screen and in order.** If A causes B, animate A, then B as it reacts. A loop loops: the thing that drains comes back and drains more. No state comes from nowhere. A reset is visible: the picture rewinds.
3. **An element appears on the `say` that names it,** and stays long enough to be read: until a later move. [core: a text that leaves in the move that shows it]
4. **Labels name things.** A label is not a conclusion.
5. **The picture obeys its own arithmetic.** Sizes agree with the spoken numbers. Proportions stay the same from move to move. Countable groups match the stated counts. A part that the narration says does not change does not change in the geometry. [project: the invariants of its subject, in its kit]
6. **Mark numbers that are only illustrative.** Mark a picture with sizes that are not data, for example with a "schematic units" note. Do not show invented numbers as data. Each size, step or ruler agrees with one of these: the narration speaks it, or it is marked schematic.
7. **Actors act.** An actor (a person, an institution, a force) pushes, cuts, routes, moves or pays an object of the picture. It is not a stamp on the picture.
8. **Show a contrast as two pictures** that behave differently, side by side. Do not write "A ≠ B".
9. **No leftovers.** An object that has done its job leaves fully. Half-faded ghosts, stray bars, old labels, and frozen mid-transit dots from a stopped stream confuse the next picture.
10. **Banned:**
    - a box, card or pill that contains only a claim, a key point or a question;
    - a list of reasons as stacked labels with arrows into a title. Show each cause as it acts on the object;
    - motion that shows no change of state: flashes, circles around an object, decorative indications;
    - quote boxes, crossed-out claims, question marks as content;
    - a prop that has meaning only with the narration: knobs, gauges, levers, stamps, glowing highlights.
11. **Keep the content in the safe area.** The safe area is the frame less about 0.27 units at the left and the right and 0.15 units at the top and the bottom (x from −6.83 to 6.83, y from −3.84 to 3.84), and clear of the docked heading by the same margin. The stills of `aula preview` draw its edge as a blue dashed line. In it, no camera mode moves the content out of the frame or onto the heading. Refer to [Safe area](https://github.com/lucasavila00/aula/blob/main/docs/agents/chapters.md#safe-area). [core: a text or a shape out of the safe area]

## Priorities

Teaching value is first: a faithful script, and pictures that make each mechanism clear. Polish is second. A polish defect (a long narration wait, a bad transition, a small overlap, a leftover) is a defect. Fix it when the fix is cheap. It never blocks a video, and it is never more important than accuracy or understanding.
